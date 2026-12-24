# Cívica — Inventário Técnico (Coletores e Páginas)

Levantamento granular do que o projeto Cívica de fato coleta e do que cada rota do site efetivamente exibe, produzido lendo o código-fonte real (coletores em `apps/collector/src`, páginas em `apps/web/app`, loaders em `apps/web/lib` e `packages/db/src`) — não inferido por nome de arquivo ou variável.

Nota de escopo: `apps/collector/src/core/` (registry, retry, locks, scheduler, reconciliação, observabilidade) é a infraestrutura genérica de orquestração compartilhada por todos os coletores — não é um coletor de domínio, por isso não é listado arquivo a arquivo abaixo.

---

## Coletores — Legislativo Federal

Nota prévia sobre duas gerações de código: vários arquivos existem em par — uma versão original em SQLite (ex. `collectActivity`, `collectExpenses`, `collectVotes`) e uma versão `postgres-*.ts`/`*-postgres.ts` equivalente que grava direto no Postgres (schemas `civica`/`civica_poc`), que é o caminho que hoje alimenta o site publicado. As duas foram mantidas no código; abaixo cada arquivo é descrito pelo que ele de fato faz.

### activity.ts
Fonte: API REST da Câmara (`dadosabertos.camara.leg.br/api/v2/orgaos`, `/proposicoes/`) + exports anuais em arquivo (`arquivos/orgaosDeputados/json/orgaosDeputados-L57.json`, `arquivos/proposicoes/json/proposicoes-2026.json`, `arquivos/proposicoesAutores/json/proposicoesAutores-2026.json`). Comando: `collect-activity --source senado|camara|all`. Extrai `Proposal` (tipo, grupo funcional, número/ano, ementa, data de apresentação, status, url oficial), `ProposalAuthor` (nome, partido, UF, papel, se é autor principal, ordem) e `LegislativeAppointment` (relatoria/comissão/cargo, órgão, papel, início/fim, status, proposalId, base da data — designação vs. último status). Resolve autores principais via `principal-proposal-resolver.ts`. Também reconcilia `commission_membership_snapshots`.

### cabinet.ts
Fonte: CSV de remuneração de servidores do Senado (`senado.leg.br/transparencia/LAI/secrh/SF_ConsultaRemuneracaoServidoresParlamentares_...`), em Windows-1252, com 23 colunas fixas (VÍNCULO, CATEGORIA, CARGO, REMUN_BASICA, VANT_PESSOAIS, GRAT_NATALINA, HORAS_EXTRAS etc.). Comando: `import-cabinet --source senado --competence AAAA-MM --file ARQUIVO`. Extrai, por gabinete de senador (identificado por regex sobre "Gabinete do Senador(a) X"), o bruto agregado por categoria de verba (`ExpandedCost`, natureza `occupancy`/`headcount`). Granularidade mensal, por gabinete; peculiaridade: resolução de nome de gabinete por correspondência textual (`searchText`), com fallback quando há ambiguidade.

### camara-agenda.ts
Fonte: `dadosabertos.camara.leg.br/arquivos/eventos/json/eventos-{ano}.json` (anual) + `/api/v2/eventos/{id}/pauta` (pauta por evento). Comando: `collect-camara-agenda --year AAAA`. Extrai itens de pauta de reuniões/sessões deliberativas e persiste via `commission-canonical.ts` como `LegislativeComplement` tipo `agenda_item`.

### camara-cabinet.ts
Fonte: CSV oficial de funcionários da Câmara (`arquivos/funcionarios/csv/funcionarios.csv`, colunas `ponto, codGrupo, grupo, nome, cargo, lotacao, atoNomeacao, dataNomeacao...`) + páginas HTML de orçamento de gabinete em `camara.leg.br/deputados/{id}`. Comando: `collect-camara-staff` / `collect-camara-budget --year AAAA`. Extrai `FunctionalStaffAssignment` (nome, vínculo, cargo, unidade, datas de nomeação/início/fim, status de correspondência) e `CabinetMonthlyBudget` (ano, mês, valor disponível, valor gasto) por deputado.

### camara-proposition-details.ts
Fonte: `dadosabertos.camara.leg.br/api/v2` (detalhe de proposição) + ficha de tramitação HTML (`camara.leg.br/proposicoesWeb/fichadetramitacao`). Comando: `collect-camara-propositions --ids ID,ID`. Extrai detalhe/temas/tramitação/relações oficiais por proposição específica, grava como `LegislativeComplement`.

### camara-proposition-movements.ts
Fonte: `dadosabertos.camara.leg.br/api/v2/proposicoes/{id}/tramitacoes`, paginado via `links.rel==='next'`. Comando: `collect-camara-tramitacoes --year AAAA [--types REQ,RIC,INC,DOC,EMC,PL] [--limit N]`. Extrai cada movimentação (relator, órgão, data/hora, tipo, código de situação, despacho) como `LegislativeComplement` tipo `movement`; usa cache local em arquivo e lotes concorrentes.

### chamber-contract-details.ts
Fonte: página HTML de contrato da Câmara (`camara.leg.br/licitacoes-e-contratos/contratos/01-{numero}-{ano}`), via parser de regex sobre HTML (não é JSON oficial). Comando: parte de `collect-chamber-contract-details --year AAAA [--ids ID,ID] [--limit N]`. Extrai valor vigente atual, lista de aditivos (número, assinatura, publicação, vigência) e lista de empenhos vinculados e documentos anexos; grava em `contract_amendments` e `commitments`, republica em `active_institutional_publications`.

### chamber-financial-execution.ts
Fonte: páginas HTML de execução financeira por empenho (`camara.leg.br`, dataset `receitas-e-despesas/despesas`). Comando: `collect-chamber-financial-execution --year AAAA` (execução ligada a empenhos existentes) e também contém `collectChamberOfficialPaymentYear`/`...Adaptive`/`...Durable` que varrem **mês a mês** o portal de pagamentos oficiais da Câmara (paginado, concorrência configurável, com paginação simulada por 12 meses x N páginas). Extrai `ChamberFinancialMovement`/`ChamberOfficialPayment` (documento, fase — empenho/liquidação/pagamento —, valor, data, favorecido/CPF-CNPJ, elemento/natureza de despesa, UG); grava em `financial_movements`, resolve fornecedor via `resolveStrongSupplier`.

### chamber-procurement.ts
Fonte: exports anuais em arquivo da Câmara — datasets `licitacoes`, `licitacoesPedidos`, `licitacoesItens`, `licitacoesPropostas`, `licitacoesContratos` (`arquivos/{dataset}/json/{dataset}-{ano}.json`). Comando: `collect-chamber-procurement --year AAAA`. Extrai processo licitatório completo (pedidos, itens, propostas, contratos resultantes) e reconcilia relacionamento licitação↔contrato; grava em `institutional_contracts`.

### commission-canonical.ts
Utilitário comum de persistência/reconciliação de itens de pauta de comissão (`commission_agenda_items`), usado por `camara-agenda.ts` e `senate-agenda.ts`. Não é fonte própria.

### complement.ts
Fonte: múltiplos endpoints pontuais da API da Câmara (membros de órgão, detalhe/temas/tramitação de proposição, orientações de votação) — essencialmente um coletor "avulso" para IDs específicos passados manualmente, referenciado ao Swagger oficial. Comando: `collect-complement --source senado|camara|all`. Grava como `LegislativeComplement` genérico.

### elections-territory.ts
Fonte: arquivos locais do TSE (dataset "A" — urna/local de votação) já baixados. Sem URL remota própria — lê CSV local. Extrai o cruzamento município↔zona eleitoral↔ano e constrói o crosswalk territorial usado para ligar candidaturas a município/zona (`buildMunicipalityCrosswalk`, `extractTseMunicipalities`, `mergeTseMunicipalityYears`).

### elections.ts
Fonte: CSVs locais do TSE em Windows-1252 — candidatos (`dadosabertos.tse.jus.br/dataset/candidatos-{ano}`) e bens de candidato (`.../bens-de-candidatos-{ano}`). Comando: `import-elections --year 2018|2022 --candidates ARQUIVO --assets ARQUIVO [--complement ARQUIVO]`. Extrai `Candidacy` (nome, nome de urna, número, partido, votos, resultado, eleito, status de correspondência com perfil) e `ElectoralAsset` (descrição, tipo, valor declarado); 2022 exige `--complement`. `--dry-run` não grava.

### expenses.ts
Fonte: cota oficial anual — CEAP da Câmara (`camara.leg.br/cotas/Ano-{ano}`) e CEAPS do Senado (`senado.leg.br/transparencia/LAI/verba/despesa_ceaps_{ano}`). Comando: `collect-expenses --source senado|camara|all --year AAAA`. Importa arquivo anual completo de cota parlamentar (reembolso por fornecedor/documento, mês a mês).

### house-operations.ts
Fonte: `dadosabertos.camara.leg.br/api/v2/proposicoes` + `legis.senado.leg.br/dadosabertos/materia/pesquisa/lista.json`. Comando: `collect-house-operations --source ... --year AAAA`. Produz agregado de "backlog institucional" — tempo até desfecho terminal de proposições — como leitura pronta (`summarizeProcessing`), sem gravar granularmente.

### institutional-cli.ts / institutional-http.ts / institutional-normalize.ts / institutional-run.ts / institutional-storage.ts
Utilitários compartilhados da família "institucional" (contratos/fornecedores/execução financeira de Senado e Câmara): parsing de CLI, cliente HTTP com `officialInstitutionalUrl`, normalização (datas, decimais escalados, ids estáveis), métricas de execução (`institutional_collector_metrics`) e persistência de bytes brutos + staging de registros (`institutional_source_records`). Não são fontes de dado próprias.

### pncp-enrichment.ts
Fonte: Portal Nacional de Contratações Públicas (`pncp.gov.br/api/consulta/v1`). Comando: `collect-pncp-enrichment --year AAAA [--limit N]`. Enriquece `institutional_contracts` já existentes (Senado/Câmara) com o espelho público no PNCP.

### postgres-camara-presented.ts / postgres-senado-presented.ts
Fonte: `dadosabertos.camara.leg.br/api/v2` e `legis.senado.leg.br/dadosabertos`, varrendo por janelas mensais (`monthWindows`). Comandos: `collect-camara-presented` / `reconcile-camara-presented`, `collect-senado-presented` / `reconcile-senado-presented`. Publicam proposições apresentadas (identificação, autores) direto nos schemas Postgres `civica`/`civica_poc`; têm modo só-reconciliação.

### postgres-house-operations.ts
Fonte: `legis.senado.leg.br/dadosabertos/agendareuniao/mes/` + `materia/pesquisa/lista.json`. Reconstrói o mesmo agregado de `house-operations.ts`, mas publicado em Postgres (`rebuildHouseOperationsPostgres`).

### postgres-pix-identity.ts
Fonte: `dadosabertos.camara.leg.br/api/v2/deputados`, `legis.senado.leg.br/dadosabertos/senador/...` (lista por legislatura) + páginas de perfil público (`camara.leg.br/deputados/`, `www25.senado.leg.br/web/senadores/senador/-/perfil/`). Constrói o roster histórico de parlamentares (`fetchHistoricalRoster`) e resolve exercícios por legislatura, base de identidade para o módulo de emendas Pix.

### postgres-pix-portal.ts
Fonte: Portal da Transparência — `portaldatransparencia.gov.br/download-de-dados/emendas-parlamentares/UNICO` (zip). Extrai CSV de emendas parlamentares e CSV de pagamentos dentro do zip (`parsePortalAmendmentsCsv`/`parsePortalPaymentsCsv`).

### postgres-pix-run.ts
Orquestrador que junta identidade + portal + TransfereGov numa única coleta (`runPixCollection`), grava em `civica_budget`.

### postgres-pix-transferegov.ts
Fonte: API TransfereGov (`api.transferegov.gestao.gov.br/transferenciasespeciais`) — transferências especiais (a modalidade atual das antigas "emendas individuais" com execução direta ao ente). Extrai tabelas via manifest de endpoints (`readTransferegovTables`).

### postgres-principal-resolver.ts
Fonte: `dadosabertos.camara.leg.br/api/v2`. Resolve qual proposição é a "principal" quando há apensação/substitutivo (`principal_proposal_dependencies`), versão Postgres do `principal-proposal-resolver.ts`.

### postgres-senate-costs.ts
Mesma fonte de `cabinet.ts` (remuneração de servidores do Senado), porém publicando em Postgres (`collect-senate-cabinet-costs-pg --year 2026 [--months AAAA-MM,...]`).

### presence.ts
Fonte: exports anuais da Câmara — `arquivos/eventos/json/eventos-{ano}.json` e `arquivos/eventosPresencaDeputados/json/eventosPresencaDeputados-{ano}.json`. Comando: `collect-presence --source senado|camara|all --year AAAA`. Extrai presença de deputado por evento/sessão.

### principal-proposal-parser.ts / principal-proposal-resolver.ts
Fonte: ficha de tramitação HTML da Câmara. Faz o parsing bruto da ficha para achar a proposição principal de um grupo apensado; o resolver aplica isso em lote e grava dependências.

### proposition-enrichment.ts
Sem fonte HTTP própria — prioriza e processa proposições já coletadas para enriquecimento (`prioritizedProposalIds`), delega a outros coletores.

### roster-loader.ts
Fonte: `dadosabertos.camara.leg.br/api/v2/deputados` + `legis.senado.leg.br/dadosabertos/senador/lista/atual.json`. Carrega o roster atual de ambas as casas para o Postgres — base de identidade usada por quase todos os outros coletores federais.

### senate-agenda.ts
Fonte: `legis.senado.leg.br/atividade/comissoes/comissao/...`, `legis.senado.leg.br/dadosabertos/agendareuniao/mes/`, `www12.senado.leg.br/dados-abertos/legislativo/comissoes/reuniao-de-comissoes`. Comando: `collect-senate-agenda --year AAAA`. Importa itens de pauta mensal de comissões do Senado e deduplica matérias no período.

### senate-contract-details.ts
Fonte: API institucional do Senado (`adm.senado.gov.br/adm-dadosabertos/api/v1/contratacoes`) + portal de contratos (`www6g.senado.leg.br/transparencia/licitacoes-e-contratos/contratos`). Extrai detalhe de contrato, grava em `institutional_contracts`.

### senate-financial-execution.ts / senate-financial-year.ts
Fonte: `senado.gov.br/transparencia/gestgov/recdesp/despesas/` e `www6g.senado.leg.br/transparencia/orcfin/despesas-contratuais/`. Extraem execução financeira (empenhos, despesas contratuais) por documento/ano, gravando em `commitments` e `financial_movements`; `enrichSenateCanonicalPayments` faz o enriquecimento de pagamentos já canônicos.

### senate-instrument-details.ts / senate-procurement.ts
Fonte: `adm.senado.gov.br/adm-dadosabertos/api/v1/contratacoes`. Detalha instrumentos contratuais e o processo de contratação completo (licitação→contrato) do Senado.

### senate-planning.ts
Fonte: Plano de Contratações Anual do Senado (CSV, `www12.senado.leg.br/.../pca-senado-federal-dados-abertos-1.csv`) + cadastro de penalidades a fornecedor. Extrai planejamento de compras e sanções aplicadas.

### senate-processes.ts
Fonte: `legis.senado.leg.br/dadosabertos/materia/`, `/processo/` + página pública de atividade (`www25.senado.leg.br/web/atividade/materias/-/materia/`). Comando: `collect-senate-processes --year AAAA [--ids ID,ID]`. Importa assuntos, situações e tramitação de processos oficiais do Senado.

### senate-staff.ts
Fonte: `www6g.senado.leg.br/transparencia/sen/...` (quadro de pessoal). Extrai servidores ativos por gabinete (`parseSenateActiveStaff`), comando `collect-senate-staff --year AAAA`.

### sync-institutional-suppliers.ts
Sincroniza/consolida identidade de fornecedores institucionais já coletados entre Senado e Câmara — sem fonte HTTP própria.

### themes.ts
Fonte: `arquivos/proposicoesTemas/json/proposicoesTemas-{ano}.json` + API de proposição. Comando: `collect-themes --year AAAA [--file ARQUIVO]`. Importa a classificação temática oficial anual da Câmara e vincula a proposições ativas.

### tse-photos.ts
Fonte: `cdn.tse.jus.br/estatistica/sead/eleicoes/eleicoes{ano}` (zip de fotos de candidatos por eleição). Extrai bytes de foto por candidato a partir do zip oficial do TSE.

### votes.ts
Fonte: exports anuais da Câmara (`votacoes-`, `votacoesObjetos-`, `votacoesProposicoes-`, `votacoesVotos-`, todos `json/*-{ano}.json`) + `legis.senado.leg.br/dadosabertos/dados/ListaVotacoes`. Comando: `collect-votes --source senado|camara|all --year AAAA`. Extrai cada votação nominal e o voto individual de cada parlamentar.

### http.ts / raw.ts
Infraestrutura: `http.ts` resolve a URL oficial canônica por fonte; `raw.ts` persiste o payload bruto (bytes + metadados de proveniência) antes de qualquer parsing — é a peça que garante rastreabilidade (todo registro carrega um `rawId`).

### postgres-collector.ts
Dispatcher Postgres que agrega `collectActivityPostgres`, `collectCommitteesPostgres`, `collectElectionsPostgres`, `collectExpensesPostgres`, `collectInstitutionalSuppliersPostgres`, `collectSourcePostgres` — a versão Postgres unificada dos coletores SQLite acima, gravando em `civica`, `civica_committees_poc`, `civica_elections_poc`, `civica_finance_poc`, `civica_votes_presence_poc`.

### price-index.ts
Fonte: API de agregados do IBGE (`servicodados.ibge.gov.br/api/v3/agregados/`) — série do IPCA. Comando: `collect-price-index --index ipca`. Usado para deflacionar/comparar valores de despesa entre meses diferentes — utilitário transversal, não é conteúdo legislativo em si.

