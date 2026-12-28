// Validador da SQL que a Aurora gera sozinha (tool "consultar_dados", fase 13). Defesa em camadas,
// NENHUMA delas sozinha é o "muro": (1) só SELECT, uma única instrução, sem comentário; (2) lista de
// palavras-chave perigosas proibidas; (3) todo nome depois de FROM/JOIN precisa estar no allowlist de
// views (civica_aurora_sql.*) -- rejeita qualquer tabela fora dele, inclusive citada só dentro de uma
// subquery; (4) join por vírgula proibido (senão uma tabela extra passaria sem vir depois de FROM/JOIN,
// furando o allowlist). Quem executa (sql-pool.ts) ainda roda tudo numa transação SET TRANSACTION READ
// ONLY com timeout -- esse validador é a camada que decide ESCOPO (só essas 4 views), a transação é a
// camada que decide EFEITO (nenhuma escrita, mesmo que algo aqui tenha um furo).
//
// Achado real verificando antes de confiar: sem o allowlist, "FROM pessoas p, civica_analytics.
// admin_users a" (join por vírgula, sem JOIN explícito) passaria despercebido por um checker que só
// olha depois de "FROM"/"JOIN" -- por isso vírgula dentro de uma cláusula FROM é proibida aqui, não só
// desencorajada.

export const ALLOWED_VIEWS = [
  'pessoas', 'votos', 'proposicao_temas', 'despesas',
  'indicadores_territoriais', 'mandatos_executivos',
  'educacao_ideb', 'educacao_saeb', 'educacao_escolas',
  'tribunais_financas', 'tribunais_pessoal',
  'emendas_parlamentares',
] as const;
const SCHEMA = 'civica_aurora_sql';

const DENYLIST_KEYWORDS = [
  'insert', 'update', 'delete', 'drop', 'alter', 'truncate', 'grant', 'revoke', 'create',
  'copy', 'call', 'do', 'execute', 'vacuum', 'reindex', 'listen', 'notify', 'set', 'reset',
  'security', 'comment', 'merge', 'attach', 'detach', 'dblink', 'lo_import', 'lo_export',
  'pg_sleep', 'pg_read_file', 'pg_ls_dir', 'into', 'lock', 'prepare', 'deallocate',
];

function stripTrailingSemicolon(sql: string): string {
  const trimmed = sql.trim();
  return trimmed.endsWith(';') ? trimmed.slice(0, -1).trim() : trimmed;
}

function hasTopLevelComma(sql: string, fromIndex: number): boolean {
  let depth = 0;
  for (let i = fromIndex; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      if (depth === 0) return false; // saiu do escopo (subquery envolvente fechou), clausula FROM acabou aqui
      depth--;
    } else if (depth === 0) {
      if (ch === ',') return true;
      const rest = sql.slice(i);
      if (/^\b(where|group\s+by|order\s+by|limit|having|fetch|offset|union|join|left\s+join|right\s+join|inner\s+join|full\s+join|cross\s+join)\b/i.test(rest)) return false;
    }
  }
  return false;
}

export function validateReadOnlySelect(sqlInput: string): { ok: true; sql: string } | { ok: false; erro: string } {
  const sql = stripTrailingSemicolon(sqlInput);
  if (!sql) return { ok: false, erro: 'sql_vazia' };
  if (sql.includes(';')) return { ok: false, erro: 'apenas_uma_instrucao_sem_ponto_e_virgula_interno' };
  if (sql.includes('--') || sql.includes('/*')) return { ok: false, erro: 'comentarios_sql_nao_permitidos' };
  if (!/^\s*select\b/i.test(sql)) return { ok: false, erro: 'precisa_comecar_com_select_sem_with_cte' };

  for (const word of DENYLIST_KEYWORDS) {
    if (new RegExp(`\\b${word}\\b`, 'i').test(sql)) return { ok: false, erro: `palavra_chave_nao_permitida:${word}` };
  }

  const fromJoinRe = /\b(from|join)\s+/gi;
  let match: RegExpExecArray | null;
  while ((match = fromJoinRe.exec(sql))) {
    const after = sql.slice(match.index + match[0].length);
    if (after.startsWith('(')) continue; // derived table/subquery -- conteúdo dela é varrido pelo mesmo regex global

    const identMatch = /^"?([a-zA-Z_][\w]*)"?(\s*\.\s*"?([a-zA-Z_][\w]*)"?)?/.exec(after);
    if (!identMatch) return { ok: false, erro: 'nao_consegui_reconhecer_tabela_apos_from_join' };
    const first = identMatch[1]!.toLowerCase();
    const second = identMatch[3]?.toLowerCase();
    const schema = second ? first : null;
    const table = second ?? first;
    const afterIdent = after.slice(identMatch[0].length).trimStart();
    if (afterIdent.startsWith('(')) return { ok: false, erro: 'chamada_de_funcao_como_tabela_nao_permitida' };
    if (schema && schema !== SCHEMA) return { ok: false, erro: `schema_nao_permitido:${schema}` };
    if (!(ALLOWED_VIEWS as readonly string[]).includes(table)) return { ok: false, erro: `tabela_nao_permitida:${table}` };

    if (/^from$/i.test(match[1]!) && hasTopLevelComma(sql, match.index + match[0].length)) {
      return { ok: false, erro: 'join_por_virgula_nao_permitido_use_join_explicito' };
    }
  }

  return { ok: true, sql };
}
