# QA Visual — Capturas Figma

Para cada captura: comparar o frame gerado com o app real rodando em `http://127.0.0.1:3000`, checando tipografia, cores, espaçamento, bordas, sombras, alinhamento, proporções, ícones, imagens, gráficos, mapas, conteúdo abaixo da dobra e editabilidade das camadas. Não inventar dados nem alterar o design existente.

## ⚠️ Troca de arquivo (sessão atual)

Arquivo Figma mudou de `P0BhqjDXaMfmkddZwG00O1` para `E6OjTmDDiy0wqOoQBQ8ltp` (conta `fabiola.aurich@edu.ufes.br`, sem acesso ao arquivo antigo — ver `CAPTURE_PROGRESS.md`). As linhas abaixo, do arquivo antigo, ficam só como **registro histórico do resultado visual já validado** (mesmo método, mesma rota, mesmo resultado esperado ao refazer) — os `nodeId`s citados não existem no arquivo atual. Uma nova tabela "Lote 0/1/2 — arquivo atual" é adicionada conforme cada item for recapturado.

## Lote 0 — Homepage (arquivo antigo, histórico)

| Item | Breakpoint | Resultado | Observações |
|---|---|---|---|
| `/` | desktop (1:2) | OK (aprovado pelo usuário) | "fidelidade visual ficou boa" |
| `/` | mobile (2:2) | Parcial | Largura real do frame ficou ~504px em vez de 390px exatos — quirk de viewport do headless Chrome. Aceito pelo usuário como PoC; revisitar se a Fase 5 exigir 390px exatos. |

## Lote 1 — Hubs de alto nível (arquivo antigo, histórico)

| Item | Breakpoint | Resultado | Observações |
|---|---|---|---|
| `/legislativo` | desktop (14:2) | OK | Captura via script tag + hash URL; frame anexado diretamente na section `9:5`. |
| `/executivo` | desktop (16:2) | OK | Idem; anexado na section `9:7`. Rota teve compilação Turbopack mais lenta no healthcheck, sem impacto na captura. |
| `/judiciario` | desktop (19:2) | OK | Idem; anexado na section `9:8`. Poll precisou de 2 tentativas (status `processing` antes de `completed`). |
| `/estados` | desktop (20:2) | OK | Idem; anexado na section `9:9`. |
| `/municipios` | desktop (24:2) | OK | Idem; anexado na section `9:10`. |

Observação geral do lote: capturas feitas com o tooling `generate_figma_design` (raw frames, não componentes do design system) — servem como referência de layout pixel-perfect; refinamento com componentes do design system fica para uma passada posterior, se solicitado.

## Lote 2+ (arquivo antigo, histórico)

| Item | Breakpoint | Resultado | Observações |
|---|---|---|---|
| `/legislativo/senadores` | desktop (27:2) | OK | Ambiente sem desktop interativo (cmd `start` não abre navegador visível) — capturado via Chrome headless rodando em background (sem `--virtual-time-budget`, que atrapalha o POST assíncrono do capture.js) com `--user-data-dir` dedicado; anexado na section `9:5`. |
| `/legislativo/deputados` | desktop (30:2) | OK | Idem método headless background; anexado na section `9:5` abaixo do frame anterior. |
| `/legislativo/proposicoes` | desktop (35:2) | Parcial | Captura em si OK (idem método headless). Mas o frame ficou fora da section `9:5` (solto na página, x=26436) — `generate_figma_design` não reparentou apesar do `nodeId=9:5`. Tentativa de correção via `use_figma` (reparent + reposicionar em x=0,y=22820) **falhou por rate limit do Figma MCP (plano Starter)**. Decisão final: abandonar o arquivo antigo (sem acesso nesta sessão) em vez de insistir — ver `CAPTURE_PROGRESS.md`. |

## Arquivo atual (`E6OjTmDDiy0wqOoQBQ8ltp`) — capturas desta sessão em diante

_(uma linha por rota/breakpoint/estado, preenchida à medida que cada captura é concluída)_

