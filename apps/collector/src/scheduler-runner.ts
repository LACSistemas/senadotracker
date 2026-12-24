#!/usr/bin/env node
/**
 * Runner único e multiplataforma para a rotina de coleta. Mesma lógica roda hoje via Windows Task
 * Scheduler e, quando migrar pra VPS, via crontab — só o gatilho externo muda, nunca este arquivo.
 *
 * Uso: npx tsx src/scheduler-runner.ts <daily|weekly|monthly|annual> [--list] [--force]
 *   --list   mostra os passos que rodariam, sem executar nada (não toca rede nem banco)
 *   --force  ignora o lock de execução concorrente (usar só se um lock ficou travado por engano)
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, appendFileSync, readFileSync, writeFileSync, unlinkSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freemem, totalmem } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url)); // apps/collector/src
const collectorDir = resolve(here, '..');             // apps/collector
const repoRoot = resolve(collectorDir, '..', '..');   // repo root
const logDir = resolve(collectorDir, 'logs');
const lockFile = resolve(collectorDir, '.scheduler.lock');
const LOCK_STALE_MS = 2 * 60 * 60 * 1000; // uma execução que trava sem liberar o lock não deve bloquear pra sempre

function loadEnvFromRoot(): void {
  const envPath = resolve(repoRoot, '.env');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key!] !== undefined) continue;
    process.env[key!] = rawValue!.trim().replace(/^['"]|['"]$/g, '');
  }
}

type Step = { readonly label: string; readonly args: readonly string[]; readonly critical: boolean };
const year = () => String(new Date().getUTCFullYear());

/**
 * Ordem dentro de cada bucket respeita dependências reais: o roster (`collect`) precisa publicar
 * `publication_batches`/`external_identifiers` antes de qualquer coisa de staff/orçamento de
 * gabinete; os rebuilds derivados (house-operations, refresh-proposition-operational) só fazem
 * sentido depois da coleta bruta do mesmo ciclo.
 */
const BUCKETS: Record<string, readonly Step[]> = {
  daily: [
    { label: 'roster câmara+senado', args: ['collect', '--source', 'all'], critical: true },
    { label: 'novas proposições', args: ['collect-activity', '--source', 'all'], critical: true },
    { label: 'votos nominais', args: ['collect-votes', '--source', 'all', '--year', year()], critical: false },
    { label: 'presença em plenário', args: ['collect-presence', '--source', 'all', '--year', year()], critical: false },
    { label: 'agregados operacionais (rebuild)', args: ['collect-house-operations-pg', '--source', 'all', '--year', year()], critical: false },
    { label: 'bundle operacional de proposições (rebuild)', args: ['refresh-proposition-operational', '--year', year()], critical: false },
    { label: 'scheduler das assembleias estaduais (auto-governado)', args: ['scheduler-tick', '--json'], critical: false },
  ],
  weekly: [
    { label: 'pauta de comissões — Senado', args: ['collect-senate-agenda', '--limit', '50'], critical: false },
    { label: 'pauta de comissões — Câmara', args: ['collect-camara-agenda', '--limit', '50'], critical: false },
    { label: 'tramitações — Câmara', args: ['collect-camara-tramitacoes', '--year', year()], critical: false },
    { label: 'processos — Senado', args: ['collect-senate-processes', '--year', year()], critical: false },
    { label: 'enriquecimento de proposições', args: ['collect-proposition-enrichment', '--source', 'all', '--year', year()], critical: false },
    { label: 'reconciliação de votos (complemento)', args: ['collect-complement', '--source', 'all'], critical: false },
    { label: 'matérias principais — Câmara', args: ['collect-camara-principals'], critical: false },
    { label: 'presentes/reconciliação — Câmara', args: ['collect-camara-presented'], critical: false },
    { label: 'presentes/reconciliação — Senado', args: ['collect-senado-presented'], critical: false },
  ],
  monthly: [
    { label: 'quadro funcional — Câmara', args: ['collect-camara-staff'], critical: false },
    { label: 'verba de gabinete — Câmara (pesado, ~513 páginas)', args: ['collect-camara-budget', '--year', year()], critical: false },
    { label: 'quadro funcional — Senado', args: ['collect-senate-staff', '--year', year()], critical: false },
    { label: 'custo de gabinete — Senado', args: ['collect-senate-cabinet-costs-pg', '--year', year()], critical: false },
  ],
  annual: [
    { label: 'classificação temática oficial', args: ['collect-themes', '--year', year()], critical: false },
  ],
};

function nowIso(): string { return new Date().toISOString(); }

function checkHealth(log: (line: string) => void): boolean {
  const freeMb = freemem() / (1024 * 1024);
  const totalMb = totalmem() / (1024 * 1024);
  const freePct = (freeMb / totalMb) * 100;
  const minFreeMb = Number(process.env.SCHEDULER_MIN_FREE_MB) || 400;
  log(`memória livre: ${freeMb.toFixed(0)}MB / ${totalMb.toFixed(0)}MB (${freePct.toFixed(1)}%)`);
  if (freeMb < minFreeMb) { log(`ABORTADO: memória livre abaixo do mínimo seguro (${minFreeMb}MB) — máquina ocupada demais agora.`); return false; }
  if (freeMb < minFreeMb * 2) log('aviso: memória livre baixa, seguindo mesmo assim.');
  return true;
}