### federal-executive.ts, hdi-global.ts, pisa.ts, public-debt.ts
Fora de escopo desta seção — Executivo federal / indicadores macro nacionais (ver seção "Coletores — Executivo e Território").

---

## Coletores — Legislativo Estadual (Assembleias)

Arquitetura: cada Assembleia Legislativa é uma "Casa" (`HouseConfig`) registrada num `ProviderRegistry`, com `bindings` por domínio (`identity`, `legislative`, `participation`) apontando pra um provider. Há cobertura de identidade/proposições/movimentações em 17 de 27 unidades (26 estados + DF), mais módulos específicos de gastos (`state-finance`, 14 unidades) e de emendas parlamentares estaduais (`state-budget`, 15 unidades) que não dependem do provider de identidade.

### Providers de identidade + legislativo (um motor por Casa ou grupo de Casas)

- **alap** (Amapá/AP) — motor próprio: `apps/collector/src/state/providers/alap/*`. Config em `alap/config.ts`: domínios `identity` (nome, partido) e `legislative` (proposals, movements, authorship), `priority 100`, `mergeStrategy exclusive`.
- **alemalegis** (Maranhão/MA) — motor próprio e-Legis. Domínios `identity` (só nome) e `legislative` (proposals, authorship, movements).
- **alep** (Paraná/PR) — API própria com módulo de `discovery.ts` separado; domínio só `legislative` (proposals, authorship, movements) — sem binding de identidade próprio nesta Casa.
- **ales** (Espírito Santo/ES) — motor próprio; domínios `identity` (nome, partido) e `legislative` (proposals, movements, authorship).
- **sapl** — motor open-source SAPL (usado por várias Assembleias), cobrindo em lote **AC, AL, AM, MT, PI, RR, TO, PB** (bases em `https://sapl.al.{uf}.leg.br`) via `sapl/multi-config.ts`, e **RO** isoladamente via `sapl/ro-config.ts` (prioridade 0, mesma API). Domínios: `identity` (people, mandates, party_membership), `legislative` (proposals, authorship, movements) e **`participation`** (sessions, votes, attendance) — é o único grupo de providers com dado de presença/voto em sessão plenária capturado estruturalmente. Endpoints REST: `/api/parlamentares/parlamentar/`, `/mandato/`, `/filiacao/`, `/materia/materialegislativa/`, `/materia/autoria/`.
- **alba-nopapercloud** (Bahia/BA) — motor comercial NoPaperCloud (`albalegis.nopapercloud.com.br/spl/`). Função única `runAlbaNopapercloud`/`parseProcess` — cobre processo legislativo (proposições).
- **alepa-devexpress** (Pará/PA) — front-end DevExpress (`alepa.pa.gov.br`), parsing de "initial state" embutido no HTML (`parseInitialState`, `parseDxEnvelope`, `parseCards`, `parseDetail`) — SPA sem API JSON pública, dado extraído do estado inicial serializado na página.
- **alesc-elegis** (Santa Catarina/SC) — portal e-Legis (`portalelegis.alesc.sc.gov.br`), com `parseCatalog`/`parseDetail`.
- **alesp-open-data** (São Paulo/SP) — único provider com dados abertos em JSON nativo e sem scraping: `www3.al.sp.gov.br/repositorio/dados-abertos/output/json/{deputados,despesas_gabinetes,documento_autor,proposituras}.json`. Cobre identidade, proposições e despesas de gabinete na mesma fonte (`mapExpense`, `mapMembership`, `mapPerson`, `mapProposal`).
- **almg-open-data** (Minas Gerais/MG) — API v2 própria (`dadosabertos.almg.gov.br/api/v2/`), `runAlmgIdentity`/`parseAlmgMembers` — cobre só identidade.
- **cldf-ple** (Distrito Federal) — API do Plenário Eletrônico da CLDF (`ple.cl.df.gov.br/pleservico/api/public`), `mapPerson`/`mapProposal`, com função `redact` (indício de anonimização de algum campo sensível na fonte).

### state-budget (emendas parlamentares estaduais — módulo de controle/recuperação de fases antigas)
`apps/collector/src/state/providers/state-budget/source-runtime.ts`. Comentário no código: "Runtime contracts recovered from P23.1–P23.6" — reconstrói a camada de download oficial que faltava nos scripts de fase antiga (`scripts/p23_*.py`), hoje publicando em `civica_state_budget.revisions` + `active_publications`. Cobre 15 estados: AC, AL, ES, MG, MS, PA, PB, PI, PR, RN, RO, RR, RS, SE, SP. Cada contrato declara: `fetchMode` (FULL_SNAPSHOT / PAGINATED_API / PARTITIONED_SNAPSHOT / CUMULATIVE_SNAPSHOT / DOCUMENT_SERIES), recursos exatos com URL (ex.: ES → CSVs de emendas estaduais 2026 e execução; MG → CSV da ALMG; RS → JSON Power BI; SP → ZIP de dados abertos de transparência; PA/PR/RO → APIs JSON próprias; AC → planilha Google Sheets publicada como CSV), e `dataThrough` (data de corte real dos dados, quando conhecida). Granularidade: emenda individual, com designação e execução separadas quando a fonte permite.

### state-finance (despesas/verba indenizatória de deputado estadual)
`apps/collector/src/state/providers/state-finance/index.ts` define `StateExpenseRecord` (mecanismo, competência, categoria, fornecedor/documento, valor bruto/reclamado/reembolsado/glosado, granularidade `itemized`|`aggregated`) e um contrato de status por Casa com 8 estados possíveis (`operational_itemized`, `operational_aggregated`, `partial_operational`, `parser_blocked_by_unextractable_source`, `source_proven_contract_unresolved`, `implementation_pending`, `source_mechanics_pending`, `source_fetch_blocked`, `source_schema_insufficient`, `source_published_lag`) — ou seja, o próprio código rastreia quais fontes estaduais estão de fato operacionais vs. bloqueadas. Cobre 14 Casas: AL (VIAP, HTML), AM (`aleam_ceap_pdf`, PDF por mês/parlamentar), BA (`partial_operational`, HTML), CE (CSV, `operational_itemized`), DF/CLDF (CKAN dataset), GO (`source_fetch_blocked` — bloqueado na fonte), MG (HTML por id), MS (CSV, `operational_itemized`), PI (`partial_operational`, HTML/grid), RO (`source_schema_insufficient`), RR (HTML), SC (CSV `operational_itemized`), SE (HTML), SP (reaproveita o JSON da ALESP). Núcleos dedicados por complexidade de parsing: `am-core.ts`, `ap-core.ts`, `ce-core.ts`, `df-core.ts`, `mg-core.ts`, `ms-core.ts`, `pe-core.ts`, `rn-core.ts`, `sc-current.ts`, `se-core.ts`, `sp-core.ts`, `to-core.ts`, mais `wave-a.ts`/`live-wave-a.ts`/`live-wave-b.ts` (ondas de implementação) e `core-adapter.ts` (adaptador comum).

### Arquivos raiz de `state/`
- **contracts.ts** — define os tipos-contrato (`HouseConfig`, bindings por domínio/capability/priority/authority/mergeStrategy) que todo provider acima implementa.
- **identifiers.ts** — fábricas de id tipado (`houseCode`, `providerId`, `externalId` etc.).
- **registry.ts** — `ProviderRegistry`, onde cada `register*()` acima se registra.
- **legislative-publication.ts / personnel-publication.ts / timeline-publication.ts** — pontes de publicação específicas por domínio (proposições, pessoal/mandatos, linha do tempo) — pegam o normalizado do provider e gravam no Postgres público.
- **persistence.ts** — camada de persistência genérica partilhada.
- **validation.ts** — validação de schema/consistência antes de publicar.
- **observability.ts** — métricas/logging da coleta estadual.
- **index.ts** — ponto de entrada que registra todas as Casas acima no `ProviderRegistry`.

---

## Coletores — Executivo e Território (educação, saúde, segurança, bem-estar, finanças)

### cnes.ts
Fonte: FTP do DATASUS (`ftp.datasus.gov.br/dissemin/publicos/CNES`), arquivos `.dbc` por UF×competência×tipo (ST=estabelecimentos, LT=leitos, EQ=equipamentos, PF=profissionais por município×CBO). Extrai: identidade de estabelecimento (CNES), leitos (existentes/SUS por tipo), equipamentos, vínculos/pessoas por município×grupo CBO; deriva indicadores IND-SAU-05/05S (leitos por 1.000 hab.). Granularidade: estabelecimento de saúde, mensal, por UF. Armadilha: município "ignorado" do DATASUS (código xx0000) precisa resolução especial; publicação é bloqueada se >0,2% dos registros não mapear território. Destino: `civica_exec.exec_sau_cnes_estab/_leito_v/_equip_v`, `exec_ind_value`.

### contratos.ts
Fonte: pacotes RAW do PNCP já coletados por `pncp.ts` (contratos institucionais ligados a órgãos de segurança/temas) + Portal +Brasil/Transferegov (Siconv, CSV zipado `repositorio.dados.gov.br`). Extrai: contratos classificados (órgão×tema×valor) e transferências voluntárias (convênios/termos de fomento, por natureza do beneficiário). Granularidade: UF×ano (contratos), UF×ano (transferências). Armadilha: retificação mensal — a última linha do mês prevalece; PF beneficiária nunca é persistida (só PJ). Destino: `exec_fin_contract/_supplier`, `exec_fin_transfer`.

### crime.ts
Módulo comum dos 7 coletores estaduais de criminalidade (não é fonte própria). Fornece `fetchSnapshot` (download com cópia por data+dedupe por hash) e `publishCrimeSource` (publica fatia UF×ano com indicadores + cobertura). Garante reconciliação: Σ municípios = UF por indicador×mês. Destino comum: `exec_ind_value` (indicadores de criminalidade) + tabela de cobertura por slot.

### crime-ce.ts
Fonte: página de estatísticas da SSPDS-CE (`ce.gov.br/sspds/estatisticas`), planilhas `CVLI_<mês>.xlsx`/`CVP_<mês>.xlsx` descobertas por link dinâmico. Extrai: homicídios (CVLI) e CVP agregados por município×mês×natureza. Granularidade: município, mensal. Armadilha: supressão de células <3 (privacidade); mês mais recente é sempre preliminar.

### crime-es.ts
Fonte: CSV público da SESP-ES (`one.s3.es.gov.br/.../MICRODADOS_OCORRENCIAS.csv`), atualizado diariamente. Extrai: ocorrências agregadas em memória por município×mês×tipo a partir de microdados (nunca grava hora/bairro/local). Granularidade: município, mensal. Armadilha: tipo de incidente não reconhecido pelo dicionário derruba a carga (nunca ignorado em silêncio); último mês é parcial.

### crime-mg.ts
Fonte: portal CKAN de dados abertos de MG (SEJUSP), 4 pacotes (`crimes-violentos`, lesão corporal, furto, homicídio consumado), já agregados município×mês×natureza pela própria fonte. Granularidade: município, mensal. Armadilha: corta meses futuros preenchidos com zero (`truncateFutureZeros`) — só o último mês com dado real fica.

### crime-pe.ts
Fonte: 4 páginas de estatísticas da SDS-PE, XLSX de microdados por natureza (CVLI/CVP/estupro/violência doméstica). Armadilha real documentada: HTTPS cai por timeout nessa rede — usa HTTP com retomada; grafias de município divergem do IBGE (dicionário de aliases próprio). Granularidade: município, mensal; supressão <3.

### crime-rj.ts
Fonte: ISP-RJ, 2 CSVs públicos (`BaseMunicipioMensal.csv`, `DOMensalEstadoDesde1991.csv`), grade completa dos 92 municípios desde 1991. Extrai: ~20 variáveis criminais por município×mês (dicionário oficial ISP). Armadilha: zero é declarado (não ausência); mês totalmente vazio não foi publicado pela fonte e é excluído; usa a série estadual como controle independente de soma.

### crime-rs.ts
Fonte: SSP-RS, planilhas XLSX anuais descobertas por link na página (`ssp.rs.gov.br/indicadores-criminais`). Extrai: 15 indicadores por município×mês desde 2012 (anos antes disso são `.xls` legado, não carregados). Armadilha: WAF pode bloquear a descoberta de links (mínimo de 10 planilhas exigido); período declarado no texto da planilha define até que mês aceitar.

### crime-sp.ts
Fonte: índice JSON da SSP-SP (SPA), arquivos XLSX anuais de ~200 MB (um B.O. por linha, com endereço/coordenadas). Extrai: só município (COD IBGE)×mês×natureza via extração Python em streaming — nada de pessoal/local sai do processo. Granularidade: município, mensal; supressão <3; último mês é preliminar.

### demas.ts
Fonte: API DEMAS (`apidadosabertos.saude.gov.br/cnes/estabelecimentos`), paginação de 20 itens. Extrai: nome, razão social, endereço, CEP, coordenadas de estabelecimentos institucionais (nunca telefone/e-mail/consultório individual). Granularidade: estabelecimento, snapshot do dia. Armadilha: só atualiza colunas descritivas, nunca cria estabelecimento nem toca intervalos. Destino: `exec_sau_cnes_estab` (update).

### educacao.ts
Fonte: Censo Escolar INEP (ZIP único 2007–2024; tabelas `Tabela_Escola/Matricula/Turma` via Range HTTP em 2025+). Extrai: cadastro de escola (dependência, localização, situação, matrícula). Granularidade: escola, anual (2007–2025). Armadilha: o parser whitelista colunas; publica por UF com verificação de INEP duplicado.

### educacao-complemento.ts
Fonte: RAW complementar do PNCP (`raw/pncp/compras` e `/termos`) já coletado por outro script. Extrai: contratações (compras) e termos/aditivos dos contratos educacionais, ligados por `compra`/`pncp_id`. Granularidade: UF×ano. Armadilha: cobertura declara `pending` explicitamente para páginas ainda não coletadas — nunca tratado como zero.

### educacao-contratos.ts
Fonte: pacotes mensais RAW do PNCP (os mesmos de `pncp.ts`), classificando contratos educacionais (exclui ensino superior). Granularidade: UF×ano, 2021+. Armadilha: retificação mensal (última linha do mês prevalece); contrato sem CNPJ de órgão/ente é rejeitado e contado. Destino: dataset 114 (`edu_contract`/`_class`).

### educacao-doc.ts
Fonte: tabelas 2.1/2.2 da Sinopse Estatística do Censo Escolar (planilhas oficiais convertidas em JSON/TSV). Extrai: docentes por território (não por escola). Granularidade: UF/Brasil, anual. Destino: `exec_edu_doc_terr`.

### educacao-flow.ts
Fonte: páginas de indicadores do INEP — taxas de rendimento (TXR), distorção idade-série (TDI), transição (TRN) e INSE (2019/2021/2023), inventário via CSV próprio. Extrai: taxas por escola/município/UF e nível socioeconômico. Granularidade: escola/município/UF, edições específicas. Armadilha: INSE 2011–2015 usa metodologia antiga e não entra; checagem de soma declarada vs. calculada (`sumOff`).

### educacao-ind.ts
Fonte: 7 famílias de indicadores educacionais do INEP (alunos/turma, horas-aula, % docentes com superior, adequação da formação docente, esforço docente, regularidade do corpo docente, complexidade de gestão), ZIPs por família×nível×ano. Granularidade: escola/município/UF. Destino: `exec_edu_ind_school/_terr`.

### educacao-infra.ts
Fonte: mesmo arquivo de escolas do Censo (ZIP 2007–2024; `Tabela_Escola` 2025+). Extrai: variáveis de infraestrutura (internet, etc.) por escola, catalogadas via `INFRA_VARS`. Granularidade: escola, anual. Armadilha: verifica que agregado (internet sim/não) bate exatamente com a soma das escolas antes de publicar.

### educacao-learn.ts
Fonte: Ideb (ZIPs oficiais por nível: Brasil/UF/município/escola, edição 2025) e Saeb (XLSX/XLSB/RAR por edição 2017/2019/2021/2023/2025, descompactados via 7-Zip). Extrai: proficiência/fluxo por nível territorial e por escola. Granularidade: escola/território, edições específicas (bienal/irregular). Armadilha: Saeb 2021 tem um arquivo extra só de alfabetização; XLSB exige extração via Python separada do XLSX.

### educacao-obras.ts
Fonte: API Obrasgov (`api.obrasgov.gestao.gov.br`) — projetos por UF×situação, execução física e financeira (empenhos) nacionais. Paginação lenta e com contagem de total não confiável. Granularidade: projeto de obra, snapshot. Destino: `raw/obrasgov/...` (RAW paginado via `raw-paged.ts`).

### educacao-obras-publish.ts
Consome o RAW de `educacao-obras.ts` + contratos educacionais do PNCP que apontam obras via CIPI. Extrai: obras ligadas a contrato, com execução física/financeira. Granularidade: UF, competência = mês da coleta. Armadilha: cobertura declara páginas que falharam (`pending`) separado por UF; nunca presume conclusão.

### educacao-oferta.ts
Fonte: mesmo Censo Escolar (matrícula/turma). Extrai: matrícula básica e turmas por escola, oferta educacional. Granularidade: escola, 2007–2025. Armadilha: verifica consistência com o bit "tem matrícula" do cadastro e que agregados somam exatamente as escolas.

### efetivos.ts
Fontes múltiplas: PDF do Fórum Brasileiro de Segurança Pública (Raio-X das Forças de Segurança 2026), pesquisas IBGE ESTADIC/MUNIC (perfil de estado/município — presença de guarda municipal, delegacia etc.), e SIAPE (ZIP mensal de servidores federais, agregado só por órgão — nunca dado pessoal, descartado após agregação). Granularidade: UF/Brasil (FBSP/ESTADIC), município (MUNIC), órgão federal mensal (SIAPE). Armadilha: Σ 27 UFs deve bater com a linha Brasil (verificação aditiva) em todas as 3 fontes IBGE/FBSP.