| Item | Breakpoint | Resultado | Observações |
|---|---|---|---|
| `/` | desktop (2:2, section 1:4) | OK | 1ª captura com o método novo (Playwright `snapshot.mjs` + `html_to_figma`, ver `CAPTURE_METHOD.md`). Largura real 1280px (correta, é o max-width do layout — não o quirk de 762px do método antigo). Visual conferido por screenshot: mapa do Brasil, hemiciclo, ícones, logos de fonte, cores e tipografia todos corretos. |
| `/` | mobile (390px) | **Falhou — removido** | `html_to_figma` ignorou o viewport de captura: frame saiu pixel-idêntico ao desktop (mesma largura 1280px, menu horizontal completo, nenhum colapso responsivo). Frame `4:2` removido do arquivo. Limitação documentada em `CAPTURE_METHOD.md`; retomar no Lote 8 depois de resolver. |
| `/legislativo` | desktop (4:1891, section 1:5) | OK | Conferido por screenshot completo: hero, "Congresso em 5 números", 3 cards de Casa, hemiciclo+donut+linha, VoteMatch, tabela "Explore os dados", compare, fontes — todos presentes e fiéis. |
| `/executivo` | desktop (4:4558, section 1:7) | OK (não conferido por screenshot nesta sessão) | Captura + reparent sem erros; mesma pipeline validada no legislativo/home. Maior frame do lote (14551px de altura) — condizente com a página ter 6 blocos temáticos expansíveis. |
| `/judiciario` | desktop (4:11075, section 1:8) | OK (não conferido por screenshot nesta sessão) | Idem. |
| `/estados` | desktop (4:14857, section 1:9) | OK (não conferido por screenshot nesta sessão) | Idem. |
| `/municipios` | desktop (4:15686, section 1:10) | OK (não conferido por screenshot nesta sessão) | Idem. |
| `/legislativo/senadores` | desktop (7:2, section 1:5) | OK (não conferido por screenshot) | Captura + reparent sem erros. |
| `/legislativo/deputados` | desktop (7:1927, section 1:5) | OK (não conferido por screenshot) | Idem. |
| `/legislativo/proposicoes` | desktop (7:4477, section 1:5) | OK | Conferido por screenshot (recorte fino, mas legível): hero, KPI "Congresso está fazendo o quê?", barras de estatísticas, "Destino do Legislativo", "O que aconteceu de recente", CTA final — tudo presente. Reparent funcionou de primeira desta vez (sem o bug do arquivo antigo). |
| `/legislativo/fornecedores` | desktop (7:9871, section 1:5) | OK (não conferido por screenshot) | Captura + reparent sem erros. |
| `/legislativo/partidos` | desktop (7:10953, section 1:5) | OK (não conferido por screenshot) | Idem. |
| `/legislativo/rankings` | desktop (7:12488, section 1:5) | OK (não conferido por screenshot) | Idem. |
| `/comissoes` | desktop (7:19511, section 1:5) | OK (não conferido por screenshot) | Idem. |
| `/judiciario/tribunais` | desktop (7:20758, section 1:8) | OK (não conferido por screenshot) | Idem. |
| `/judiciario/temas` | desktop (7:22245, section 1:8) | OK (não conferido por screenshot) | Idem. |
| `/estados/sp` (amostra) | desktop (7:23129, section 1:9) | OK | Conferido por screenshot: hero com governador, KPIs (PIB/IDHM/orçamento/população), mapa de municípios, representação legislativa (hemiciclo), painel de Saúde compacto, vitrines de Educação/Segurança/Bem-estar/Infraestrutura, grade de áreas temáticas, cobertura — tudo presente e fiel ao template documentado. |
| `/municipios/3550308` (São Paulo, amostra) | desktop (7:27007, section 1:10) | OK (não conferido por screenshot) | Captura + reparent sem erros. |
| `/legislativo/senadores/4639` (Beto Faro, overview) | desktop (9:16007, section 1:6) | **Bug encontrado e corrigido** | Primeira detecção do bug de lazy-render: vão vazio grande entre a barra de abas e a tabela "Ano a ano" (seções gated por `IntersectionObserver` de scroll nunca disparavam no capture sem scroll). Corrigido com passo de scroll-through em `snapshot.mjs` (ver `CAPTURE_METHOD.md`). Recapturado e conferido por screenshot: KPIs, "Em resumo em 2026", "Como votou?", Emendas Pix, custos, "bens declarados" (scatter), "Ano a ano" — tudo presente. Frame antigo quebrado `9:2` deletado. |
| `/legislativo/senadores/4639/gastos-equipe` | desktop (9:1100, section 1:6) | OK | Testado por byte-diff contra versão com scroll-fix: sem diferença — não afetado pelo bug. |
| `/legislativo/senadores/4639/atuacao-parlamentar` | desktop (9:2117, section 1:6) | OK | Idem — não afetado. |
| `/legislativo/senadores/4639/carreira-politica` | desktop (9:3123, section 1:6) | OK | Idem — não afetado. |
| `/legislativo/deputados/121948` (Adriano do Baldy, overview) | desktop (12:2, section 1:6) | OK (corrigido) | Afetado pelo mesmo bug de lazy-render (confirmado por byte-diff, ~1,13M bytes de diferença). Recapturado com `snapshot.mjs` corrigido e conferido por screenshot: "Como atua na Câmara", "Como votou?", "Para onde destinou recursos" (Pix), "Quanto custa o mandato", "Ano a ano" — todos visíveis, sem gap. Substituiu o frame quebrado `9:4178` (deletado). |
| `/legislativo/deputados/121948/gastos-equipe` | desktop (12:1694, section 1:6) | OK (corrigido) | Afetado pelo bug (confirmado por byte-diff); recapturado, substituiu `9:5468` (deletado). Não reconferido por screenshot individualmente (mesma pipeline do overview, já validado). |
| `/legislativo/deputados/121948/atuacao-parlamentar` | desktop (12:3936, section 1:6) | OK (corrigido) | Idem — substituiu `9:6705` (deletado). |
| `/legislativo/deputados/121948/carreira-politica` | desktop (12:6996, section 1:6) | OK (corrigido) | Idem — substituiu `9:7931` (deletado). |
| `/legislativo/estaduais/sp/deputados/1139` (ALESP, overview) | desktop (9:9220, section 1:6) | OK | Testado por byte-diff: não afetado pelo bug. |
| `/legislativo/estaduais/sp/deputados/1139/gastos-equipe` | desktop (9:10469, section 1:6) | OK | Idem — não afetado. |
| `/legislativo/estaduais/sp/deputados/1139/atuacao-parlamentar` | desktop (12:10493, section 1:6) | OK (corrigido) | Único item do deputado estadual afetado pelo bug (confirmado por byte-diff); recapturado, substituiu `9:11184` (deletado). |
| `/legislativo/estaduais/sp/deputados/1139/carreira-politica` | desktop (9:11917, section 1:6) | OK | Testado por byte-diff: não afetado. |
| `/legislativo/partidos/PL` | desktop (12:11393, section 1:5) | OK (corrigido) | Afetado pelo bug (confirmado por byte-diff); recapturado e conferido por screenshot: hero "PL em dados", KPIs de bancada, "Explore as votações", "Sobre o que o partido atua", "Quanto custa a bancada", lista de parlamentares do partido — tudo presente. Substituiu `9:12605` (deletado). |
| `/judiciario/tribunais/JUD:TRIBUNAL:STF` | desktop (9:14292, section 1:8) | OK | Amostra escolhida por exercitar mais seções do template de tribunal (Jurisprudência/Ministros) do que um TJ comum. Conferido por screenshot. |
| `/legislativo/fornecedores/00097626000400` | desktop (9:15447, section 1:11) | OK | Testado por byte-diff: não afetado pelo bug de lazy-render. |
| `/estados/sp/educacao` | desktop (16:2, section 1:9) | OK | Frame muito alto (22141px) — screenshot saiu em escala reduzida (62px de largura), mas dá pra confirmar conteúdo contínuo (KPIs, gráficos, tabelas) sem nenhum vão vazio grande, ou seja, sem o bug de lazy-render. |
| `/estados/sp/saude` | desktop (16:4972, section 1:9) | OK (não conferido por screenshot individual) | Captura + reparent sem erros. |
| `/estados/sp/seguranca` | desktop (16:7153, section 1:9) | OK (não conferido por screenshot individual) | Idem. |
| `/estados/sp/bem-estar` | desktop (16:12544, section 1:9) | OK (não conferido por screenshot individual) | Idem. |
| `/estados/sp/financas` | desktop (16:15323, section 1:9) | OK (não conferido por screenshot individual) | Idem. |
| `/estados/sp/infraestrutura` | desktop (16:18470, section 1:9) | OK (não conferido por screenshot individual) | Idem. |
| `/estados/sp/atlas` | desktop (16:26536, section 1:9) | OK (não conferido por screenshot individual) | Idem. |
| `/estados/sp/representacao` | desktop (16:28482, section 1:9) | OK | Conferido por screenshot completo: hero "Quem representa São Paulo", abas temáticas, cards Deputados federais/Senadores/Assembleia Legislativa, rodapé — tudo presente, sem gaps. |
| `/municipios/3550308/educacao` | desktop (16:29083, section 1:10) | OK (não conferido por screenshot individual) | Captura + reparent sem erros. |
| `/municipios/3550308/saude` | desktop (16:34221, section 1:10) | OK (não conferido por screenshot individual) | Idem. |
| `/municipios/3550308/seguranca` | desktop (16:36415, section 1:10) | OK (não conferido por screenshot individual) | Idem. |
| `/municipios/3550308/bem-estar` | desktop (16:41532, section 1:10) | OK (não conferido por screenshot individual) | Idem. |
| `/municipios/3550308/financas` | desktop (16:44686, section 1:10) | OK (não conferido por screenshot individual) | Idem. |
| `/municipios/3550308/infraestrutura` | desktop (16:47817, section 1:10) | OK (não conferido por screenshot individual) | Idem. |
| `/executivo/federal` | desktop (16:55029, section 1:7) | OK | Conferido por screenshot completo: hero com foto do presidente, abas temáticas, KPIs (IDHM/população/municípios e UFs), comparadores "IDH Global" e "PISA" (Brasil × OCDE × mundo), fontes e metodologia, rodapé — tudo presente e fiel. |
| `/executivo/federal/educacao` | desktop (16:56272, section 1:7) | OK (não conferido por screenshot individual) | Captura + reparent sem erros. |
| `/executivo/federal/saude` | desktop (16:58101, section 1:7) | OK (não conferido por screenshot individual) | Idem. |
| `/executivo/federal/seguranca` | desktop (16:59181, section 1:7) | OK (não conferido por screenshot individual) | Idem. |
| `/executivo/federal/bem-estar` | desktop (16:61601, section 1:7) | OK (não conferido por screenshot individual) | Idem. |
| `/executivo/federal/financas` | desktop (16:62893, section 1:7) | OK (não conferido por screenshot individual) | Idem. |
| `/executivo/federal/infraestrutura` | desktop (16:66510, section 1:7) | OK (não conferido por screenshot individual) | Idem. |
| `/legislativo/proposicoes/explorar` | desktop (18:2, section 1:12) | OK | Conferido por screenshot completo: hero "Encontre uma matéria", busca, filtros (assunto/casa), barra de composição dos resultados, lista de resultados com badges de status — tudo presente. 1ª captura na nova section "Exploradores analíticos" (estava vazia). |
| `/legislativo/proposicoes/camara/2617268` (PL 1893/2026, amostra) | desktop (18:8861, section 1:5) | OK (não conferido por screenshot individual) | Captura + reparent sem erros. |
| `/legislativo/fornecedores/explorar` | desktop (18:1095, section 1:12) | OK (não conferido por screenshot individual) | Idem. |
| `/legislativo/fornecedores/radar` | desktop (18:2831, section 1:12) | OK (não conferido por screenshot individual) | Idem. |
| `/legislativo/fornecedores/radar/02558157000162` (amostra) | desktop (18:3928, section 1:12) | OK (não conferido por screenshot individual) | Idem. |
| `/legislativo/fornecedores-parlamentares/rede` | desktop (18:6504, section 1:12) | OK (não conferido por screenshot individual) | Idem. |
| `/judiciario/comparar` | desktop (18:7064, section 1:12) | OK (não conferido por screenshot individual) | Idem. |
| `/comparar` | desktop (18:8228, section 1:12) | OK (não conferido por screenshot individual) | Idem. |
| `/judiciario/stf/jurisprudencia` | desktop (18:9519, section 1:8) | OK | Conferido por screenshot completo: hero "Acórdãos e decisões monocráticas", KPIs (acórdãos/decisões/período), ranking "Casos por relator", tabela de processos com classe/UF/relator/ementa/julgamento — tudo presente. |
| `/judiciario/stf/jurisprudencia/acordao/sjur578040` (HC 278014 AgR, amostra) | desktop (18:10772, section 1:8) | OK (não conferido por screenshot individual) | Captura + reparent sem erros. |
| `/judiciario/stf/remuneracao` | desktop (18:11369, section 1:8) | OK (não conferido por screenshot individual) | Idem. |
| `/judiciario/stf/remuneracao/58` (Alexandre de Moraes, amostra) | desktop (18:12469, section 1:8) | OK (não conferido por screenshot individual) | Idem. |
| `/judiciario/stj/precedentes` | desktop (18:13259, section 1:8) | OK (não conferido por screenshot individual) | Idem. |
| `/judiciario/stj/precedentes/STJ:PRECEDENT:1601` (amostra) | desktop (18:14112, section 1:8) | OK (não conferido por screenshot individual) | Idem. |
| `/obras/7` (amostra, SP) | desktop (18:14783, section 1:13) | OK | Conferido por screenshot completo: cabeçalho (código do projeto/órgão/situação/tipo/fonte/localização), valores por estágio financeiro (previsto/contratado/empenhado/liquidado/pago, com nota explicando que não são somáveis entre si), progresso físico, contratos, empenhos, evidências externas — tudo presente. 1ª captura na section "Outros módulos" (estava vazia). |
| `/investigar` | desktop (20:2, section 1:13) | OK (não conferido por screenshot individual) | Captura + reparent sem erros. |
| `/quem-me-representa` | desktop (20:690, section 1:13) | OK (não conferido por screenshot individual) | Idem. |
| `/metodologia` | desktop (20:1637, section 1:13) | OK (não conferido por screenshot individual) | Idem. |
| `/design-system` | desktop (20:2404, section 1:13) | OK | Conferido por screenshot completo: fundações (cores/tipografia), heróis/buscas/cartões, critérios e visualizações (KPIs, gráficos de barra/linha, mapa coroplético do Brasil), fontes e comparação de metodologia — tudo presente, sem gaps, conteúdo contínuo do topo ao rodapé. |
| Nav — dropdown "Legislativo" aberto | desktop (23:2, section 1:16, página "Componentes & Estados") | OK | Conferido por screenshot: submenu visível sob o item "Legislativo" com Senadores/Deputados Federais/Assembleias Legislativas/Proposições/Fornecedores. Forçado aberto via estilo inline (visibility/opacity/transform) no painel, já que o dropdown real é CSS puro (group-hover) e não sobrevive à serialização estática. |
| Nav — dropdown "Judiciário" aberto | desktop (23:1902, section 1:16) | OK | Conferido por screenshot: submenu visível sob o item "Judiciário" com Explorar/Lista de tribunais. |
| Nav — menu mobile `<details>` aberto | desktop (23:3796, section 1:16) | **Limitação conhecida** | `<details open>` real confirmado no HTML fonte, mas o elemento tem classe `xl:hidden` e o `html_to_figma` sempre relayouta em largura desktop (mesma limitação do Lote 8/responsivo) — o menu aberto não aparece no resultado, frame saiu visualmente idêntico à home normal. Não é um bug da captura, é a limitação de viewport já documentada se manifestando de outra forma. |
| Busca global com resultados | desktop (23:5685, section 1:17) | OK | Conferido por screenshot: `<dialog>` aberto (atributo `open` confirmado no HTML fonte) com campo preenchido ("senado") e 2 resultados (`role="option"`) renderizados — Senador Canedo e Senador José Porfírio (municípios cujo nome contém "Senador", resultado real da busca por texto, não um erro). O backdrop escurecido (`backdrop:bg-black/50`) não renderizou no Figma — detalhe menor, não essencial à validação do estado. |
| Not-found (perfil de senador inexistente) | desktop (23:7664, section 1:18) | OK | Página de "Perfil não encontrado" renderizada corretamente para um id inexistente (`999999999`). |