function acquireLock(log: (line: string) => void, force: boolean): boolean {
  if (existsSync(lockFile)) {
    try {
      const prev = JSON.parse(readFileSync(lockFile, 'utf8')) as { pid: number; startedAt: string; bucket: string };
      const age = Date.now() - Date.parse(prev.startedAt);
      let alive = false;
      try { process.kill(prev.pid, 0); alive = true; } catch { alive = false; }
      if (alive && age < LOCK_STALE_MS && !force) { log(`ABORTADO: já existe uma execução em andamento (bucket "${prev.bucket}", pid ${prev.pid}, iniciada em ${prev.startedAt}). Nunca rodar em paralelo.`); return false; }
      log(alive ? 'lock antigo ainda diz vivo mas passou do limite de tempo — tratando como travado e seguindo.' : 'lock antigo órfão (processo não existe mais) — seguindo.');
    } catch { /* lock ilegível: trata como órfão e segue */ }
  }
  mkdirSync(collectorDir, { recursive: true });
  writeFileSync(lockFile, JSON.stringify({ pid: process.pid, startedAt: nowIso(), bucket: process.argv[2] }));
  return true;
}

function releaseLock(): void { try { unlinkSync(lockFile); } catch { /* já não existe, tudo bem */ } }

/** Mantém logs/ enxuto: apaga logs individuais com mais de N dias (padrão 30). O resumo `*-last-run.json` nunca é apagado. */
function rotateOldLogs(log: (line: string) => void): void {
  const maxAgeDays = Number(process.env.SCHEDULER_LOG_RETENTION_DAYS) || 30;
  const cutoff = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  try {
    for (const name of readdirSync(logDir)) {
      if (!name.endsWith('.log') || name.includes('-last-run')) continue;
      const full = resolve(logDir, name);
      if (statSync(full).mtimeMs < cutoff) { unlinkSync(full); removed += 1; }
    }
  } catch { /* logDir pode não existir ainda na primeira execução */ }
  if (removed) log(`rotação de logs: removidos ${removed} arquivo(s) com mais de ${maxAgeDays} dias.`);
}

function runStep(step: Step): Promise<{ code: number | null; durationMs: number }> {
  return new Promise(resolvePromise => {
    const startedAt = Date.now();
    const child = spawn('npx', ['tsx', 'src/index.ts', ...step.args], { cwd: collectorDir, env: process.env, shell: process.platform === 'win32' });
    child.stdout.on('data', chunk => appendFileSync(logFile, chunk));
    child.stderr.on('data', chunk => appendFileSync(logFile, chunk));
    child.on('close', code => resolvePromise({ code, durationMs: Date.now() - startedAt }));
    child.on('error', error => { appendFileSync(logFile, `\n[spawn error] ${error.message}\n`); resolvePromise({ code: -1, durationMs: Date.now() - startedAt }); });
  });
}

let logFile = '';

async function main(): Promise<void> {
  const [bucket, ...flags] = process.argv.slice(2);
  if (!bucket || !BUCKETS[bucket]) { console.error(`Uso: scheduler-runner.ts <${Object.keys(BUCKETS).join('|')}> [--list] [--force]`); process.exitCode = 2; return; }
  const steps = BUCKETS[bucket]!;
  const listOnly = flags.includes('--list');
  const force = flags.includes('--force');

  if (listOnly) {
    console.log(`Bucket "${bucket}" — ${steps.length} passo(s), nesta ordem (nada será executado):`);
    steps.forEach((step, index) => console.log(`  ${index + 1}. [${step.critical ? 'crítico' : 'opcional'}] ${step.label} — npx tsx src/index.ts ${step.args.join(' ')}`));
    return;
  }

  loadEnvFromRoot();
  mkdirSync(logDir, { recursive: true });
  const stamp = nowIso().replace(/[:.]/g, '-');
  logFile = resolve(logDir, `${bucket}-${stamp}.log`);
  const summaryFile = resolve(logDir, `${bucket}-last-run.json`);
  const log = (line: string) => { const full = `[${nowIso()}] ${line}`; console.log(full); appendFileSync(logFile, `${full}\n`); };

  log(`iniciando bucket "${bucket}" (${steps.length} passo(s))`);
  rotateOldLogs(log);
  if (!checkHealth(log)) { process.exitCode = 1; return; }
  if (!acquireLock(log, force)) { process.exitCode = 1; return; }

  const results: Array<{ label: string; args: string[]; critical: boolean; code: number | null; durationMs: number }> = [];
  let failures = 0;
  try {
    for (const step of steps) {
      log(`→ ${step.label} (${step.critical ? 'crítico' : 'opcional'}): npx tsx src/index.ts ${step.args.join(' ')}`);
      const { code, durationMs } = await runStep(step);
      results.push({ label: step.label, args: [...step.args], critical: step.critical, code, durationMs });
      if (code === 0) { log(`  ok (${(durationMs / 1000).toFixed(1)}s)`); }
      else { failures += 1; log(`  FALHOU (código ${code}, ${(durationMs / 1000).toFixed(1)}s)`); if (step.critical) { log('passo crítico falhou — abortando o resto deste bucket (os seguintes dependem dele).'); break; } }
    }
  } finally {
    releaseLock();
    writeFileSync(summaryFile, JSON.stringify({ bucket, finishedAt: nowIso(), failures, results }, null, 2));
    log(`bucket "${bucket}" terminado — ${results.length}/${steps.length} passo(s) executado(s), ${failures} falha(s). Log completo: ${logFile}`);
  }
  process.exitCode = failures > 0 ? 1 : 0;
}

main();