### epi.ts
Fonte: DATASUS FTP — SINASC/SIM (nascidos vivos/óbitos, `.dbc` por UF×ano, com versão preliminar para anos recentes), SIPNIBD (cobertura vacinal, parquet nacional único), SIH-RD (internações hospitalares, `.dbc` por UF×mês). Extrai: indicadores de mortalidade infantil/materna (prematuridade, cesárea), cobertura vacinal por rótulo canônico (IDs dinâmicos), internações por hospital e por município com ICSAP. Granularidade: município/hospital, mensal/anual. Armadilha: cobertura vacinal pode passar de 100% (é dose, não pessoa) — flag `above100`; SIH nacional só publica com as 27 UFs completas.

### federal.ts
Fonte: Portal da Transparência (`portaldatransparencia.gov.br/download-de-dados`), execução mensal e orçamento anual, CSV por unidade (sem credor). Extrai: despesas por função/subfunção/programa/ação/UO, dotação inicial/atualizada. Granularidade: nacional (União), mensal, desde 2014. Armadilha: WAF do Portal devolve 405/403/429 sob carga — espera longa (até 40 min) e retoma, nunca desiste na 1ª recusa.

### financas.ts
Fonte: pacotes RAW do Siconfi já coletados (`siconfi.ts`) — DCA Anexo I-E/I-C/I-D/I-G, RREO Anexo 02. Extrai: despesa por função/subfunção, receita, GND, RP, por ente (UF/município/União). Granularidade: UF/município/União, anual (DCA) ou bimestral (RREO). Armadilha: reconciliação verifica que indicador de função 06 bate exatamente com o fato persistido; função 12 (Educação) tem publicação própria reaproveitando o mesmo RAW.

### http-gate.ts
Infraestrutura compartilhada (não é fonte própria): limitador de requisições com espaçamento adaptativo (dobra em 429, relaxa após sucessos) e escrita serializada em arquivo (`appendSerial`, evita corromper JSONL sob concorrência no Windows). Usado por `pncp.ts` e outros coletores paginados.

### inep-censo.ts
Fonte: página oficial de microdados do Censo Escolar (`gov.br/inep/.../censo-escolar`), descoberta de links por regex. Extrai/baixa: ZIP único por ano (2007–2024) ou cópia seletiva por Range HTTP das tabelas Escola/Matrícula/Turma (2025+, ZIP de 537 MB — nunca Gestor/Docente, minimização). Granularidade: edição anual, 2007–2025.

### inep-superior.ts
Contrato de fonte (não implementação ainda): URLs do Censo da Educação Superior e Sinopse (2022–2024), com identidade natural de oferta (IES×curso×município×modalidade×dimensão). Nota: `TP_DIMENSAO` 3/4 = nacional/exterior, sem território inventado.

### pncp.ts
Fonte: API de consulta do PNCP (`pncp.gov.br/api/consulta/v1/contratos`), um pacote RAW por mês (`pncp/contratos/AAAA/MM.jsonl.gz`), verbatim por página. Extrai: nada aqui — é só coleta bruta paginada (reaproveitada por `contratos.ts`, `educacao-contratos.ts`). Granularidade: nacional, mensal, desde 2021 (volume relevante só a partir de 2022). Armadilha: mês corrente é sempre reescrito (nunca reutilizado); limitador de taxa próprio por host.

### prisional.ts
Fonte: SISDEPEN (`gov.br/senappen`), 19 ciclos semestrais (2016/2 a 2025/2) em CSV por download direto (ciclos 2014/2015 em formato INFOPEN antigo, fora do contrato). Extrai: população carcerária por unidade prisional, por UF. Granularidade: unidade prisional, semestral. Armadilha: portal devolve HTML quando limita taxa — assinatura do cabeçalho CSV é conferida antes de aceitar; resolução de identidade de unidade é feita sobre todos os ciclos juntos (não ciclo a ciclo).

### raw-paged.ts
Infraestrutura compartilhada de paginação RAW com retomada (páginas verbatim em `.jsonl.gz` + `.meta.json` com páginas que falharam). Usado por `educacao-obras.ts` (Obrasgov). Nunca interpreta conteúdo; cobertura incompleta é sempre declarada, nunca silenciada.

### seguranca.ts
Módulo central de segurança: SIM (mortalidade violenta, DATASUS `.dbc` por UF×ano, residência e ocorrência nacional) e VDE/SINESP (Banco de Dados de Violência e Estupro, XLSX anual nacional único). Extrai: óbitos por agressão/intervenção legal/guerra/indeterminado (SIM) e eventos de violência por município (VDE, com crosswalk de nomes). Granularidade: município, mensal (SIM)/anual (VDE). Armadilha: Σ municípios + município ignorado deve igualar a UF (reconciliação obrigatória) nas duas fontes; arquivo VDE reescrito gera change log completo.

### siconfi.ts
Fonte: API do Tesouro Nacional (`apidatalake.tesouro.gov.br/ords/siconfi`) — lista de 5.598 entes, DCA (I-E/I-G/I-C/I-D) e RREO (Anexo 02), uma chamada por ente. Extrai: pacotes RAW por UF×exercício (JSONL gzip), reaproveitados por `financas.ts`. Armadilha: resposta vazia é registrada como vazia (≠ zero); limitador global com pausa em 429.

### siope.ts
Fonte: API OData do FNDE (`fnde.gov.br/olinda-ide`), 4 componentes (dados gerais, despesas por função educação, indicadores, informações complementares) por UF×ano. Extrai: despesa educacional declarada pelo ente, indicadores SIOPE retidos (6 códigos). Granularidade: UF/município, anual (período 6 = fechamento do exercício). Armadilha: hash de publicação é semântico (ordena linhas antes de hashear), pois a API pode reserializar o mesmo conteúdo.

### storage.ts
Infraestrutura comum de armazenamento RAW (usada por todo o módulo `exec/`): `fetchRaw`/`registerLocalRaw` gravam arquivo + manifesto com hash/competência/UF/dataset; `assertVolume`/`assertCanDecode`/`assertCanStore`/`assertPgHeadroom` são guardas de segurança operacional (espaço em disco, memória de descompactação, headroom do Postgres); `runPython` chama os scripts de extração em `scripts/exec/*.py`; `assertZipIntact` confere CRC antes de aceitar um ZIP.

### tcepe.ts
Fonte: API `DespesasEstaduais` do TCE-PE (único Executivo estadual com função+UG+natureza+estágios documentado nesta onda), uma chamada por exercício filtrada por função "Segurança Pública" (limite de 100.000 linhas). Extrai: empenhos por mês×UG×subfunção×programa×ação×natureza. Granularidade: Pernambuco, mensal, desde 2014. Armadilha: filtro por UG não funciona na API (sempre devolve as 100.000 primeiras linhas) — perspectiva institucional fora de escopo.

### tcers.ts
Fonte: portal de dados abertos do TCE-RS (`dados.tce.rs.gov.br`), CSV ZIP anual de empenhos municipais, desde 2013. Extrai: despesas da função Segurança (06) de prefeituras (nunca câmaras/autarquias) por UO×subfunção×programa×natureza. Armadilha real: o arquivo do ano seguinte reenvia ~98% das operações do ano anterior — soma dos arquivos duplicaria; usa só a remessa do próprio ano do fato.

### transito.ts
Fontes múltiplas do Senatran/PRF/Denatran: SIM-trânsito (óbitos no trânsito, reaproveitando arquivos do SIM), frota por município/UF (Senatran, planilhas mensais por página anual), PRF (acidentes agrupados por ocorrência, ZIP anual via Google Drive), RENAEST (sinistros, pacote cumulativo CKAN, original descartado após agregação — sem dado pessoal retido) e infrações (Denatran, CSV/XLSX mensal). Granularidade: município, mensal/anual conforme fonte. Armadilha: nenhuma fonte de trânsito usa CAPTCHA, mas a página do RENAEST exige descarte do original por política de retenção de dado pessoal.

### federal-executive.ts (raiz de `src/`)
Fonte: mesmo CSV de candidatos do TSE já usado para o Congresso (`elections.ts`), filtrado para Presidente/Vice-Presidente eleitos. Extrai: mandato presidencial (posse 1/jan do ano seguinte, 4 anos), com foto espelhada via Range HTTP do ZIP do TSE. Granularidade: nacional, por eleição. Destino: `exec_executive_mandate` (uf='BR').

### hdi-global.ts (raiz de `src/`)
Fonte: espelho público da Our World in Data (CSV do IDH do PNUD), filtrando só Brasil/América do Sul/Mundo de ~6.000 linhas globais. Granularidade: anual, 1990+. Paralelo ao IDHM nacional (metodologia diferente, nunca a mesma série). Destino: `exec_hdi_global`.

### pisa.ts (raiz de `src/`)
Fonte: espelho OWID do PISA (OCDE), 3 disciplinas (matemática/leitura/ciências), Brasil + médias OCDE/participantes já calculadas pela fonte. Granularidade: edição (2003–2022, 7 ciclos), só nível país. Destino: `exec_pisa_score`.

### public-debt.ts (raiz de `src/`)
Fonte: série SGS 13762 do Banco Central (Dívida Bruta do Governo Geral, % do PIB), mensal desde dez/2006. Armadilha real: o endpoint devolve 304 para o mesmo parâmetro repetido (CDN na frente da API) — exige parâmetro cache-buster. Destino: `exec_public_debt`.

### pncp-enrichment.ts (raiz de `src/`)
Nota: é um coletor do lado Legislativo (CAMARA/SENADO, `institutional_contracts`), não Executivo/Território — vincula contratos locais do Congresso a contratos do PNCP por fornecedor+ano+número (ver seção "Coletores — Legislativo Federal").

---

## Coletores — Judiciário (tribunais)

Os 21 arquivos `judiciary-tj*.ts` cobrem 21 dos 27 Tribunais de Justiça estaduais (mais o TJDFT), cada um com fonte e método próprios — nenhum reaproveita API/parser de outro. Todos nunca gravam nome/CPF de servidor individual (só agregado por carreira/cargo/classe) e todos convergem para o mesmo vocabulário de pessoal (Estáveis/Não-Estáveis/Vagos/Aposentados/Instituidores de Pensão/Beneficiários de Pensão) e de financeiro (Inciso/Alínea da Resolução 102/CNJ).

### judiciary-tjce.ts — TJCE (Ceará), 1º piloto
Fonte: API REST documentada e tokenizada (`tjce.jus.br/rest`), único TJ desta série com API — devolve um índice de arquivos mensais (nunca dado estruturado direto). Extrai: pessoal (Anexo IV-A/B, `.xlsx`) e financeiro (Anexo I, `.ods`/`.xls`) + fornecedores. Granularidade: mensal. Armadilha: "Aposentados" é um total por cargo repetido sem variação linha a linha (nunca somar cru).

### judiciary-tjsc.ts — TJSC (Santa Catarina), 2º
Fonte: arquivos diretos sem API (URLs descobertas por reconhecimento manual). Extrai: pessoal (Anexo IV-a, quadrimestral) e fornecedores anuais com CNPJ e granularidade mensal. Financeiro é lacuna documentada (só PDF por mês, folha nominal é portal só-JS). Armadilha: linhas "<Carreira> Total" e "Total" final são rollups que dobrariam a conta se não excluídas.

### judiciary-tjba.ts — TJBA (Bahia), 3º
Fonte: `.ods` diretos. Extrai: fornecedores (formato "item 42" padrão CNJ, CNPJ real) e pessoal por LOTAÇÃO/comarca (TLP2 direto à atividade judicante, TLP3 administração) — não por carreira/cargo como TJCE/TJSC. Armadilha real: bug de vocabulário (KPI zerado por status "TLP" novo, corrigido no piloto); orçamento é sistema dinâmico, não arquivo.

### judiciary-tjgo.ts — TJGO (Goiás), 4º
Fonte: sistema próprio de RH (`gestaodepessoas.tjgo.jus.br`) para pessoal, via `.xlsx` exportável por URL parametrizada (confirmado público sem sessão). Financeiro é 100% Power BI embutido — lacuna confirmada, não "ainda não validada". Armadilha real: coluna "Vagos" repetida sem variação por cargo (invertido do padrão do TJCE, onde era "Aposentados").

### judiciary-tjes.ts — TJES (Espírito Santo), 5º
Fonte: WordPress comum, arquivos `.xls` (BIFF binário, exige `xlsx`/SheetJS em vez de `exceljs`) com nome previsível por competência. Extrai: pessoal (Anexo IV-A/B) e execução orçamentária dos contratos (fornecedores). Coleta limpa — bug pego antes de rodar.

### judiciary-tjrj.ts — TJRJ (Rio de Janeiro), 6º
Fonte: PDF (`portaltj.tjrj.jus.br`), 1º tribunal desta série via PDF em vez de planilha. Extrai texto via `pdf-parse` (a API `getTable` trava com erro real de geometria). Estrutura de anexos mais completa já vista (A-H). Fornecedores é lacuna confirmada (página quebrada no próprio site). Armadilha: nome do cargo só aparece na 1ª linha do grupo (carry-forward).

### judiciary-tjam.ts — TJAM (Amazonas), 7º
Fonte: `.xlsx` reais em URL por número de anexo (`tjam.jus.br/media/com_res102cnj`); o Anexo IV real (quadro de servidores) é Power BI — lacuna confirmada por sondagem. Extrai: Anexo I (financeiro por categoria) e Anexo V (só magistrados, agregado por cargo). Achou e corrigiu bug pré-existente de ano hardcoded que também escondia dado de 2026 do STJ.

### judiciary-tjrr.ts — TJRR (Roraima), 8º
Fonte: portal Joomla com links gerados dinamicamente por navegação (sem padrão de URL previsível). Fonte mais rica da série: Anexo I mensal (não quadrimestral), fornecedores com CPF já mascarado pela própria fonte, Anexo IV completo (a-h). Coleta limpa de 1ª.

### judiciary-tjpa.ts — TJPA (Pará), 9º
Fonte: CMS institucional sem extensão na URL (`VisualizarArquivo?idArquivo=N`) — só o texto do link ("XLS"/"CSV"/"PDF") indica o formato, não a URL. Extrai: Anexo IV completo (a, b, e — c/d/f/g são recortes redundantes, h é benefício assistencial). Armadilha real: linha "TOTAL -" residual dobraria contagem se não excluída (confirmado por soma).

### judiciary-tjpe.ts — TJPE (Pernambuco), 10º
Fonte: app ScriptCase embutido via iframe (SPA de verdade, sem URL de export) — 1º tribunal desta série sem arquivo estático, via Playwright lendo a grade renderizada linha a linha. Fornecedores: 403 Forbidden confirmado (não contornado). Armadilha real: paginação com clique silencioso — precisa detectar se a página "visualmente" ainda não avançou (`blockUI`/assinatura da 1ª linha).

### judiciary-tjpi.ts — TJPI (Piauí), 11º
Fonte: HTML server-renderizado (sem SPA/Playwright), mas Anexo I exige cookie de sessão obtido só no 1º GET de uma conexão TCP nova (`node:https` com `keepAlive:false`, já que o `fetch` padrão reaproveita conexão e perde o `Set-Cookie`). Armadilha real: valor de "Vagos" negativo na fonte, excluído do banco como anomalia.

### judiciary-tjrs.ts — TJRS (Rio Grande do Sul), 12º
Fonte: CSVs com URL fixa por mês (`windows-1252`), fonte mais rica em arquivos (4, incl. fornecedores). Armadilha real: "Relação de Contratados" vem com a linha inteira entre aspas (nunca visto nos 11 tribunais anteriores); regra de agregação de "Vagos" é diferente da dos outros 5 campos (soma de todas as linhas, não só rollup).

### judiciary-tjmg.ts — TJMG (Minas Gerais), 13º
Fonte: PDF pré-agregado (1 página só, carreiras já somadas, sem padrão/nível individual) + app JSF para financeiro (ano inteiro numa consulta). Fornecedores exige CNPJ/nome específico — sem listagem em massa, fora de escopo. Bug real corrigido: `await` ausente em try/finally fechava o browser em voo; dado real (Inciso V) tinha sido descartado como falso duplicado.

### judiciary-tjsp.ts — TJSP (São Paulo), 14º, maior tribunal do país
Fonte: PDF posicional (coordenadas x/y via `pdfjs-dist`, não texto linear, que embaralha ordem). Financeiro via POST direto a endpoint que devolve JSON com URL do PDF real; usa seção-resumo para evitar dupla contagem (PDF item-level tem ~225 rubricas não desambiguáveis com segurança). 4 bugs reais de "stitching" de rótulo corrigidos (coordenadas absolutas mudam entre meses — nunca hardcodeadas).

### judiciary-tjse.ts — TJSE (Sergipe), 15º
Fonte mais limpa da série: HTML estático (app legado CSP, mas dados já num `<table>` delimitado por comentário) + XLSX — nunca PDF nem Playwright. Bug real na própria fonte: linha "TOTAL - GERAL" internamente inconsistente (dif. de 130, confirmado 2x); arquivo de fornecedores é cumulativo por ano (só o mais recente precisa ser baixado). Bug real de `parseBR` (vírgula vs. ponto decimal) corrigido.

### judiciary-tjac.ts — TJAC (Acre), 16º
Fonte: PDF quadrimestral, sem nomes de carreira (só vínculo/escolaridade/regime de horas, ex. "SPJ/NS/40H"). Geometria posicional simplificada via `pdfjs-dist` (só 6 linhas-alvo). Achado real de layout: linha de TOTAL do Anexo I vem invertida (valor antes do rótulo). Fornecedores fora de escopo — fonte não publica em lote (investigação extensa confirmou).

