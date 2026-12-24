# Rotina agendada de coleta

Runner único e multiplataforma: `apps/collector/src/scheduler-runner.ts`. Roda hoje via Windows Task
Scheduler local; quando o projeto for pra VPS, só o gatilho externo muda (cron), a lógica não.

```
npx tsx src/scheduler-runner.ts <daily|weekly|monthly|annual> [--list] [--force]
```

- `--list` mostra os passos do bucket sem executar nada (não toca rede nem banco).
- `--force` ignora o lock de execução concorrente — só usar se um lock ficou travado por engano
  (processo morto sem liberar `.scheduler.lock`; o runner já detecta isso sozinho depois de 2h).

## Por que esses buckets

Só entram na rotina os collectors com pipeline **vivo e idempotente no Postgres** hoje (ver
auditoria completa feita em 2026-12-23). Fora do escopo por enquanto:

- **Procurement/contratos/financeiro (Câmara+Senado) e `collect-price-index`** — nunca tiveram
  fetcher funcional no Postgres (confirmado: zero linhas em `civica.ingestion_runs` para esse
  domínio; as tabelas atuais vieram de carga única na migração). Virar collector de verdade é
  projeto à parte, não cabe numa rotina.
- **Judiciário estadual (27 TJs)** — cada tribunal é um script avulso de execução única
  (`scripts/exec/p14XX-tjXX-collect.ts`), não desenhado pra re-execução não assistida. Precisa de
  CLI unificada antes de entrar numa rotina.
- **`exec/` (educação, crime, saúde, executivo federal, censo)** — fonte muda no máximo uma vez
  por ano; re-rodar só faz sentido quando sair um dado novo, não por calendário.
- **`import-elections`** — importação manual de arquivo local do TSE, não é um fetch.
- **`collect-expenses`** — confirmado que é um exercício de escrita sobre dados já publicados,
  não um refetch; não tem valor recorrente.

### Diária (06:00)
Roster → atividade → votos/presença → rebuilds derivados → `scheduler-tick` das Assembleias
Legislativas estaduais (motor de cadência próprio, já existia em
`apps/collector/src/core/control-plane/`, só nunca tinha sido ligado a nada; ele mesmo decide o
que está `DUE` por casa/domínio, então chamar todo dia é seguro e barato quando não há nada pra
fazer).

### Semanal (domingo 07:30)
Pautas de comissão, tramitações, reconciliações (presentes/matérias principais/complemento) —
coisas que mudam, mas não todo dia.

### Mensal (dia 3, 08:30)
Quadro funcional e verba/custo de gabinete (Câmara+Senado) — confirmado que essas fontes publicam
mensalmente; dia 3 dá uma folga pro mês anterior fechar na fonte oficial.

### Anual (sem gatilho automático)
`collect-themes` (classificação temática oficial, um arquivo por ano) — rodar manualmente quando
notar que saiu a classificação do ano corrente; não sabemos o dia exato de publicação pra
agendar com confiança.

## Saúde da máquina

Antes de cada bucket: checa memória livre via `os.freemem()/totalmem()` (cross-platform). Aborta
se ficar abaixo de `SCHEDULER_MIN_FREE_MB` (padrão 400MB); avisa e segue se estiver baixa mas
acima do mínimo. Nunca roda em paralelo — lock em `apps/collector/.scheduler.lock`, com PID e
timestamp; lock de outra execução viva trava um novo disparo, lock órfão ou passado de 2h é
ignorado automaticamente.

Logs em `apps/collector/logs/` (um arquivo por execução, mais um `<bucket>-last-run.json` com o
resumo da última rodada). Rotação automática: logs com mais de `SCHEDULER_LOG_RETENTION_DAYS`
dias (padrão 30) são apagados a cada execução.

## Hoje: Windows Task Scheduler

Wrappers finos e específicos de SO em `apps/collector/scripts/run-{daily,weekly,monthly}.cmd` —
só fazem `cd` pro diretório certo e chamam o runner. Registro (não executado automaticamente;
pede confirmação explícita do usuário pela própria interface do Claude Code):

```
schtasks /create /tn "SenadoTracker Coleta Diaria"  /tr "C:\Projetos\senadotracker\apps\collector\scripts\run-daily.cmd"   /sc daily   /st 06:00          /f
schtasks /create /tn "SenadoTracker Coleta Semanal" /tr "C:\Projetos\senadotracker\apps\collector\scripts\run-weekly.cmd"  /sc weekly  /d SUN /st 07:30    /f
schtasks /create /tn "SenadoTracker Coleta Mensal"  /tr "C:\Projetos\senadotracker\apps\collector\scripts\run-monthly.cmd" /sc monthly /d 3   /st 08:30    /f
```

Essas tarefas rodam só com o usuário logado (não pedem senha salva pro modo "rodar mesmo
deslogado"). Pra mudar isso, ou os horários, usar a GUI do Task Scheduler ou reemitir o comando
acima com `/f`.

## Quando for pra VPS: troca só o gatilho

O runner não tem nada específico de Windows além do `shell: true` condicional (que também é
correto no Linux). Migrar é só isso — crontab em vez de Task Scheduler, mesma linha de comando:

```
0 6 * * *   cd /opt/senadotracker/apps/collector && npx tsx src/scheduler-runner.ts daily   >> logs/cron-daily.log 2>&1
30 7 * * 0  cd /opt/senadotracker/apps/collector && npx tsx src/scheduler-runner.ts weekly  >> logs/cron-weekly.log 2>&1
30 8 3 * *  cd /opt/senadotracker/apps/collector && npx tsx src/scheduler-runner.ts monthly >> logs/cron-monthly.log 2>&1
```

Nenhum arquivo de `.cmd` é necessário no Linux — a linha do cron já basta, não precisa do wrapper
fino que o Windows exige.

## Pendência registrada em 2026-12-23

Porte completo de procurement/contratos/execução financeira (Câmara+Senado) e `collect-price-index`
pra Postgres — projeto separado, não escopo desta rotina.
