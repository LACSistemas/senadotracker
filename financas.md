Plano proposto

Finanças Públicas — "Como estão as contas públicas do Brasil?" (/executivo + /executivo/federal)
Contexto
O usuário quer uma seção "Finanças Públicas" em /executivo (visão nacional, estilo do mock colado: KPIs de Despesa total e Dívida/PIB + 3 gráficos — Dívida bruta, Receita pública, Despesa por função) e uma versão mais granular em /executivo/federal. Pediu explicitamente, antes de qualquer implementação: (1) planejar a coleta, usando o D: para RAW se necessário; (2) descobrir até que granularidade dá pra chegar — só federal, ou também estado e município; (3) ver o impacto no banco ANTES de construir.

Fiz essa investigação em 3 frentes antes de escrever este plano — nada aqui é suposição:

1. O que já existe (reaproveitar, não reconstruir)
Dívida bruta do governo geral (% PIB): já em produção (P14.46, commit 871c924, ainda sem commit? não — já commitado/pushado). Fonte BCB SGS 13762, só nacional (é uma métrica consolidada das 3 esferas; não existe um equivalente oficial "dívida bruta por estado/município" nesta série). Card já em /executivo. Nada a fazer aqui.
Despesa por função — federal + estados + municípios, 2014–2026, JÁ COLETADA. Auditei civica_exec.exec_fin_fact ao vivo (consulta read-only, ver abaixo) e confirmei: a tabela já tem DCA Anexo I-E (despesa por função/subfunção, 3 estágios: empenhada/liquidada/paga) para União (1 entidade), as 27 UFs e 5.569 dos ~5.570 municípios, todos os 28 códigos de função orçamentária (01–28, 99) mais TOT/INTRA, exercícios 2014–2026 — 6,8 milhões de linhas já persistidas. Esse pipeline (apps/collector/src/exec/siconfi.ts + financas.ts + packages/db/src/exec/ financas-build.ts/financas-defs.ts) foi construído no P9.5 (segurança) e estendido no P10.7 (educação) "aditivamente" — hoje só os FIN_DEFS/FIN_EDU_DEFS (funções 06 e 12) viram indicadores publicados, mas o FATO BRUTO de TODAS as funções já está no banco pra todo ente. → "Despesa total" e "Despesa por função" do mock são, na prática, só um novo serving-read sobre dado que já existe, não uma nova coleta — e já nasce com granularidade União + UF + município.
PIB (IBGE/SIDRA): já granular em BRASIL/UF/MUNICÍPIO (economic-read.ts), usado pra "% do PIB" já no card de dívida e no PIB total.
2. O que falta — e onde encontrei, verificado na API ao vivo (não em memória)
Fiz probes reais contra apidatalake.tesouro.gov.br/ords/siconfi/tt/dca (ex.: São Paulo 2023, 3.486 linhas) e descobri, pelos valores reais devolvidos, que o MESMO endpoint DCA que já usamos tem outros no_anexo com dado que falta hoje:

Anexo Siconfi	O que é (confirmado nos dados reais)	Usa no mock como
DCA-Anexo I-C	Receita: RECEITAS (EXCETO INTRA-ORÇAMENTÁRIAS) (I), Receitas Correntes, Impostos, Transferências etc. Coluna Receitas Brutas Realizadas. SP/2023 = R$ 343,6 bi.	"Receita pública"
DCA-Anexo I-D	Despesa por categoria econômica/GND (Pessoal e Encargos Sociais, Juros e Encargos da Dívida, Outras Despesas Correntes, Investimentos...): 3.1.00.00.00 - Pessoal e Encargos Sociais = R$ 138,2 bi de SP/2023 (contra R$ 328,3 bi do total empenhado).	a fatia "Pessoal" do mock
DCA-Anexo I-F	Restos a pagar por categoria econômica (paralelo ao I-G, que já coletamos, mas por função)	não necessário agora
DCA-Anexo I-AB / I-HI	Balanço patrimonial/variações patrimoniais (ativo/passivo, não é execução orçamentária)	fora de escopo
Achado metodológico real, a reportar ao usuário: o mock mistura "Previdência/Saúde/Educação" (eixo função orçamentária, I-E) com "Pessoal" (eixo categoria econômica/GND, I-D) no MESMO gráfico de barras, como se fossem fatias mutuamente exclusivas de um total. Não são: "Pessoal" atravessa TODAS as funções (inclusive dentro de Previdência, Saúde etc.), então somar as duas coisas como fatias de uma pizza contaria uma parte do dinheiro duas vezes. Vou construir dois recortes honestos e corretamente rotulados — "Despesa por função" (função orçamentária real, top-N + Outros) e "Despesa por categoria econômica" (Pessoal, Juros, Investimentos, Outras Correntes) — em vez de reproduzir literalmente a mistura do mock. Mesma régua que o código já aplica hoje (NOTE_SCOPE em financas-defs.ts: nunca somar entre esferas, nunca misturar estágios).

3. Impacto no banco: nenhuma tabela nova, nenhum ALTER
exec_fin_fact (fato genérico: entidade × exercício × período × conta × coluna → valor em centavos), exec_fin_cov (cobertura) e exec_ref_code (dicionário, domínio 30 = conta) já são genéricos e já hospedam I-E e I-G lado a lado sem conflito — cada demonstrativo vive em conta_id/coluna_id próprios (domínios 31–33 já reservados: colDcaIE, colRreo02, colDcaIG) e em "fatias" (tableId) isoladas em specs.ts (hoje 30–37, 106–107). Adicionar I-C e I-D é:

2 novos domínios de coluna (colDcaIC, colDcaID, próximos números livres) em FIN_DOMAIN.
Novos tableId/DATASET (números livres, ex. a partir de 60) em specs.ts — só constantes TS, sem tabela de registro no banco (confirmado lendo specs.ts: DATASET/tableId são objetos TS).
Novos códigos de conta no MESMO domínio 30 (ex. REC-TOT, REC-CORRENTE, GND1..GND6) via ensureRefCodes (aditivo, idempotente — já é como função 12 foi adicionada sem tocar a função 06).
Zero migration de schema. Crescimento de linhas: só União (fase 1) é desprezível (~13 anos × ~700 linhas/anexo); se um dia estender pra todos os entes (fase 2), dobra aproximadamente o tamanho atual de exec_fin_fact (de ~6,8M para ~13-14M linhas) — ainda trivial para Postgres, mas é uma coleta de muitas horas pela mesma limitação de taxa da Siconfi que já regula o coletor hoje.
Plano de coleta (2 fases, mesma infraestrutura)
Fase 1 — União (federal), imediata e barata. União já tem I-E (despesa por função) 2014–2026 coletada. Faltam só I-C (receita) e I-D (GND) PARA 1 ENTIDADE (União) — isso é literalmente ~26 chamadas HTTP (13 anos × 2 anexos), minutos de execução, reaproveitando 100% do pipeline Siconfi (fetchBundle/requestUrl em siconfi.ts já aceitam qualquer Anexo; só adiciono as 2 strings novas ao union type). Isso já é suficiente pra tudo que o mock pede em /executivo (seção nacional) e pra aprofundar /executivo/federal (mais funções, categoria econômica, série mais longa que 2019–2025 do mock — já temos 2014–2026).

Fase 2 — Estados e municípios (opcional, mesma infraestrutura, escala muito maior). Rodar os MESMOS parsers novos (I-C/I-D) para os mesmos ~5.597 entes que já têm I-E/I-G — tecnicamente é só "rodar de novo com no_anexo diferente", mas em volume real: muitas horas de coleta respeitando o rate-limit da Siconfi (hoje auto-ajustável entre 150ms–4s por requisição, já implementado), RAW indo pro D: (StorageConfig/cfg.rawDir, mesmo mecanismo do I-E/I-G), e ~dobra o tamanho de exec_fin_fact. Isso habilitaria, no futuro, uma seção de Finanças em /estados e /municipios — mas não é necessário pras duas páginas que o usuário pediu agora.

Trabalho de implementação (depois da coleta, mesmo padrão do P14.46/dívida pública)
Collector: apps/collector/src/exec/siconfi.ts — adicionar 'DCA-Anexo I-C' e 'DCA-Anexo I-D' ao union Anexo (nenhuma outra mudança nesse arquivo, é genérico).
Parsers: novo parseDcaIC/parseDcaID em financas-build.ts, estruturalmente mais simples que parseDcaIE (sem a árvore função/subfunção — é uma lista achatada conta×coluna).
Dicionário/specs: novos domínios/tableIds em financas-defs.ts/specs.ts, seguindo exatamente o padrão aditivo já documentado nesses arquivos.
Indicadores publicados: só os poucos valores que a UI realmente mostra (Receita total, Receita corrente, Despesa total por GND top-N, Pessoal) — não todas as ~240+97 contas; o fato bruto fica granular em exec_fin_fact pra uso futuro, igual ao que já existe pra função.
Serving-read: nova função em packages/db/src/exec/financas-read.ts (ou arquivo irmão) pra devolver KPIs/séries já formatados — mesmo papel que getPublicDebtSeries fez pra dívida.
Web loader + UI: apps/web/lib/financas-publicas.ts (cache 1h-5min, padrão memo() já usado em public-debt.ts/hdi-global.ts), nova seção "Como estão as contas públicas do Brasil?" em /executivo/page.tsx (logo após ou integrada à seção "O Brasil em 5 números" já existente — a dívida pública já está lá) e uma versão mais profunda em /executivo/federal/page.tsx (apps/web/app/executivo/federal/page.tsx, que já carrega outros loaders BRASIL-level no mesmo padrão — loadHdiComparison, loadGdpPerCapita, loadPisaComparison).
Verificação (mesmo ritual do resto da sessão)
Rodar a Fase 1 (coleta União) de verdade contra o banco de produção, com DATABASE_GUARD, igual aos scripts public-debt-collect.ts/public-debt-migrate.ts recém-criados.
NEXT_DIST_DIR=... npm run typecheck/build isolados (packages/db + apps/web).
Servidor isolado, Playwright + axe-core, igual ao ritual já usado nesta sessão inteira.
Conferir que "Despesa total" e "Receita" batem com a ordem de grandeza pública conhecida da União (sanity check, não é fonte — já vi SP sozinho bater: R$ 343 bi receita / R$ 328 bi despesa 2023).
Nenhum commit/push sem instrução explícita, igual sempre.
Decisão do usuário
Confirmado: só Fase 1 (União) neste ciclo. Fase 2 (estados e municípios) fica documentada acima, pronta pra rodar depois com o mesmo código — sem replanejamento — se/quando /estados e /municipios também ganharem uma seção de finanças.