### judiciary-tjmt.ts — TJMT (Mato Grosso), 17º
Fonte: ODS estático (só a folha de pagamento é SPA, nunca usada aqui). TJAP foi descartado antes deste por exigir reCAPTCHA real na submissão (barreira deliberada, não contornada). Armadilha real: coluna "Total" do arquivo é "Total OCUPADOS" (não soma Vagos, apesar do nome); sem headcount de aposentados/pensionistas em nenhum anexo (gap real da fonte).

### judiciary-tjdft.ts — TJDFT (Distrito Federal), 18º
Fonte: JSON nativo via sessão ASP clássica (GET para cookie + POST com Referer) — melhor fonte de pessoal da série, zero Playwright/parsing de tabela. 403 antigo não existe mais (reavaliado). Anexo I é CSV "largo" sem nenhuma linha de TOTAL para conferência (soma é só informativa). Fornecedores descartados por estarem ~2 anos desatualizados.

### judiciary-tjal.ts — TJAL (Alagoas), 19º
Fonte: API JSON achada via bundle do SPA (`cadastrotransparencia.tjal.jus.br/api/listarAnexos`), sem sessão. Geometria do PDF mais confusa já vista (texto lido por coluna, não por linha — pior que TJSP) — exige clustering próprio para rótulos rotacionados. Fornecedores completos em várias sessões (1º com essa cobertura); formato numérico americano.

### judiciary-tjma.ts — TJMA (Maranhão), 20º
Escopo reduzido real e documentado: item (a) Cargos Efetivos (a métrica central de toda a série) está com link morto (404) sem substituto; item (e) Magistrados igual. Só item (b) Comissionados mapeia pro vocabulário desta série. Fornecedores também mortos (404). Anexo I em CSV windows-1252. TJRO foi descartado por WAF anti-bot confirmado (Rybena, HTTP 420).

### judiciary-tjms.ts — TJMS (Mato Grosso do Sul), 21º
Memória antiga de "portal morto" era falsa — Confluence institucional revelou os PHPs reais via REST API pública. CSV em ISO-8859-1 com célula de cabeçalho multi-linha entre aspas. Achado real: linha "TOTAL ESCRIVÃO" com Subtotal inconsistente (campo derivado, nunca verificado). HTML de financeiro tem `<tr>` malformado em toda linha "Total:" — parser nunca depende de fechamento de tag. Fornecedores fora de escopo por desproporção de esforço (livro-caixa por transação, ~54 pág./mês).

### STF e STJ (nota de escopo)
Não existem arquivos `judiciary-stf*.ts`/`judiciary-stj*.ts` na árvore atual de `apps/collector/src` (confirmado por grep). Os dados de STF (remuneração, jurisprudência, temas, fotos de ministros) e STJ (precedentes) que alimentam `packages/db/src/postgres-judiciary-stf*.ts`/`-stj.ts` e as rotas `/judiciario/stf/*`/`/judiciario/stj/*` foram coletados por scripts que não permanecem no código-fonte atual do coletor (prováveis scripts avulsos de uma sessão anterior, não retidos como módulo reutilizável) — diferente dos 21 TJs, que têm coletor dedicado e versionado.

---

## Páginas — Legislativo

### /legislativo
Hub do Congresso Nacional (Senado + Câmara), ponto de entrada do domínio Legislativo.
- **Hero**: gradiente verde-escuro; eyebrow "Legislativo · Congresso Nacional"; H1 "Entenda quem te representa, pelos dados."; busca (`SearchBar`) com exemplos de atalho (Flávio Bolsonaro, Gleisi Hoffmann, PL, São Paulo); nav de atalhos (Panorama por Casa, Vote Match, Rankings, Proposições). Painel lateral do hero: mapa coroplético do Brasil de custo total mediano por UF (Senado ou Câmara, 5 faixas de cor `mapRamps.rose`), clicável por UF, com card de valor ao selecionar um estado.
- **"O Congresso em 5 números"** (KPIs): Parlamentares (total + split Senado/Câmara); Custo mensal total (cota+gabinete+subsídio, Senado+Câmara); Maior bancada (partido + contagem); Proposições apresentadas (total + anos de cada Casa); Partidos representados.
- **CTA "Descubra quem vota como você"** → âncora `#como-voto`.
- **"Legislativo em Números"**: 3 `LegislativeCard` lado a lado — Senado Federal, Câmara dos Deputados, Assembleias Legislativas (27 Casas). Cada card: foto da fachada, badge, grade 2×2 (parlamentares; custo por mês; custo médio mensal; tempo médio de tramitação — ou, para Assembleias: deputados estaduais, custo por mês, custo médio mensal, partidos), faixa de destaque (participação em votações nominais / proposições por Assembleia).
- **"O Congresso em ação"** (`#congresso-em-acao`): toggle Senado/Câmara/Assembleias Legislativas → hemiciclo partidário (`PartyHemicycle`), donut de participação em votações nominais (ou, para Assembleias, proposições por status, já que não há voto nominal coletado nas 27 Casas) e linha de proposições apresentadas por mês.
- **"Qual parlamentar vota como você?"** (`#como-voto`): widget `VoteMatch` — responde votações nominais reais do Senado ou Câmara e vê o parlamentar/partido mais parecido e mais oposto.
- **"Explore os dados"** (`#explore-dados`): toggle Todos/Senado/Câmara; `FilterBar` (Estado, Partido); `DataTable` "Parlamentares do Congresso" com colunas Nome (foto+partido), Estado (sortável), Cargo, Custo total (ano) sortável (cota+gabinete+subsídio), Votação nominal (%), Proposições (link), Gabinete (vínculos + financeiro).
- **"Compare parlamentares"**: `ComparisonBar` (2 pessoas da mesma Casa).
- **"De onde vêm os dados?"**: cards de fonte — Senado Federal, Câmara dos Deputados, TSE, Portal da Transparência.

### Perfil de parlamentar (padrão comum: senadores/[id], deputados/[id], estaduais/[house]/deputados/[id])
As 3 Casas compartilham a mesma linguagem visual (hero + 4 abas: Visão geral, Gastos e equipe, Atuação parlamentar, Carreira política), mas com profundidade bem diferente.

**Federal (senadores/deputados, `parliamentarian-profile-page.tsx`)** — a implementação mais rica do site:
- **Hero** (`ProfileHero`): foto oficial, nome, partido+UF, cargo, início do mandato+legislatura; `CrachaPills` (situação do mandato, fatos de carreira, lacunas de dado); `QuickFacts` com 8 "crachás": custo mensal, custo anual, participação em votações, presença (ou leis, se Senado sem presença), proposições, relatorias, patrimônio declarado, equipe do gabinete — cada um linkando pra seção correspondente. Abaixo do hero: `TrajectoryTimeline` (linha do tempo horizontal de mandatos+partidos). Ao lado: `VoteHeatmapCard` (mapa de calor dos votos municipais do pleito mais recente vinculado). Ações: "Perfil oficial" (link externo) e "Comparar".
- **Aba Visão geral** (`#visao-geral`): `MissingDataNote` + 5 `NumberedSection`:
  1. **Como atua?** — `ProgressBar` de Presença em Plenário e Participação em votações; KPIs de Proposições apresentadas e Relatorias; `PersonThemesSummary` (barras de temas mais frequentes).
  2. **Como votou?** — tabela das 5 votações nominais mais recentes (colunas: Data, Proposição, Voto, Resultado, Fonte) + link "Ver histórico completo".
  3. **Emendas Pix** (só se houver dados) — resumo compacto (`PixOverviewCard`): total destinado, total pago, barra de % pago, maiores destinos.
  4. **Quanto custa o mandato?** — KPIs de custo por mês (média) e pessoas no gabinete.
  5. **Como evoluíram os bens declarados?** (só se houver candidatura) — `PatrimonySummary`: linha do total de bens declarados por eleição + variação entre as duas últimas.
  - Depois: `YearByYear` (tabela ano a ano de cota/presença/participação) e, só na aba Carreira, `MandateOverview` (2 cards: mandatos como parlamentar com datas, histórico partidário em timeline vertical com logo do partido).
- **Aba Gastos e equipe** (`#custos`, número 1): bloco "Quanto custa por mês" com valor grande + `BenchmarkRuler` (comparação com a Casa) + 4 `MonthlyCostPart` (Subsídio, Cota parlamentar, Gasto/folha de gabinete, Pessoas no gabinete); card "Cota para o mandato (identificada)" linkando para `/parlamentares/[source]/[id]/gastos` (detalhamento legado); `QuotaExplorer` (cota mês a mês, por rubrica e fornecedor); seção `#cobertura-despesas` (lista de anos completos/parciais, meses, registros). Mais abaixo (fora da navegação por abas, mas no mesmo DOM): seção **Equipe e recursos do gabinete** (`CabinetBreakdown`, número 7) — KPIs financeiros (custo total do gabinete / utilização / limite publicado, Câmara; ou competência / parcelas identificadas, Senado), tabela de equipe com busca (Nome, Vínculo, Cargo/código, Função, Fonte) e gráfico (linha de limite/gasto mensal da verba, Câmara; barra de rubricas da folha, Senado).
- **Aba Atuação parlamentar** (4 seções numeradas): **2 Ele participa?** (KPIs de presença/participação + `PresenceCalendar` na Câmara ou `ParticipationEvolutionChart` no Senado); **3 O que propõe?** (`ProposalsPanel`: proposições por tipo, autoria/relatoria/lei); **4 Como votou?** (`VoteThemeFilter` + tabela paginada de votações); **5 Onde atua?** (`AppointmentsPanel`: comissões, relatorias, cargos). Se houver Pix: seção **6 Emendas Pix** completa — card hero (destinado/pago + `FinancialLadder`), "Para onde foi o dinheiro" (`RankedBars` de beneficiários + UF), "Para quê" (áreas de política pública), "Custeio ou investimento" (`StackedBarChart`), "Como isso evoluiu" (`GroupedBarChart` por ano), tabela paginada de emendas (colunas: Emenda, Destinado, Pago, Divisão, Principal destino, Situação).
- **Aba Carreira política**: `MandateOverview` + seção **8 Eleições e patrimônio** (`ElectoralProfileSection`): filtros (ano/cargo/resultado), KPIs (última candidatura, votos recebidos, bens declarados), cards de variação patrimonial, linha de bens por eleição, mapa "De onde vieram os votos" (tabela de municípios por volume de voto), card por candidatura (receitas/despesas de campanha, bens declarados detalhados, financiadores). Por fim, seção **9 Como isso mudou ao longo do tempo?** (`HistoricalMetricTabs`: cota/presença/participação ano a ano).

**Estadual (`estaduais/[house]/deputados/[id]/*`)** — bem mais magro, pois a Assembleia não publica histórico:
- **Visão geral**: `StateProfileStory` (narrativa com extras de emendas/eventos de tramitação) + `DomainCoverageGrid` (6 dimensões: Identidade, Financeiro, Pessoal, Atividade, Tramitação, Emendas — cada uma com `CoverageNote`: Disponível/Parcial/Desatualizado/Fonte externa indisponível/Não publicada/Não se aplica).
- **Atuação parlamentar**: resumo de 4 cards (Proposições, Autoria, Relatorias, Eventos de tramitação) + lista de proposições recentes + cobertura de presença/votos individuais + bloco de emendas orçamentárias estaduais + grade "Cobertura do contrato" + link pro JSON do contrato.
- **Gastos e gabinete**: despesas parlamentares (categorias) + equipe (vínculos administrativos), cada bloco com `CoverageNote` quando a Casa não publica.
- **Carreira política**: só "Mandato atual" (Casa, partido publicado, situação) — sem histórico de mandatos, porque `state-product.ts` confirma `mandate.kind==='current_roster'` (a fonte não publica isso) — mesmo `DomainCoverageGrid` repetido.

### /legislativo/senadores, /legislativo/deputados
Delegam a `ParliamentaryHousePage`. `InstitutionHero` com busca; `FilterBar` (Estado, Partido, Situação="Em exercício", Ordenar por Nome/Maior-Menor cota). **1 Visão geral**: `KpiGrid` com 6 KPIs (total de parlamentares; proposições/matérias em tramitação; % recebidas deliberadas; tempo médio de tramitação; participação média em votações; quanto custa por mês) + hemiciclo partidário. **2 Composição dos gastos**: `CostCompositionToggle` (anual/mensal, 3 rubricas: Subsídios, Cota parlamentar, Gabinetes) + resumo de equipe. **Tópicos da Casa** (`HouseTopics`). **4 Da apresentação ao desfecho**: funil horizontal de 6 estágios (Apresentação → Relatoria → Pauta de comissão → Votação nominal → Aprovada → Norma resultante), cada um com contagem e nota de cobertura. **5 Explore [parlamentares]**: `DataTable` paginada (Parlamentar, Custo total, Votação nominal %, Gabinete, Proposições de autoria, Perfil). **6 Compare**: `ComparisonBar`. 4 `ExplainerCard` (Gastos/Votações/Propostas/Gabinete).

### /legislativo/parlamentares
`NationalLegislatorExplorer` — explorador único que cruza as 29 Casas legislativas (Câmara, Senado, 26 Assembleias + CLDF). KPIs: Parlamentares no recorte, Casas encontradas, Partidos canônicos. `FilterBar` (Nível: Federal/Estadual/Distrital; Casa; UF representada; Partido). `DataTable` com Parlamentar (foto+Casa+nível), Circunscrição, Partido (canônico ou "publicado sem normalização"), Perfil.

### /legislativo/estaduais
`StateLegislatureLanding`. Hero "O Legislativo estadual do Brasil" (27 Casas). KPIs: parlamentares em exercício (split estadual/distrital), Casas legislativas (27), Casas com proposições (X de 27), Casas com gastos publicados (X de 27). **1 Mapa de transparência**: coroplético por nº de 9 dimensões publicadas (cadastro, proposições, gastos, gabinete, emendas, tramitação, presença, votos, relatorias), 5 faixas fixas (não quintis). **2 Matriz** "O que cada Casa publica": tabela 27×9 com símbolos ● publica / ◐ parcial / ○ não publica / – não se aplica. **3 Composição política**: barra de cadeiras por partido, por Casa. **4 Agregado nacional**: hemiciclo somando as 27 Casas. **5 Dinheiro público**: 3 contadores (Casas com gastos/gabinete/emendas publicados, de 27). **6 Explore**: link pra listagem nacional filtrada.

### /legislativo/estaduais/[house]/deputados
`StateHousePage`. `InstitutionHero` + `StateHouseStoryView` (narrativa específica da Casa) + listagem paginada com busca/filtro por partido, ordenável por Nome/Proposições/Gasto publicado quando a Casa tem essas dimensões (colunas condicionais).

### /legislativo/estaduais/[house]/proposicoes/[proposalId]
Linha do tempo de uma matéria estadual específica: eventos source-native (tipo + descrição + data), sem imposição de fluxo único entre Casas.

### /legislativo/fornecedores
Hub "Fornecedores do Congresso" (contratos institucionais + despesas de gabinete, nunca somados sem aviso). Toggle de lente (Tudo/Parlamentar/Institucional) e filtros (Casa, Ano). **1 Visão geral**: KPIs (total observado, fornecedores, maior fornecedor, Top 5 % do total). **2 Como os pagamentos se distribuem**: barras de categoria (mix institucional+parlamentar numa única classificação). **3 Câmara x Senado ao longo do tempo**: gráfico de barras empilhadas mensal (Câmara vs Senado) + tabela detalhada por mês. CTAs para "Mercado dos gabinetes" e "Explorar todos os fornecedores".

### /legislativo/fornecedores/explorar
Busca full-text por fornecedor/CNPJ com filtros (Tipo: institucional/parlamentar/ambos; Casa; Ano; Ordenação). Painel do recorte (fornecedores, despesas parlamentares, pagamentos institucionais, "atuam nos dois mercados"). "Pódio do recorte" (top 3). `DataTable` com barras duplas (parlamentar/institucional) por linha + export CSV.

### /legislativo/fornecedores/[id]
Perfil de um fornecedor identificado globalmente (cruza parlamentar+institucional). Hero com CNPJ (botão copiar) e nomes alternativos. `RelationSourceBar` (narrativa dos 2 universos). `RelationshipFingerprint` (chips: parlamentares, UFs, partidos, Casas). Seções: evolução mensal (`MultiLineChart`), "Quem paga essa empresa?" (ranking de parlamentares pagadores), mapa "Local ou nacional?", "O que vende aos gabinetes?" (categorias), contratos institucionais (`ContractCard`), "Escada financeira por Casa" (`FinancialLadder`: Contratado→Empenhado→Liquidado→Pago), licitações ganhas/perdidas, aditivos contratuais, linha do tempo de eventos recentes, comparação com a mediana do mercado.

### /legislativo/fornecedores-parlamentares
"O mercado por trás dos gabinetes" — mercado de fornecedores pagos por cota parlamentar. `InsightStrip` (destaques automáticos). KPIs (total líquido, fornecedores, parlamentares com despesa, Top 5 %). `ConcentrationCurve` (faixas: maior fornecedor / 2º-5º / 6º-20º / demais) + "mais dependentes de um único parlamentar". `SupplierMarketScatter`. `AreaTrend` mensal. `ReachMatrix` (alcance por UFs/partidos) + "Recorrência" (compartilhados por 5+ parlamentares, novos, ativos em 3+ anos, ativos em 1 ano). `RankedBars` de maiores fornecedores e categorias. Tabela "Velocidade observada" (1º pagamento, marcos de R$100 mil/R$500 mil, variação de clientes).

### /legislativo/fornecedores-parlamentares/rede
Rede de um fornecedor específico (`?fornecedor=`): tabela de parlamentares pagadores (Casa, UF, Partido, Lançamentos, Valor líquido).

### /legislativo/fornecedores-parlamentares/parlamentar/[source]/[id]
Inverso: fornecedores pagos por um parlamentar específico (Fornecedor, Lançamentos, Valor líquido).

### /legislativo/fornecedores/radar
"Radar de fornecedores" — cruzamento de quantos parlamentares pagaram ao mesmo fornecedor. KPIs (fornecedores com documento, maior alcance, período). Tabela (Fornecedor, Parlamentares, Casas, Lançamentos, Total identificado).

### /legislativo/fornecedores/radar/[documento]
Detalhe de um CNPJ no radar: KPIs (total líquido, parlamentares pagadores, ticket médio, concentração top1/top5, Casas). Gráficos: pagamentos por categoria, mapa `BrazilValueMap` por estado, pagamentos por partido, pagamentos por Casa, evolução mensal. Tabela "Quem pagou este fornecedor" (ranking + link pro perfil parlamentar).

### /legislativo/patrimonio
Ranking de variação patrimonial declarada (TSE) entre dois pleitos comparáveis. Toggle nominal/corrigido pelo IPCA. KPIs (parlamentares comparáveis, maior variação). Tabela com `DumbbellCell` (visual "de-para" do valor declarado) + variação %/R$.

### /legislativo/partidos
"Partidos no Congresso em números": 5 `Stat` (partidos representados, maior bancada, mais proposições de autoria, maior participação média, maior custo médio mensal por Casa). **2** `PartySeats` (composição de cadeiras). **3** Atuação legislativa (tema mais frequente + ranking de partidos por proposições). **4** Quanto custam as bancadas (barra de composição Subsídios/Cota/Gabinetes, por Casa) + "bancadas com maior custo médio". **5** Grade de cards de partido (busca, ordenação, filtro de Casa, paginação).

### /legislativo/partidos/[party]
Perfil de partido. **1** Tamanho da bancada (deputados, senadores, % do Congresso, UFs representadas, liderança não publicada). **2** Explorador de votações do partido (filtros: Casa, tema, tipo, ano, busca; tabela com Sim/Não/Abstenção/Outros por votação; detalhe expansível de uma votação com voto individual de cada membro). **3** Atuação (proposições de autoria, relatorias, tema mais frequente, barras de principais temas). **4** Quanto custa a bancada (por Casa: total identificado, composição Subsídio/Cota/Gabinete, custo médio por pessoa-mês, vínculos de gabinete). **5** Tabela de parlamentares do partido (Nome, UF, Cargo, Custo identificado, Votação nominal, Proposições, Gabinete, Perfil) com filtros e paginação.

### /legislativo/proposicoes
Painel operacional das proposições (toggle Congresso/Câmara/Senado, sem reload). Seções: Hero (fatos-chave), Composição (por função/tipo), Estágio/tramitação, "DNA" (por partido/por parlamentar), Ritmo (calendário de atividade), Recentes, "Caso" (estudo de caso de uma MPV), CTA de exploração.

### /legislativo/proposicoes/explorar
Busca de proposições. Form (texto livre, Casa, Função/grupo, Autor, Tema, filtros avançados: Tipo, Ano do número). Descoberta (3 atalhos quando sem filtro). `ResultsComposition` (barra de distribuição por função, clicável). Lista de resultados (badge de função, tipo+Casa, link, data, ementa, autoria, tema, situação; proposições-acessório como emendas mostram link pra matéria principal). Paginação.

### /legislativo/proposicoes/[source]/[id]
Detalhe de uma proposição: título (tamanho de fonte adaptativo ao tamanho da ementa), código, badges de situação observada (estágio mais avançado registrado, tramitação encerrada, dias sem movimentação), link pra fonte oficial, `ProposalStory` (corpo narrativo completo, inclui emendas paginadas).

### /legislativo/rankings
Rankings parlamentares com 3 modos (Parlamentares/Partidos/Estados via `TogglePills`). **Modo Parlamentares**: filtros (Casa, Cargo, UF, Partido, busca); "Pódio" (top 3 da métrica ordenada); "Extremos por dimensão" (5 `HighlightCard`: menor presença, maior autoria, mais relatorias, maior gabinete, maior patrimônio); `ScatterChart` (Participação nominal × Proposições apresentadas, "em relação aos pares", não é índice de ideologia); `StickyTable` com 3 colunas fixas (#, Nome com `PersonHoverCard`, Partido) e colunas roláveis: Casa, UF, Situação, Participação nominal (com `CellBar` colorido por tom estatístico), Proposições, Sparkline de tendência de proposições, Relatorias, Custo identificado, Custo médio, Gabinete, Patrimônio declarado, Mandatos, Perfil; export CSV; paginação numerada. **Modos Partidos/Estados**: medianas por bancada/UF dentro de uma Casa (`RankingsGroups`), com link de cada grupo pra lista de parlamentares já filtrada.

### /legislativo/rankings/dimensoes
Rankings mais simples por dimensão única: 5 cards clicáveis (Maiores/Menores gastos de cota, Mais faltas, Mais propostas, Mais relatorias) + filtros (Casa, UF, Partido, Ano) + tabela de posição/parlamentar/valor.

### /comissoes
Hub de comissões (Câmara+Senado+Congresso/mistas). Contadores por Casa com CTA "Explorar". "Próximas reuniões"/"Atividade recente" (3 `MeetingCard` compactos). Busca+filtro por Casa, agrupado por Casa quando sem filtro (`CommissionCard`: nome, sigla, próxima reunião ou membros). 3 `ExplainerCard` (Relatoria/Pauta/Reunião).

### /comissoes/[id]
Perfil de uma comissão. "Atividade em [ano]" (Reuniões, Itens de pauta, Matérias distintas). Próxima reunião destacada. Últimas reuniões (com itens de pauta por reunião via `AgendaItems`). `CommissionComposition`, `CommissionRapporteurships`. Lista de matérias pautadas (badge do código, aparições, última aparição, último resultado registrado em pauta).

### /comissoes/agenda
Agenda cronológica de reuniões de comissões. Presets de período (Hoje/Amanhã/Esta semana/Próximos 30 dias) + filtro de data/Casa. Agrupado por dia (cabeçalho sticky), cada reunião com horário, badge de Casa, título, itens de pauta, e um `<details>` de "Pauta atualizada" quando há alterações rastreadas (item retirado/restaurado/reordenado, horário/local alterado).

### /quem-me-representa
Mapa de representação por estado. Sem UF selecionada: mapa coroplético escolhível por métrica (Cota/Presença/Participação/Gabinete/Proposições) e Casa. Com UF: KPIs (representantes, cota/presença/participação/vínculos de gabinete medianos da Casa), cards de gabinete por Casa, tabela de Senadores e de Deputados federais da UF (Representante, Cota, Presença, Votações, Gabinete), "Explore por assunto" (temas oficiais ligados a proposições/votos da UF), comparação opcional entre dois estados.

### Rotas legadas
- **/parlamentares/[source]/[id]** — redirect permanente pra `/legislativo/senadores|deputados/[id]`.
- **/parlamentares/[source]/[id]/gastos** — ainda ativa (não redireciona): detalhamento de cota de um ano específico — KPIs (total líquido, maior fornecedor, posição na Casa, diferença pra mediana), "Principais destaques" (frases geradas por regra), barra de categoria, benchmarks (partido/estado/Casa), linha mensal comparando o parlamentar com médias do partido/estado, tabela de fornecedores (com link pro radar quando CNPJ válido).
- **/proposicoes/explorar** — redirect simples pra `/legislativo/proposicoes/explorar`.

---

## Páginas — Executivo

### `/executivo` (`apps/web/app/executivo/page.tsx`)
Hub nacional: mapa interativo do Brasil + 6 áreas de política pública + "corrida" histórica entre estados. `force-dynamic`, cache interno de 5 min (`memo('executivo:hub', ..., 5*60_000)`).

**Hero ("Atlas do Brasil")**
- Título "O Brasil que as políticas públicas revelam." + formulário de busca de município/estado (`/executivo/buscar?q=`).
- Seletor de indicador do mapa (`<select name="indicador">`): População residente ou IDHM (2010) — recarrega a página via query string (`?indicador=&uf=`).
- Mapa SVG do Brasil (`paintStateMap`) colorido em 5 faixas (`sequentialRamp`) pelo indicador escolhido; clicar numa UF seleciona e mostra cartão lateral com valor, link "Ver perfil" (`/estados/{uf}`) e "Abrir Atlas Vivo" (`/estados/{uf}#atlas`).
- `<details>` "Ver todos os estados em tabela": colunas UF | Estado | Valor | Perfil, 27 linhas.
- Pills de atalho para as 6 áreas (Saúde/Educação/Segurança/Bem-estar/Infraestrutura) e link para `/executivo/federal`.

**Seção "O Brasil em 5 números"** — 5 KPIs: População (IBGE), PIB total (IBGE/SIDRA, formato compacto), Dívida pública (% do PIB, BCB/SGS série 13762), IDH (PNUD/ONU, Global — paralelo, nunca somado ao IDHM), Municípios (5.571, fixo).

**Seção "A federação em números"** — 3 cartões (União/Estados/Municípios), cada um com foto de prédio (Planalto/Bandeirantes/Paço Municipal-SP + crédito da foto), e por cartão: {Presidente/Governadores/Prefeitos} em exercício (contagem), População sob este nível (igual nos 3), Orçamento total anual (compacto, Siconfi DCA I-E), Habitantes por chefe, e um box "Orçamento per capita". `<details>` com ressalvas por nível (ex.: municípios — quantos têm orçamento publicado vs. total, quantos têm prefeito resolvido).

**Seção "De onde vem e para onde vai o dinheiro"** — 4 KPIs: Receita (União), Despesa total (União), Déficit/superávit do ano, Dívida acumulada; 2 gráficos de barras (`RankedBars`) "De onde vem?" (receita por origem, DCA I-C) e "Pra onde vai?" (despesa por função, DCA I-E), limit 7 cada, com % do total em cada barra.

**Seção "Quem cuida de quê no Brasil?"** (`FederativeExplorer`) — explorador interativo com 5 áreas (Saúde, Educação, Segurança, Assistência social, Infraestrutura); cada área mostra texto institucional fixo (não é dado de banco) descrevendo o papel da União, dos Estados, dos Municípios e o que é compartilhado, com link de saída.

**Seção "As áreas da gestão pública"** — 6 blocos expansíveis (`<details open>`), um por área, cada um com cor própria e o mesmo padrão: pergunta-título, 1-2 KPIs grandes, `ScrollyChart` com 3 passos/3 `CompactTrend` (gráfico de linha compacto):
- **Saúde** (verde): leitos/mil hab., hospitais no cadastro (CNES). Gráficos: Leitos existentes/ano, Internações custeadas pelo SUS/ano, ICSAP (%) /ano.
- **Educação** (azul): Ideb anos iniciais. Gráficos: Ideb/edição, Taxa de abandono (%)/ano, Taxa de distorção idade-série (%)/ano.
- **Segurança** (vermelho/rose): registros de tráfico/ano. Gráficos: Registros de tráfico, Mandados de prisão cumpridos, Armas de fogo apreendidas (todos Sinesp VDE, 27 UFs).
- **Desenvolvimento Social** (violeta): renda domiciliar per capita. Gráficos: Saldo Caged/mês, Vínculos RAIS/ano, Admissões Caged/mês.
- **Infraestrutura** (âmbar): % domicílios com rede de esgoto (SNIS). Gráficos: Obras cadastradas/ano, Valor empenhado em obras/ano, Obras concluídas/ano (Obrasgov).
- **Finanças** (ciano): resultado primário aproximado do ano. Gráficos: Receita primária/ano, Despesa primária/ano, Resultado primário aproximado/ano (Siconfi/DCA).
Cada bloco termina com link "Explorar {Área} →" para `/estados` ou `/executivo/federal/financas`.

**Seção "A corrida dos estados"** (`StateRace`) — visualização animada de ranking ano a ano das 27 UFs em 4 índices: Ideb (3 etapas: anos iniciais/finais/ensino médio), PIB per capita, Leitos por 10 mil hab., Mortes por agressão (SIM/DataSUS, por 100 mil hab.) — seletor de índice/etapa, anos sem dado por UF ficam ausentes (não zerados).

**Seção final "Fontes, cobertura e transparência"** — nota de disponibilidade com lista de 7 ressalvas metodológicas (população não é do mesmo ano em todas UFs, IDHM≠IDH Global, dívida é DBGG não DLSP, renda é média não mediana, etc.) + link `/metodologia`.

---

### `/executivo/federal` (`apps/web/app/executivo/federal/page.tsx`)
Perfil do Governo Federal, mesma linguagem visual de `/estados/{uf}` (`TerritoryFrame`+`TerritoryHero`).

**Hero**: `PresidentCard` (foto/nome do presidente — fonte TSE, foto de candidatura, não de posse), título "Governo Federal", população total, ações "Explorar o mapa por estado" e "Quem representa o Brasil no Congresso" (→ `/legislativo`).

**KPIs (4 cartões)**: PIB per capita (IBGE/SIDRA), IDHM nacional (2010, PNUD/IPEA/FJP), População (soma das 27 UFs), Municípios e UFs (5.571/27, fixo).

**Seção "Dois comparadores internacionais"**:
- **IDH Global: Brasil, América do Sul e Mundo** — gráfico de linha SVG próprio (não o `MultiLineChart` genérico, por causa de densidade de rótulos de 34 anos), 3 séries (Brasil/América do Sul/Mundo), 1990–2023, fonte UNDP via Our World in Data; `<details>` com tabela ano-a-ano das 3 séries.
- **PISA: Brasil comparado à OCDE e ao mundo** — `GroupedBarChart`, 3 disciplinas (Matemática/Leitura/Ciências) × 3 séries (Brasil/Média OCDE/Média PISA), última edição disponível por disciplina, fonte OCDE via OWID.

**Seção "Fontes e metodologia"** — texto explicando que Presidência vem do TSE, PIB/IDHM da mesma base do resto do site, IDH Global/PISA são paralelos (nunca combinados aos nacionais); link `/metodologia`.

Navegação de abas do `TerritoryFrame` (mesmas 6 do padrão `/estados/{uf}`: Visão geral/Saúde/Educação/Segurança/Bem-estar/Infraestrutura/Finanças).

---

### `/executivo/federal/saude` (componente `HealthFederalPage`, reusado por `/estados/{uf}/saude` e `/municipios/{ibge}/saude`)
2 capítulos numerados (`ChapterShell`):
1. **Panorama** — `StatGrid` com estatísticas (estabelecimentos no cadastro, leitos existentes, competência CNES mês/ano), `BarList` "Estabelecimentos por tipo" e "Leitos por tipo (existentes; nota: quantos são SUS)".
2. **Distribuição entre os estados** — texto "De X a Y leitos por mil habitantes entre os estados", mediana, `BarList` "Leitos por mil habitantes, por estado" (27 linhas, nome+UF).
Seção "Fontes desta página" explica que é mais enxuta que as outras 4 (só panorama e distribuição têm leitura nacional pronta; evolução temporal/internações/vacinação só existem por UF/município).

---

### `/executivo/federal/educacao` (componente `EducationFederalPage`)
6 capítulos numerados, cada um pode cair em estado "Pendente" (`<Pending>`, borda tracejada, "nenhum valor é estimado nem preenchido com zero") se a fonte não tiver dado:
1. **Quantos estudam** — `StatGrid` + `BarList` "Matrículas por etapa" + "Matrículas por rede" (Censo Escolar/INEP).
2. **O que os alunos aprendem** — 2 `TrendChart` (Matemática/Saeb e Ideb).
3. **Quem fica pelo caminho** — `TrendChart` + tabela com colunas dinâmicas (`trajectory.breakdown.columns`) — taxas de aprovação/reprovação/abandono e distorção idade-série, por ano.
4. **Contexto das famílias** — `StatGrid` + `TrendChart` (INSE — nível socioeconômico, Saeb).
5. **Como são as escolas** — `BarList` "Escolas com cada item de infraestrutura" (Censo Escolar).
6. **Quem ensina** — `StatGrid` (docentes distintos, Sinopse Estatística/INEP).
Rodapé lista fontes (label+período) e nota que Enem/Ensino Superior/pós-graduação/contratos de educação só existem por UF/município.

---

### `/executivo/federal/seguranca` (componente `SecurityFederalPage`)
4 capítulos numerados, mesmo padrão `Pending`/disponibilidade:
1. **Criminalidade organizada** — N `TrendChart` (Sinesp VDE) + tabela-resumo expansível (`SummaryTableView`, colunas dinâmicas).
2. **Efetivos e estrutura** — `BarList` "Efetivo por corporação (FBSP)" + `TrendChart` Polícia Federal + `TrendChart` PRF (registros SIAPE).
3. **Sistema prisional** — `StatGrid` + N `TrendChart` + tabela-resumo (SISDEPEN/SENAPPEN).
4. **Finanças** — `TrendChart` único (gasto do MJSP, Siconfi/Portal da Transparência — só o órgão federal, não soma dos 27 orçamentos estaduais).
Rodapé: criminalidade estadual municipalizada e trânsito não têm agregado nacional (tipos penais variam por estado).

---

### `/executivo/federal/bem-estar` (componente `WellbeingFederalPage`)
5 capítulos numerados:
1. **Condições de vida** — `BarList` "Renda domiciliar per capita" + "Condições domiciliares adequadas" + `StatGrid` com Gini (Censo Demográfico 2022).
2. **Trabalho e oportunidades** — `StatGrid` + `TrendChart` RAIS (estoque anual) + `TrendChart` Caged (fluxo mensal).
3. **Rede socioassistencial** — `StatGrid` (CRAS/CREAS, Censo SUAS 2024) — nota explícita: "não inclui CadÚnico, Bolsa Família nem BPC: essas fontes ainda não foram publicadas".
4. **Cotidiano digital** — `BarList` "Prefeituras com cada serviço digital" (IBGE/MUNIC 2024).
5. **Ação pública** — `StatGrid` (gasto Função 08 – Assistência Social, Siconfi, só União).

---

### `/executivo/federal/financas` (componente `FinancasTerritoryPage`, parametrizado por `territory.kind` — também serve `/estados/{uf}/financas` e `/municipios/{ibge}/financas`)
**Seção "Como o Governo Federal gasta e arrecada"**: 3 KPIs (Despesa total empenhada, Despesa primária, Receita total bruta) + linha com Receita corrente/Receita de capital; 2 `RankedBars` — "Despesa por função orçamentária" (todas, não top-N) e "Despesa por categoria econômica" (6 GNDs, chip "Pessoal" no GND1).

**Seção "As contas públicas da União ao longo do tempo" (2014–2026)**:
- `MultiLineChart` "Despesa × Receita, total e primária" (4 séries).
- Box "Resultado primário — aproximado" com `CompactTrend` (área, cor varia se negativo).
- `StackedBarChart` "Despesa por categoria econômica, ano a ano" (GNDs) + `MultiLineChart` "Participação das maiores funções na despesa total".
- "De onde vem a receita": `StackedBarChart` Receita corrente×capital + `RankedBars` "Receita por origem" (chip "Empréstimo novo" no código REC-CAP-CREDITO).
- "Juros pagos × dívida pública": 2 `CompactTrend` — Juros e Encargos da Dívida (fluxo anual) vs. Dívida Bruta do Governo Geral (% do PIB, BCB/SGS 13762); narrativa textual determinística comparando crescimento de Juros vs. Pessoal.
- "Por habitante": 3 KPIs (despesa total/primária e receita total per capita).
- Frase final: ano de maior despesa primária no período.

---

### `/executivo/federal/infraestrutura` (componente `InfrastructurePage`, compartilhado com `/estados/{uf}/infraestrutura` e `/municipios/{ibge}/infraestrutura`)
Layout com sidebar de navegação por capítulo (`ChapterNav`, sticky no desktop) + 7 capítulos numerados, cada um com um indicador "hero" (`IndicatorLive`, padrão Descobrir→Explorar→Verificar) e `GroupBlock`s de indicadores:
1. **Água e saneamento** (Droplet) — ex. IAG0001/IES0001.
2. **Ruas e entorno** (Navigation) — `EntornoUnitSwitcher` (alterna unidade de medida).
3. **Habitação** (Home) — ex. internet nos domicílios.
4. **Energia** (Zap) — ex. potência instalada de geração distribuída (MMGD).
5. **Mobilidade e logística** (Bus).
6. **Segurança hídrica** (Waves) — ex. total de barragens (SNISB).
7. **Obras públicas** (HardHat) — `StatGrid` (Projetos registrados, Com um único município, Multimunicipais, Sem localização válida), `BarList` "Projetos por situação oficial", box "Linha do dinheiro" com `BarList` comparando estágios financeiros (planejado/contratado/empenhado/liquidado/pago) e link "Explorar lista completa de obras →" (`/estados/{uf}/infraestrutura/obras`).
Painel "Panorama" no topo: `StatGrid` com todos os KPIs do hero + comparação "com o estado e o Brasil" (`TerritoryCompareRow`) quando aplicável.
`IndicatorExplorer` no fim (explorador livre de todos os indicadores). Seção "Fontes desta página" com `<details>` "Cobertura nacional por família de fonte" — tabela Família | Indicadores | Observações (Brasil) | Período mais recente.

---

## Páginas — Território (Estados e Municípios)

Dois níveis territoriais (`/estados/[uf]` para as 27 UFs e `/municipios/[ibge]` para os municípios, chave IBGE de 7 dígitos) compartilham literalmente os mesmos componentes de página para os 6 temas — a UF e o município só diferem no escopo passado para o mesmo loader e, nos locais onde a fonte simplesmente não existe naquele nível, no que fica marcado como ausente. Loaders centrais: `apps/web/lib/exec-territory.ts` (estado/município, população, geometria, saúde, legislativo/mapa), `lib/education/load.ts`, `lib/security/load.ts`, `lib/wellbeing/load.ts`, `lib/infrastructure/load.ts`, `lib/financas-publicas.ts`, `lib/territory-executive.ts` (PIB, governador/prefeito), `lib/territory-idhm.ts`, `lib/territory-legislative.ts`, `lib/territory-discoveries.ts`.

### `/estados` — Índice de estados
Hero com `eyebrow` "Estados e municípios", título "O Brasil começa no seu município", lede e um campo de busca de município (`MunicipalFinder`, submete para `/municipios?q=`). Corpo em 2 colunas: (1) mapa coroplético do Brasil (`paintStateMap`) pintando as 27 UFs por população residente estimada do IBGE, em 5 faixas de uma rampa sequencial (cor mais escura = mais habitantes; estados sem população viram cor "vazia"), cada UF é um link para `/estados/{uf}`, `title`/`aria-label` com nome e população; (2) lista de estados agrupada por região (5 seções, uma por região do IBGE), cada linha com nome do estado e população formatada. Rodapé: nota fixa de cobertura nacional de Saúde (CNES 2013–set/2026, internações SUS 2013–jul/2026, nascimentos/óbitos infantis 2013–2025, vacinação; atenção primária e finanças "ainda não publicadas" — frase estática, não derivada de consulta).

### `/municipios` — Busca de município
Breadcrumb Estados → Municípios. Hero com busca (`MunicipalFinder`, aceita `?q=` e `?uf=` para restringir a busca a um estado). Se houver termo de busca: lista de até 40 resultados (`findMunicipalities`) ordenados por relevância/população, cada linha com nome, UF e população; nota "mostrando os N mais populosos" se houver mais resultados que os exibidos. Seção final: grade com os botões das 27 UFs (atalho para `/estados/{uf}`).

### Tema comum a estados e municípios
As 6 áreas temáticas (Saúde, Educação, Segurança, Bem-estar, Infraestrutura, Finanças) usam o mesmo componente React nos dois níveis territoriais — a única diferença real de conteúdo é o que cada fonte publica naquele nível (ex.: dívida pública só existe para a União; alguns indicadores municipais têm universo pequeno demais para banda de distribuição). As 6 áreas aparecem como grade de cards "Áreas temáticas" tanto no hub do estado quanto no do município, cada card dizendo "Dados publicados" / "Coleta pendente neste estado/município" / "Em preparação, sem dados".

### `/estados/[uf]` e `/municipios/[ibge]` — Hub do território (`page.tsx`)

**Estado** (`EstadoPage`): breadcrumb Estados → nome do estado. Hero (`TerritoryHero`, mapa modo "estado") com contexto regional, descrição textual gerada (nº de municípios, população, rede de saúde cadastrada — hospitais/UBS/leitos — ou aviso de que a saúde ainda não foi coletada ali), card do governador (`GovernorCard`: foto, nome de urna, partido, mandato, ano/turno de eleição, "reeleito" se aplicável, vice) e botão "Quem representa {estado}".
- **Faixa de KPIs territoriais** (`TerritoryKpiStrip`, 4 cartões): PIB per capita (IBGE/SIDRA, ano+valor em R$), IDHM (PNUD/IPEA/FJP, 3 casas decimais), Orçamento do ano (despesa total empenhada, Siconfi/DCA), População (IBGE) — cada cartão com anotação de ranking: no estado, "quem é o maior município" (ex. "Vitória: maior orçamento do estado"); abaixo, se houver IDHM, o card grande `IdhmSummary`.
- **Mapa dos municípios**: mapa coroplético interativo (`MunicipalMap`) com seletor de indicador — 6 métricas possíveis (`MAP_METRICS`): População, Leitos por mil hab. (CNES), Mortalidade infantil (SIM/IND-SAU-08), Homicídios — taxa (Sinesp), Renda domiciliar mediana (Censo 2022), Esgotamento sanitário (Censo 2022) — cada município é link para `/municipios/{ibge}`; link "Abrir Atlas Vivo →". Ao lado: busca de município (restrita à UF) e lista "Maiores municípios" (top 6 por população).
- **Representação legislativa** (`TerritoryLegislativeSummary`): total de parlamentares em exercício; 3 contadores (Senadores, Deputados Federais, Deputados Estaduais/Distritais); alternador por Casa com hemiciclo partidário (composição por partido) de cada Casa (Senado, Câmara, Assembleia); link "Ver quem representa →".
- **Painel de Saúde compacto** (se houver dado): `HealthPanel` em modo compact — 1 indicador protagonista + até 3 cartões de apoio + medidor de cobertura vacinal; link "Abrir toda a Saúde →".
- **Vitrines dos outros 4 temas** em grade 2×2: Educação e Segurança (1 KPI líder com sparkline/delta + lista compacta dos demais), Bem-estar (retrato em `<dl>` de 2 colunas, fatos paralelos sem gráfico), Infraestrutura (1 KPI líder + até 3 linhas de apoio) — cada vitrine com link "Ler a história completa →" para a página completa do tema.
- **Grade "Áreas temáticas"** (6 cards) e seção "Cobertura e atualização": lista por dataset de saúde (`label`: competência inicial–final e nº de recortes) ou aviso de que nenhuma base de saúde foi coletada.

**Município** (`MunicipioPage`): mesma estrutura, com diferenças reais:
- Hero usa `mapMode="municipio"` (mini-mapa de localização dentro do estado) e pode incluir uma "descoberta" (headline) vinda de `DiscoveryPanel`/`loadMunicipalityDiscoveries` — um KPI do município comparado ao resto do estado, promovido ao hero quando elegível (comparação validada).
- Se a data de instalação do município não tiver fonte comprovada, aparece a nota "A data de instalação do município não foi comprovada em fonte; por isso não é exibida" (nunca é inventada).
- Ranking nos KPIs territoriais usa a própria posição do município no ranking da UF (ex. "21º de 78 em PIB per capita do estado"), não "quem é o maior" (isso só faz sentido no nível do estado).
- Não tem seção de mapa dos municípios (não se aplica a um município) — em vez disso, logo após os KPIs/representação, aparece o `DiscoveryPanel` completo: 1 manchete (quando elegível) + até 3 "outros números já confirmados", cada um linkando para a página temática correspondente; sem manchete elegível, mostra texto neutro explicando que os dados ainda não sustentam comparação validada.
- Painel de Saúde mostra "Dados de saúde até {competência}" em vez da nota de cobertura estadual completa.

### `/estados/[uf]/atlas` — Atlas Vivo (só estado, sem equivalente municipal)
Visualização geográfica dedicada e ampliada do mesmo mapa coroplético do hub (mesmos 6 indicadores de `MAP_METRICS`, mesma consulta — nenhum dado novo). Recursos exclusivos desta rota: zoom/pan por ponteiro, roda do mouse, teclado e botões (zoom/pan compartilháveis via querystring `?zoom=&x=&y=`); clique num município abre painel de pré-visualização inline (sem navegar) com comparador de pares (ranking do município face aos outros da UF, via `IndicatorLive`/`buildPeerRuler`); alternador Mapa/Tabela — a visão "Tabela" (`MapTable`) lista todos os municípios com seus valores como alternativa acessível ao mapa; busca de município integrada à lateral do mapa. Nota de instabilidade estatística para mortalidade infantil (municípios com <100 nascidos no ano não são coloridos).

### `/estados/[uf]/representacao` — Quem representa o estado (só estado)
Página-portal, sem consulta própria pesada: 3 cards de atalho — "Deputados federais" (→ `/quem-me-representa?uf=X&casa=camara`), "Senadores" (→ `/quem-me-representa?uf=X&casa=senado`), "Assembleia Legislativa" (→ `/legislativo/estaduais/{uf}/deputados`) — cada um abre a leitura completa já existente dessas rotas, sem duplicar dado.

### `/estados/[uf]/[tema]` e `/municipios/[ibge]/[tema]` — Placeholder de tema não publicado
Rota residual: só responde (não dá 404) para um `tema` que esteja na lista `THEMES` e marcado `ready:false`. Hoje as 6 áreas (`saude`, `educacao`, `seguranca`, `bem-estar`, `infraestrutura`, `financas`) estão todas `ready:true` — ou seja, esta rota está inalcançável na prática atualmente (sempre cai em 404); existe para quando uma 7ª área futura entrar "em preparação". Quando alcançável, mostra `ThemePlaceholder`: lede "Esta área ainda não tem dados publicados... sem preencher o vazio com números", fontes previstas e texto do que falta coletar.

---

### Tema: Saúde (`estados/[uf]/saude` e `municipios/[ibge]/saude`)
Componente compartilhado `HealthSection`, com navegação por capítulo (sidebar no desktop): Painel de Saúde · Evolução · Moradores · Quem atende · Fontes (cada item só aparece se houver dado).
- **Painel de Saúde** (`HealthPanel`, modo completo): 1 indicador protagonista em destaque (capacidade instalada, cartão grande com valor, variação vs. ano anterior e "régua de posição" — faixa p10–p90 do grupo de referência com marcador do território); 3 análises em coluna: donut "Tipos de estabelecimento" (distribuição CNES por tipo, com % e legenda), tabela "Leitos por tipo" (colunas: Tipo de leito / Existentes / SUS, com linha de Total), tabela "Cobertura vacinal" (colunas: Status / Vacina / Cobertura / Ano, ícone check/alerta por meta do PNI); depois, grade de cartões de apoio (demais indicadores do painel, mesma régua de posição em miniatura).
- **Evolução** (`EvolutionPanel`): abas por indicador (até 4), cada aba com gráfico de linha (território em verde, mediana do grupo em azul-marinho, mediana do Brasil tracejada em cinza, faixa do 1º–3º quartil sombreada, tooltip ao passar o mouse, lacunas de anos sem estimativa marcadas), "chips" de contexto e tabela de dados recolhível (`<details>`) com colunas Ano/Território/Mediana grupo/Mediana referência.
- **Moradores** (`ResidentsPanel`, "como os moradores usam o hospital"): 4 cartões (Internações últimos 12 meses + taxa por 1.000 hab., % tratadas no próprio município, permanência média + % por condições evitáveis/ICSAP, valor médio aprovado por internação); barra "onde os moradores são internados" (% dentro vs. fora do município, com marca da mediana do grupo); calendário de calor mês×ano das internações (índice vs. mês típico 2013–2019, com legenda de 5 faixas de cor).
- **Quem atende** (`HospitalsPanel`): ranking dos estabelecimentos que mais atenderam no período, cada linha com nome, tipo, selo "SUS", barra de participação (%), leitos (existentes/SUS), permanência média, letalidade (óbitos/internação); nota de "polo regional" vs. "parte dos moradores se trata fora" conforme a razão atendidos/residentes.
- **Fontes**: lista por dataset (competência inicial–final); nota fixa que ocupação de leitos, resolutividade, satisfação e mortalidade materna não são publicados (sem metodologia aprovada).
- Diferença estado×município: nenhuma estrutural — o painel/evolução/moradores/hospitais são idênticos; só o escopo (UF inteira vs. 1 município) muda os números.

### Tema: Educação (`estados/[uf]/educacao` e `municipios/[ibge]/educacao`)
Componente compartilhado `EducationPage`, 11 capítulos numerados + Fontes, navegação por capítulo em sidebar:
1. **Panorama** — grade de KPIs do hero (matrículas, Ideb, abandono, entre outros conforme disponibilidade).
2. **Quantos estudam** (`rede`) — indicador vivo de matrículas (Descobrir→Explorar→Verificar) com gráfico de evolução; grade de estatísticas; barras "Alunos por etapa" e "Alunos por rede" (municipal/estadual/federal/privada).
3. **O que aprendem** (`aprendizagem`) — indicador vivo do Ideb; explorador de gráfico do Saeb (nota nacional) e do Ideb; tabela secundária.
4. **Quem fica pelo caminho** (`trajetoria`) — indicador vivo de abandono; explorador de evasão/repetência; tabela de composição; grade "para onde vão os alunos de um ano para o outro" (taxas de transição INEP, só até 2021).
5. **Contexto** (`contexto`) — gráfico de tendência do INSE; barras "Alunos por nível socioeconômico" (8 níveis); estatísticas de contexto.
6. **As escolas** (`estrutura`) — barras "% de escolas que têm…" (infraestrutura: energia, água, internet etc., universo declarado); explorador de evolução comparada à referência.
7. **Professores** (`professores`) — gráfico de evolução do nº de docentes; barras "Formação dos professores do fundamental" (grupos de adequação à disciplina); tabela; estatísticas.
8. **Dinheiro e obras** (`recursos`) — gráfico de contratos; estatísticas de contratos; barras "No que os contratos se concentram" (categoria); tabelas de fornecedores e programas; tabela financeira; tabela/aviso de obras.
9. **Enem** (`enem`) — régua de posição (benchmark); estatísticas; barras "Nota média por área" (linguagens, matemática etc., escalas não comparáveis entre si); abas por disciplina (`EnemSubjectToggle`).
10. **Ensino superior** (`ensino-superior`) — régua de benchmark; estatísticas de matrículas e vagas; barras "Instituições por categoria administrativa" e "Ofertas por modalidade"; tabela de cursos; 2 explorers interativos (IES e Curso) com busca/filtro próprios; nota de programas de acesso (FIES/Prouni).
11. **Qualidade do ensino superior** (`qualidade-superior`) — estatísticas; destaques por curso (`QualityHighlights`); barras "Faixas do IGC" (nível estadual, pois o universo municipal é pequeno); explorer de qualidade.
12. **Pós-graduação** (`pos-graduacao`) — régua de benchmark; estatísticas; barras "Programas por área de avaliação" e "Conceito final do ciclo 2021–2024"; tabela de programas; explorer de programas.
13. **Fontes**: lista de fontes+período; nota fixa que resultados por escola do Saeb não são publicados e contratos não identificam a escola atendida.
Capítulos sem dado no território exibem um bloco "Capítulo N — {motivo}" em vez de desaparecer silenciosamente. Estrutura idêntica entre estado e município — o que muda é só a presença/ausência de cada capítulo conforme o que a fonte publica naquele nível (ex. ensino superior tende a ter menos instituições num município pequeno).

### Tema: Segurança (`estados/[uf]/seguranca` e `municipios/[ibge]/seguranca`)
Componente compartilhado `SecurityPage`: hero próprio (`SecurityHero`, com KPIs do panorama) + 7 capítulos em sidebar:
1. **Criminalidade** — `CrimeExplorer` (explorador completo de séries de criminalidade: ocorrências/vítimas por tipo, taxas por 100 mil hab., comparação com SIM para óbitos por causas externas); ressalvas fixas (registro ≠ crime comprovado; fontes estaduais não comparáveis entre si; ausência ≠ zero).
2. **Estrutura e capacidade institucional** — `StructureChapterBody` (dados declarados por FBSP/ESTADIC/MUNIC: efetivo policial, viaturas, delegacias etc.).
3. **Segurança viária** (`transito`) — indicador vivo de óbitos/acidentes de trânsito; `TrafficChapterBody` (fontes: SIM, Senatran, Renaest, PRF).
4. **Sistema prisional** — `PrisonChapterBody` (SISDEPEN/SENAPPEN: população carcerária, vagas, déficit).
5. **Finanças da Segurança** — indicador vivo de gasto; `FinanceChapterBody` (Siconfi/DCA, RREO, PNCP, Transferegov: despesa com segurança pública).
6. **Apreensões e atuação policial** — `PoliceChapterBody` (Sinesp VDE + secretarias estaduais RJ/RS/SP: armas, drogas apreendidas).
7. **Explore os dados** — painel de exportação (`ExplorerPanel`): todos os indicadores de Segurança com dado para o território, séries completas, numerador/denominador, fonte, marcas de preliminar/suprimido, exportável em CSV com metadados.
Capítulos sem Kpi de panorama (Estrutura, Prisional, Apreensões) não recebem o selo "indicador vivo" — decisão deliberada (não são comparáveis como "mais/menos é melhor/pior"). Estrutura idêntica estado×município.

### Tema: Bem-estar (`estados/[uf]/bem-estar` e `municipios/[ibge]/bem-estar`)
Componente compartilhado `WellbeingPage`, 6 capítulos + Fontes:
1. **Retrato** — fatos-chave do território como "indicador vivo" cada um (não uma grade de caixas idênticas).
2. **Condições de vida** — barras de renda domiciliar per capita (média × mediana, Censo 2022); comparador território/par; barras "Condições dos domicílios" (% com saneamento/água/etc. adequados); índice de Gini.
3. **Trabalho** — gráfico de admissões/desligamentos/saldo mensal (Caged, fluxo); gráfico de estoque anual (RAIS); estatísticas; remuneração média.
4. **Rede socioassistencial** — barras "CRAS por faixa de capacidade de referenciamento"; estatísticas de CRAS/CREAS; índices sociais.
5. **Cotidiano digital** — barras "respostas declaradas pelas prefeituras" (adesão a serviços digitais, % Sim/Não/sem resposta, pesquisa MUNIC); lista de itens com selo Sim/Não/sem resposta.
6. **Ação pública** — tabela de ações/programas; estatísticas.
7. **Evolução** — séries de tendência (uma por indicador disponível).
8. **Fontes**. Cada capítulo fecha com "divulgações" (`IndicatorDetails`): fonte, período, universo, cobertura, revisão, link oficial — por indicador que sustenta o capítulo. Estrutura idêntica estado×município; o que difere é a granularidade de origem (RAIS/Caged por ente, CRAS por unidade).

### Tema: Infraestrutura (`estados/[uf]/infraestrutura` e `municipios/[ibge]/infraestrutura`)
Componente compartilhado `InfrastructurePage`, 7 capítulos + Fontes, cada um com 1 "indicador vivo" líder:
1. **Água e saneamento** — grupos de indicadores (abastecimento, esgoto, coleta de lixo).
2. **Ruas e entorno** — `EntornoUnitSwitcher` (alterna unidade de medida: % domicílios com pavimentação/iluminação/arborização/esgoto a céu aberto, Censo).
3. **Habitação** — indicador de acesso à internet nos domicílios; grupos de indicadores habitacionais.
4. **Energia** — indicador de potência instalada de geração distribuída (MMGD/Aneel); grupos de indicadores.
5. **Mobilidade e logística** — indicador de serviços municipais de mobilidade (PeMob/IBGE); grupos.
6. **Segurança hídrica** — indicador de nº de barragens (SNISB/ANA); grupos.
7. **Obras públicas** — indicador de nº de projetos (Obrasgov); link "Explorar lista completa de obras →"; estatísticas (projetos registrados / com 1 município / multimunicipais / sem localização válida); barras "Projetos por situação oficial"; bloco financeiro "Linha do dinheiro" com até 5 estágios de valor (previsto/contratado/pago etc.), comparados só entre si, nunca somados.
8. **Explorar indicadores** (`IndicatorExplorer`) e Fontes, com tabela recolhível de "cobertura nacional por família de fonte" (nº de indicadores e observações por família, não só deste território). Estrutura idêntica estado×município.

### `infraestrutura/obras` (estado e município) — Lista de obras públicas
Fora do capítulo "Obras" da página de Infraestrutura: lista paginada e filtrável no servidor (`WorksList`) de todos os projetos do Obrasgov no território. Formulário GET sem JS: filtros por Situação, Categoria, Órgão (busca textual), Abrangência (1 município / multimunicipal), período previsto (de/até), e 3 checkboxes (com medição física / com contratos / com pagamento informado). Tabela com colunas Obra (link para `/obras/{id}`) / Situação / Categoria / Órgão / Previsto (R$, "não ratado" se multimunicipal) / Físico (%); paginação Anterior/Próxima preservando os filtros na URL.

### Tema: Finanças (`estados/[uf]/financas` e `municipios/[ibge]/financas`)
Mesmo componente que `/executivo/federal/financas` (`FinancasTerritoryPage`), parametrizado por `territory.kind` ('uf' ou 'municipio', gerando texto como "o Governo de X"/"a Prefeitura de X"):
- Bloco "Como {ator} gasta e arrecada": 3 KPIs (Despesa total empenhada, Despesa primária = Total − Juros − Amortização, Receita total bruta), linha de receita corrente/capital; 2 rankings de barras — "Despesa por função orçamentária" (todas as funções, não top-N) e "Despesa por categoria econômica" (GND1–6, com selo "Pessoal" no GND1).
- Bloco "A série completa" (quando há histórico): gráfico multilinha Despesa×Receita (total e primária) ano a ano; bloco "Resultado primário — aproximado" (metodologia explícita, não é o número oficial) com tendência; barras empilhadas "Despesa por categoria econômica, ano a ano"; multilinha "participação das maiores funções na despesa total"; barras empilhadas "Receita corrente × capital, ano a ano"; ranking "Receita por origem" (com selo "Empréstimo novo" em Operações de Crédito); bloco "Juros pagos" — no estado/município, só o fluxo de juros (sem a série de dívida/PIB, que só existe no nível da União); 3 KPIs "por habitante" (despesa total, despesa primária, receita total ÷ população); frase final apontando o ano de maior despesa primária no período.
- Nota metodológica fixa: função e categoria econômica são classificações diferentes do mesmo gasto (nunca somadas); valores empenhados, não pagos; nominais, sem deflacionar.
- Diferença estado×município: idêntica em estrutura; a única ausência estrutural é a série de Dívida Bruta do Governo Geral (BCB/SGS), que o componente só recebe no nível da União — nos estados/municípios o bloco "Juros x Dívida" cai para somente "Juros pagos".

---

## Páginas — Judiciário

### /judiciario
Painel nacional da Justiça brasileira (não uma lista de tribunais): demanda, acervo, tempo, estrutura, despesas e temas, agregados a partir do CNJ Justiça em Números (edição 2026, ano-base 2025).

- **Hero**: gradiente verde escuro; eyebrow "Justiça brasileira · Panorama nacional"; título "A Justiça brasileira, além dos processos."; subtítulo com contagem real de indicadores disponíveis, "93 instituições", intervalo de anos da série; botões "Explorar os dados" (`#fila`) e "Encontrar tribunal" (`/judiciario/tribunais`); atalhos de navegação (`#despesas`, `#congestionamento`, `/judiciario/temas`, `/judiciario/comparar`).
- **Painel do hero** (lado direito): mapa coroplético do Brasil (SVG, `paintStateMap`, 5 faixas de cor por quintil) de despesa anual por magistrado, por UF, restrito à Justiça Estadual (27 TJs); ao lado, dois destaques "Maior" e "Menor" (sigla + valor em R$); legenda de faixas "menor→maior"; `<details>` com tabela completa (UF, Tribunal, Despesa/magistrado) dos 27 tribunais ordenados.
- **Seção "Como a Justiça está organizada"**: 3 cards (Cortes Superiores, Justiça Comum, Justiça Especial), cada um com foto do prédio (Wikimedia Commons, crédito visível), contagem de tribunais do grupo, e 4 métricas: Magistrados (total), Custo total anual, Custo/magistrado (despesa÷magistrados do grupo), Taxa de congestionamento (soma pendentes÷soma pendentes+baixados do grupo — nunca média das taxas individuais); nota explicando que Cortes Superiores exclui o STF (fora do Justiça em Números).
- **Seção "Como a Justiça gasta o dinheiro"** (`#despesas`): 5 KPIs clicáveis (Receita total, Despesa total, Despesa c/ magistrados, Despesa c/ servidores, Despesa c/ benefícios) com variação YoY, cada um linkando para `/judiciario/comparar?indicador=...`; gráfico `ConcentrationCurve` de despesa por Inciso orçamentário (soma bottom-up do Anexo I bruto publicado por cada tribunal, metodologia detalhada em nota); `MultiLineChart` Despesa total × Receita total (mesmo eixo, nominal); `MultiLineChart` "Crescimento da folha desde 2015" (3 categorias — Magistrados/Servidores/Benefícios — indexadas a 100 em 2015, nunca em R$ nominal).
- **Seção "A Justiça em movimento"** (`#fila`): `MultiLineChart` nacional de Casos novos / Processos baixados / Processos pendentes, série anual completa; painel lateral "Como a Justiça se organiza?" com barra de proporção por ramo (Estadual/Federal/Trabalho/Eleitoral/Militar/Superior), cada barra linkando para `/judiciario/tribunais?ramo=...`.
- **Seção "Congestionamento e tempo"** (`#congestionamento`): widget `FilaSimulator` (simulador interativo); gráfico de distribuição em beeswarm (SVG próprio, função `layoutBeeswarm` — ordena por valor, posiciona sem colisão, anéis acima/abaixo) da taxa de congestionamento entre os 27 TJs, cada ponto é a bandeira do estado (hover mostra sigla+nome+valor), com linha de mediana destacada e legendas Min/Mediana/Max; `<details>` com tabela completa tribunal×taxa; link para o comparador.
- **Seção "Temas que mobilizam o sistema"**: card de tema em destaque (Violência Doméstica, critério documentado) com 2 barras (Casos novos vs. Baixados); lista dos demais temas reais com contagem de indicadores.
- **Rodapé de atalhos**: 4 cards — "93 instituições" (`/judiciario/tribunais`), "Comparador" (`/judiciario/comparar`), "2.369 precedentes do STJ" (`/judiciario/stj/precedentes`), "1.498 temas de Repercussão Geral do STF" (`/judiciario/stf/temas`).

### /judiciario/comparar
Comparador clássico: um indicador oficial, N tribunais (2–10), lado a lado — sem nota geral/agregada.
- Formulário: select de Indicador (todas as métricas do catálogo), select de Ano (2020–2025), `TribunalMultiSelect` (busca multi-seleção de tribunais).
- Resultado: gráfico `RankedBars` (barras ordenadas) do indicador escolhido entre os tribunais selecionados, cada barra linkando ao perfil do tribunal; nota de quantos tribunais não têm dado publicado (excluídos do gráfico, nunca virados zero); bloco `JudiciaryAvailabilityNote` com metodologia/limitações.
- Estado especial `METHOD_INCOMPATIBLE`: aviso amarelo explícito quando o indicador está marcado pela fonte como não comparável entre tribunais.
- Rodapé: nota fixa "Sem nota geral" — reforça que não existe "melhor"/"pior" tribunal calculado.

### /judiciario/temas
Hub de recortes temáticos do CNJ (execução fiscal, violência doméstica, criminal, conciliação etc.).
- Hero com contagem total de indicadores/temas.
- Navegação lateral por tema; grid "Visão geral dos temas" — card por tema com seu indicador principal (headline) e valor, mais aside explicando por que os temas não compartilham um total nacional somável.
- "Temas em destaque" (3 cards curados: Execução Fiscal, Violência Doméstica, Conciliação) com ícone e valor headline.
- "Todos os temas": grid completo com descrição, contagem de indicadores e fonte oficial.
- "Temas em investigação": lista de temas com fonte/metodologia identificada mas sem dado estruturado publicado ainda (sem número — só nota).

### /judiciario/temas/[tema]
Página de um tema específico (`TAX_EXECUTION`, `GENERAL_EXECUTION`, `CRIMINAL_EXECUTION`, `DOMESTIC_VIOLENCE`, `CRIMINAL`, `CONCILIATION`).
- Hero com título/descrição do tema.
- Card headline: indicador principal do tema, valor nacional (ou por tribunal se `?tribunal=` estiver na URL), observações/valores disponíveis.
- "Evolução histórica": `MultiLineChart` (série nacional somada por ano, ou série do tribunal filtrado).
- "Outros indicadores" do mesmo tema: grid de mini-cards valor+nome, com aviso "não agregável nacionalmente" quando aplicável.
- "Por tribunal": `RankedBars` dos 15 maiores tribunais nesse indicador, linkando ao perfil de cada um.
- "Indicadores deste tema": lista de `MethodologyPanel` (um por indicador, com fórmula/universo/regra de ausência).
- "Fonte e limitações": `JudiciaryAvailabilityNote`.

### /judiciario/tribunais
Explorador analítico com 3 modos mutuamente exclusivos (nunca combinados na mesma tela): Diretório, Canvas (indicador em foco) e Mesa (comparação de até 3 tribunais).
- Hero com contagem total de instituições catalogadas; nav secundário "Explorador" vs. "Comparador clássico" (`/judiciario/comparar`).
- **Modo Diretório** (padrão, sem `?indicador`): `TribunalDirectory` — busca por nome/sigla, filtros por Ramo da Justiça (8 opções) e UF (27), acesso rápido fixo (STF/STJ/TJSP/TJES/TJRJ), tabela paginada (12/página) com colunas Tribunal, Ramo, Congestionamento, Processos novos, Magistrados, ação "Inspecionar"; bloco "Investigar um indicador" com 5 perguntas investigativas pré-definidas (congestionamento, processos baixados, tempo processual, despesas, estrutura de pessoal); `MesaBar` fixo com os tribunais já selecionados para comparação.
- **Modo Canvas** (`?indicador=...`): formulário com select de "pergunta investigativa" (agrupado em 4 abas — Movimento processual, Tempo e congestionamento, Pessoas e estrutura, Despesas e recursos — 18 indicadores no total), filtro de Ramo, Ano, UF; `TribunalExplorerCanvas` renderiza a distribuição completa do indicador entre tribunais (min/mediana/max, pontos individuais, alternância linear/log quando todos os valores são positivos, alternância pontos/tabela), permite "inspecionar" um tribunal específico (mostra valor exato + comparação com médias de pares) e adicionar/remover da "Mesa"; perguntas relacionadas sugeridas.
- **Modo Mesa** (`?modo=mesa&mesa=id1,id2,id3`): `MesaWorkspace` — comparação lado a lado de 2–3 tribunais num indicador, com abas (as mesmas 4 categorias), histórico por tribunal (`MesaHistoryLine`) e metodologia do indicador ativo.

### /judiciario/tribunais/[id]
Perfil de uma instituição — template único usado pelos 21 TJs estaduais coletados (TJAC, TJAL, TJAM, TJBA, TJCE, TJDFT, TJES, TJGO, TJMA, TJMG, TJMS, TJMT, TJPA, TJPE, TJPI, TJRJ, TJRR, TJRS, TJSC, TJSE, TJSP), pelo STF e pelo STJ, e pelas demais 93−23 instituições catalogadas (estas últimas só com as estatísticas do Justiça em Números, sem seções de Finanças/Pessoal/Jurisprudência específicas).

Navegação por abas (`ChapterNav`) com seções condicionais — só aparecem se houver dado real:
- **Cabeçalho**: foto do prédio só para STF/TJSP/TSE (as únicas 3 fotos publicadas); ícone genérico para os demais; nome oficial + sigla, ramo, UF, link para site oficial, "Ano-base: 2025 · Fonte: CNJ".
- **Visão geral** (`#visao-geral`): KPIs — Casos novos (1º+2º grau), Processos baixados, Processos pendentes, Taxa de congestionamento, Pendentes por 100 mil habitantes (quando TJ).
- **Atividade** (`#atividade`): `CaseFlow` (3 caixas com setas: Novos→Baixados→Pendentes) + série histórica (`MultiLineChart`) de Casos novos 1º grau.
- **Tempo** (`#tempo`): Índice de atendimento à demanda, Tempo médio dos baixados; CTA "Comparar com outros tribunais" → abre Mesa.
- **Estrutura** (`#estrutura`): Magistrados atuantes, Pessoal efetivo (ambos com razão por 100k habitantes e comparador "X% acima/abaixo da média de N outros tribunais do mesmo ramo" quando ≥3 pares), Unidades conhecidas (nota quando vêm de piloto territorial TJBA/TJRJ).
- **Finanças** (`#financas`, só quando há dado): breakdown visual "Despesa total = Pessoal+Benefícios+Magistrados+Outras" (só quando os 4 componentes existem); KPIs de Despesa total, por habitante, Receita total, por magistrado, com servidores, com benefícios, outras correntes; `BarList` de despesa por categoria do Anexo I do mês mais recente + tabela detalhada; `LineChart` de crescimento do Inciso I (Pessoal) ano a ano — só existe hoje para o TJCE (piloto de histórico retroativo); dado extra exclusivo do STJ (folha agregada mensal por categoria de vínculo).
- **Pessoal** (`#pessoal`, quando há dado do próprio tribunal — Anexos da Resolução CNJ 102/2009): KPIs Pessoas em cargos ocupados / Terceirizados em exercício; `BarList` por Anexo (Cargos efetivos, Cargos em comissão, Magistrados, Terceirizados etc.) com status humanizado (ex. "Ativos estáveis", "Cargos vagos", "Aposentados"); bloco "Maiores fornecedores pagos" (`BarList`, valor efetivamente pago no período, não valor de contrato).
- **Temas** (`#temas`, quando o tribunal tem métrica em algum dos 6 temas reais): grid de cards linkando para `/judiciario/temas/[tema]?tribunal=...`.
- **Jurisprudência** (`#jurisprudencia`, só STJ/STF): STJ mostra contagem de precedentes/processos/espelhos/decisões + amostra de 3 precedentes; STF mostra contagem de temas de RG + amostra de 3 + bloco de acórdãos/decisões monocráticas (contagem + intervalo de anos).
- **Ministros** (`#ministros`, só STF, quando há folha publicada): KPIs Ministros em atividade / Soma bruta mensal; grid de `MinisterCard` (foto, nome de guerra, remuneração bruta) para ativos, `<details>` para aposentados; link para página completa de remuneração.
- **Metodologia** (`#metodologia`): até 8 `MethodologyPanel` dos indicadores com valor publicado.

### /judiciario/stf/jurisprudencia
Busca pública de acórdãos e decisões monocráticas do STF (metadados + ementa/resumo, não texto integral — nota explícita de que 1,13M documentos passariam de 17GB).
- Hero com contagem de acórdãos, decisões monocráticas, intervalo de anos.
- KPIs: Acórdãos, Decisões monocráticas, Período coberto.
- `RankedBars`: Casos por relator (top 15), por base (acórdão/decisão).
- Busca por texto (processo/ementa/resumo) + select Base (Acórdãos/Decisões) + campo numérico Ano; filtro ativo por relator exibido com opção de limpar.
- `DataTable` paginada (20/página): colunas Processo (link para detalhe), Classe, UF, Relator, Ementa/Resumo (truncado), Data de julgamento.
- Nota final com link para a fonte oficial.

### /judiciario/stf/jurisprudencia/[base]/[docId]
Detalhe de um acórdão ou decisão monocrática individual.
- Cabeçalho: tipo (Acórdão/Decisão), classe, UF, flags (Repercussão Geral / Presidência), número do processo, relator, órgão julgador, datas de julgamento/publicação.
- Seção "Ementa" (acórdão) ou "Resumo da decisão" (decisão, com aviso de texto truncado).
- Links externos: Inteiro teor (STF) e Publicação no DJe, quando existentes.
- Fonte/proveniência.

### /judiciario/stf/remuneracao
Remuneração mensal de Ministros (ativos e aposentados) e Assessores de Ministro do STF — divulgação voluntária desde 2012.
- Hero com referência (mês/ano) da folha.
- KPIs: Ministros (ativos+aposentados), Assessores de Ministro, Soma bruta — Ministros, Soma líquida — Ministros.
- Filtro por Cargo (Ministros/Assessores).
- Grid de `MinisterCard` (foto, nome de guerra, remuneração bruta, "Em atividade") para ministros ativos; `<details>` para aposentados.
- `DataTable` de Assessores de Ministro: Nome, Gabinete, Remuneração bruta, Remuneração líquida.
- Nota explicando a diferença bruto/líquido (descontos individuais).

### /judiciario/stf/remuneracao/[matricula]
Detalhe de remuneração de uma pessoa (Ministro ou Assessor), com foto oficial.
- Cabeçalho: foto (só Ministro), situação funcional, referência, nome, lotação, data de admissão.
- 2 cards: Remuneração bruta (após teto) / Remuneração líquida.
- 3 grupos detalhados por rubrica oficial (19 rubricas, letras A–S): "Parcelas de natureza remuneratória" (Vencimentos/Subsídios, Vantagens Pessoais, Vantagens periódicas/eventuais, Cargo em comissão, Bruto antes/após teto, Abono de Permanência), "Descontos compulsórios" (Contribuição previdenciária, IR, Total de descontos compulsórios, Abate teto, Descontos diversos, Total de descontos), "Parcelas não permanentes, indenizações e benefícios" (Férias, 13º, Auxílios, Indenizações, Exercícios anteriores/licença-prêmio, Auxílio-moradia) — cada rubrica com glosa explicativa e valor.
- Fonte oficial.

### /judiciario/stf/temas
Lista de Temas de Repercussão Geral do STF.
- Hero com contagem de temas, com tese fixada, com repercussão reconhecida.
- Filtro por Situação (Trânsito em Julgado / Em julgamento / Cancelado / Acórdão de RG publicado).
- `DataTable` paginada: Tema (link), Título, Leading case, Relator, Situação, Repercussão (Há/Não há).
- Nota: só Repercussão Geral, não o acervo completo (súmulas vinculantes fora do escopo); link para precedentes do STJ.

### /judiciario/stf/temas/[tema]
Detalhe de um tema de Repercussão Geral.
- Cabeçalho: número do tema, situação, flag de repercussão, título, relator, leading case, data de julgamento.
- "A questão": descrição textual oficial.
- "A tese": texto da tese fixada (ou nota explícita de ausência, não um resumo gerado).
- "Histórico": leading case, julgamento, assuntos, observação.
- "Fonte": links para manifestação de repercussão geral e busca de acórdão, quando existentes.

### /judiciario/stj/precedentes
Precedentes qualificados do STJ (recursos repetitivos, IRDR, controvérsias).
- Hero com contagem de precedentes, vínculos de processo, processos distintos.
- Busca textual + filtros Situação (Vinculada a Tema / Suspensão indeferida) e Tipo (Controvérsia / SIRDR).
- `DataTable` paginada: Precedente (link), Questão submetida (truncada), Situação, Órgão, Data de julgamento/afetação.
- Nota: recorte parcial (231 espelhos de acórdão, 2.644 decisões), não o acervo completo.

### /judiciario/stj/precedentes/[id]
Detalhe de um precedente qualificado do STJ.
- Cabeçalho: tipo+número, situação, órgão, data.
- "A questão": texto oficial da questão submetida.
- "A tese": tese fixada (ou nota de ausência) + "Entendimento anterior", quando houver.
- "Histórico": afetação, julgamento, publicação, referência legislativa, assuntos, número/descrição de Repercussão Geral do STF vinculada.
- "Processos vinculados (N)": lista de até 30 processos (rótulo/número de registro, relator, origem+UF, flag "processo paradigma").
- "Referências relacionadas": lista de vínculos (tipo de relação, origem→destino, status de resolução do ID).
- Fonte.

---

## Páginas — Outras (Admin, Home, Metodologia, Comparar, Investigar, Obras, Design System)

### `/` (Home)
`apps/web/app/page.tsx` — `force-dynamic`, dados cacheados em memória por 5 min (`memo('home:hub', ...)`) via `apps/web/lib/security/load.ts`. Ponto de entrada público, sem autenticação.

Carrega em paralelo: `loadStates()`, `loadHdiAllStates()` (`@/lib/territory-idhm`), `houseListing('camara', {page:1, pageSize:1})` (só para composição partidária), `loadJudiciaryOverview(2025)`, `loadJudiciaryNationalSeries(['JN_CASES_NEW_G1','JN_CASES_NEW_G2','JN_DISPOSED'])`, `loadJudiciaryTribunalDirectory({pageSize:1})` (só para contar total de tribunais), `loadNationalHealthSummary()`, `getIdebTerritory`/`getIdebAllUfs`/`getInfrastructureEditorialKpis` de `@senadotracker/db`.

Seções exibidas, em ordem:
1. **Hero**: título, busca global (`GlobalSearch`), 4 chips de navegação rápida (Municípios/Estados/Parlamentares/Tribunais), mapa do Brasil pintado por IDHM 2010 (5 faixas, legenda com `sequentialRamp`), e 4 KPIs ao lado do mapa — Habitantes (soma de população de todos os estados), Municípios (5.571, fixo), Deputados (513, fixo), Tribunais (contagem real via `loadJudiciaryTribunalDirectory`). Barra inferior com 3 links grandes (Legislativo/Executivo/Judiciário).
2. **"O que os dados revelam sobre o Brasil?"** — 3 cards-história lado a lado (desktop) ou carrossel com snap (mobile):
   - **Educação**: mapa coroplético divergente de variação do Ideb (anos iniciais) entre as duas últimas edições publicadas (ex. 2023→2025) por UF, com contagem "X estados melhoraram / Y pioraram".
   - **Justiça**: gráfico de linhas (SVG customizado, não o `MultiLineChart` genérico) de Entradas vs. Baixas de processos, série nacional anual desde 2016 (CNJ/Justiça em Números), com lista `sr-only` equivalente para leitor de tela.
   - **Gastos públicos**: 3 maiores categorias nominais de despesa do Judiciário (Servidores/Magistrados/Benefícios) em barras horizontais, com nota de que a soma não fecha 100% do total.
3. **"Três poderes, três perspectivas"** — 3 cards:
   - **Legislativo**: hemiciclo compacto da Câmara (SVG, `layoutHemicycle`), top-4 partidos por cadeiras + "+N partidos", total de deputados.
   - **Executivo**: 3 medidores de barra com réguas próprias e não comparáveis — Saúde (leitos SUS/mil hab., CNES), Educação (Ideb anos iniciais, INEP), Infraestrutura (% via pavimentada no entorno, Censo IBGE).
   - **Judiciário**: top-4 ramos da Justiça por processos baixados (Estadual/Federal/Trabalho/Eleitoral/Tribunais superiores/Militar estadual) em barras, + 2 KPIs (Magistrados atuantes, Tribunais).
4. **"Comece pela sua cidade ou estado"** — campo de busca territorial (`GET /executivo/buscar?q=`) + 3 atalhos (Atlas dos estados, Atlas dos municípios, Comparar tribunais).
5. **"O que você quer entender sobre o Brasil?"** — 5 cards-pergunta fixos linkando para `/estados`, `/legislativo`, `/executivo`, `/judiciario`, `/metodologia`.
6. **Rodapé de confiança** — 4 números fixos/computados (5.571 municípios, 27 estados+DF, 594 parlamentares federais, total de tribunais).

### `/admin` e `/admin/login`
`apps/web/app/admin/page.tsx` apenas redireciona para `/admin/analytics`. `apps/web/app/admin/login/page.tsx` é formulário de email+senha (`useActionState` + `login` em `./actions.ts`), sem cadastro público — é acesso interno restrito, não uma rota de produto. `apps/web/app/admin/layout.tsx` lê o cookie de sessão (`verifySessionToken`/`SESSION_COOKIE`, `@/lib/auth/session`) e, se houver sessão, mostra uma barra com o email logado e botão "Sair"; a aplicação do redirecionamento para quem não está logado fica no middleware.

### `/admin/analytics/*` (painel de uso do site — 6 abas, uso interno)
Layout comum (`apps/web/app/admin/analytics/layout.tsx`) com `AnalyticsTabs`. Todas as abas usam `analyticsPool` (`@/lib/analytics/db`) e funções de `@/lib/analytics/data`, filtráveis por UF (querystring `?uf=`) e por janela fixa de 30 dias (hardcoded `days: 30` em quase toda chamada).
- **`/admin/analytics` (Visão geral)**: 4 KPIs — Pageviews, Sessões únicas, Taxa de rejeição (sessões com só 1 pageview), Páginas por sessão. Abaixo, `TrendChart` com a série diária (`getDailyTrend`).
- **`/admin/analytics/acquisition`**: 3 listas ranqueadas lado a lado (top 10 cada) — "De onde vem o tráfego" (domínio referenciador + sessões), "Páginas de entrada" (primeira página da sessão), "Páginas de saída" (última página da sessão).
- **`/admin/analytics/audience`**: lista de Visitantes por UF (27 linhas, sessões+pageviews, clicável para filtrar o resto da aba), lista de Cidades (top 15, mesma base GeoIP, dentro da UF selecionada), e barra de composição por Dispositivo (desktop/mobile/tablet, `getDeviceBreakdown`).
- **`/admin/analytics/behavior`**: "Páginas mais visitadas" (top 15, linkáveis), "Tempo médio na página" (intervalo até o próximo pageview da mesma sessão, não contando a última página da sessão), "Fluxo de navegação" (top 15 transições de página → para página), "Perfis de parlamentar mais vistos" (top 15, nome+partido+UF+views, linkando para `/parlamentares/{source}/{id}`).
- **`/admin/analytics/product`**: funil de uso do widget "Qual parlamentar vota como você?" — por Casa (Senado/Câmara): começaram, concluíram, taxa de conclusão.
- **`/admin/analytics/realtime`**: contador "Ativos agora" (sessões com evento nos últimos 5 min, auto-refresh a cada 15s via `AutoRefresh`) + lista de atividade dos últimos 30 minutos (hora, página/evento, cidade/UF, dispositivo).

### `/comparar` (Comparação multidimensional)
`apps/web/app/comparar/page.tsx`, `force-dynamic`. 3 modos via querystring `?modo=parlamentares|partidos|estados`, cada um lendo/escrevendo estado só na URL (compartilhável).
- **Modo "parlamentares"** (2 a 4 pessoas, Senado ou Câmara, ano selecionável): ficha comparativa lado a lado em `StickyTable` (coluna de indicador fixa + coluna por pessoa com foto) — Partido/UF, Presença em sessões elegíveis, Participação em votações nominais, Propostas, Relatorias, Leis ligadas, Gabinete·valor, Gabinete·vínculos. Depois: gasto mensal da cota em linha multi-série; presença e participação em `BulletChart` com mediana de referência; produção legislativa (propostas/relatorias/leis) em barras agrupadas; cards de Gabinete (valor+vínculos+período); patrimônio (`ComparisonPatrimony`); matriz de concordância de votos entre os selecionados (`ComparisonAgreementMatrix`); posição no eixo político (`ComparisonVoteAxisClient`, quando aplicável); fidelidade à orientação partidária em `BulletChart` (ou aviso explícito de indisponibilidade quando a fonte não publica orientação de bancada). Nota fixa: "sem nota geral" — nenhuma métrica combinada.
- **Modo "partidos"** (2 a 10 partidos, por ano): representação no Congresso (senadores+deputados por partido, barras agrupadas), cota mediana (R$, barras), presença mediana e participação mediana (`BulletChart`), produção legislativa agregada (propostas/relatorias/leis).
- **Modo "estados"** (2 a 10 UFs, por ano, por Casa Senado/Câmara): representação por estado (senadores+deputados, barras agrupadas), cota mediana por UF na Casa escolhida, presença mediana por UF, participação mediana por UF.

### `/investigar`
`apps/web/app/investigar/page.tsx` — página estática de índice/vitrine, sem loader de dados. Lista 7 ferramentas em cards (ícone+título+texto+link): Rankings (`/legislativo/rankings`), Comparar parlamentares (`/comparar`), Fornecedores (`/legislativo/fornecedores`), Radar de fornecedores (`/legislativo/fornecedores/radar`), Fornecedores por parlamentar (`/legislativo/fornecedores-parlamentares`), Patrimônio declarado (`/legislativo/patrimonio`), Proposições (`/legislativo/proposicoes/explorar`).

### `/metodologia`
`apps/web/app/metodologia/page.tsx` — estática, conteúdo editorial fixo (nenhum dado de banco). Estrutura: hero; 4 "princípios" em cards (Origem preservada, Publicação validada, Períodos comparáveis, Incerteza visível); 5 seções de método em texto corrido (Eleições e patrimônio declarado; Equipe/gabinete/remuneração — inclusive lista explícita do que não é exposto: CPF, título eleitoral, endereço, dados bancários, salário líquido, ponto, matrícula, `fcodigo` etc.; Proposições/deliberações/votos; Fornecedores do Congresso — explica que pagamento institucional e despesa de gabinete não são reconciliados/deduplicados por valor; Estados de disponibilidade — Disponível/Parcial/Indisponível/Desatualizado); por fim, uma tabela de 6 fontes oficiais auditadas (Senado, Câmara, TSE, equipe Câmara, equipe Senado, IPCA/IBGE) com URL, formato, periodicidade, data de acesso e caminho do documento de auditoria.

### `/obras/[projectId]`
`apps/web/app/obras/[projectId]/page.tsx`, `force-dynamic`. Rota global, deliberadamente fora da árvore de território (`/estados/.../infraestrutura/obras` ou `/municipios/.../infraestrutura/obras`), porque uma obra pode ser multimunicipal. Carrega `loadWorkDetail(id, commPage)` (`@/lib/infrastructure/works`) e renderiza tudo dentro do componente `WorkDetail` (`@/components/infrastructure/work-detail`). Preserva a origem via `?from=uf:XX` ou `?from=municipio:IBGE` para montar o link "Voltar" certo; paginação de comunicados/documentos via `?commPage=`.

### `/design-system`
`apps/web/app/design-system/page.tsx` — vitrine interna de estilo e componentes (não é dado real: usa valores de exemplo fixos no próprio arquivo). Mostra, em 4 abas (`SectionTabs`): Fundações (cores/superfícies, botões, campo com foco), Componentes (hero de perfil, busca, filtros, cards de navegação/explicação), Dados e visualizações (todos os tipos de `KpiCard`/gráfico/tabela do design system em cada estado de cobertura — disponível/parcial/indisponível/desatualizado/não-se-aplica —, escala de avaliação por cor, régua de benchmark, matriz de concordância, dumbbell, mapa coroplético), Navegação (fontes oficiais, barra de comparação). Serve só para revisão visual de engenharia, não é conteúdo para o público final.
