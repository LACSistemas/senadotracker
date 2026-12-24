# Progresso de captura — Figma Design Master V1

Arquivo Figma: `E6OjTmDDiy0wqOoQBQ8ltp` ("Design Master — V1") — conta `fabiola.aurich@edu.ufes.br`.
Última atualização: sessão atual. **Lotes 0–7 concluídos (77 capturas no manifest); só restam Lote 8 (bloqueado, ver abaixo) e `/admin/**` (bloqueado, sem credencial).**

## ⚠️ Troca de arquivo nesta sessão (ler antes de tudo)

O arquivo original desta tarefa tinha o fileKey `P0BhqjDXaMfmkddZwG00O1`. Nesta sessão, ao reconectar o Figma MCP, a conta autenticada passou a ser `fabiola.aurich@edu.ufes.br` (time `fabiola.aurich's team`, tier **student**, seat **View**) — uma conta diferente da que criou o arquivo original. Confirmado via `whoami` e depois via `create_session` no fileKey antigo, que retornou **"Figma could not access the requested file"**: zero acesso, nem leitura. Não é possível copiar/duplicar o arquivo antigo com essa conta.

Decisão (confirmada com o usuário): criar um arquivo novo e equivalente nesta conta em vez de insistir no antigo. Arquivo criado: `E6OjTmDDiy0wqOoQBQ8ltp`, mesma estrutura de 3 páginas × sections que o original (ver `CAPTURE_MANIFEST.json`). IDs de página/section são todos novos (page `0:1` ainda é "Desktop" por coincidência do Figma, mas as sections têm IDs `1:4`–`1:19`, diferentes do arquivo antigo).

**Consequência prática: os 9 itens já marcados como feitos no arquivo antigo (Lote 0 completo + Lote 1 completo + 3 itens do Lote 2) não existem neste arquivo novo e precisam ser refeitos.** O checklist abaixo já reflete isso (tudo resetado para `[ ]`, com nota do que já foi validado visualmente antes e pode ser refeito com confiança no mesmo método).

**Além da troca de arquivo, o método de captura também mudou**: a ferramenta `generate_figma_design` (base do método antigo) não existe nesta conta/servidor. O método atual usa `docs/figma/snapshot.mjs` (Playwright) + a ferramenta `html_to_figma` — ver `CAPTURE_METHOD.md`, seção "Troca de arquivo E de método". Validado na 1ª captura (`/` desktop, frame `2:2`): fidelidade visual boa, inclusive melhor que o método antigo (largura real correta, 1280px, em vez do quirk de 762px).

## Causa real das travadas em sessões anteriores (arquivo antigo, mantido como contexto histórico)

As duas sessões anteriores ao arquivo antigo que "caíram no meio da tarefa" muito provavelmente bateram no rate limit de chamadas de ferramenta do plano **Starter (free)** daquela outra conta/time. Erro visto: `You've reached the Figma MCP tool call limit on the Starter plan.` A conta atual (`fabiola.aurich`, tier student) ainda não teve seus limites testados nesta sessão — manter a mesma disciplina de economia de chamadas por precaução (ver `CAPTURE_METHOD.md`).

## Como retomar este trabalho

1. Ler `docs/figma/ROUTE_INVENTORY.md` para a lista de templates e seu status.
2. Ler `docs/figma/CAPTURE_MANIFEST.json` para ver o que já tem `nodeId`/`sectionId` **neste arquivo novo** (`E6OjTmDDiy0wqOoQBQ8ltp`) — não recapturar o que já estiver lá como `status: "done"`.
3. Continuar pelo próximo lote pendente nas seções abaixo.
4. Metodologia de captura em `docs/figma/CAPTURE_METHOD.md`.

## Estrutura do arquivo Figma

Ver `CAPTURE_MANIFEST.json` → `pages`/`sections` para os IDs atuais. Mesma organização por domínio do arquivo antigo (10 sections em Desktop, 2 em Responsivo, 4 em Componentes & Estados), só que lado a lado (4000px de gap em x) em vez de qualquer outra convenção — permite cada section crescer livremente.

## Lotes

### Lote 0 — Homepage
- [x] `/` desktop — frame `2:2` (section `1:4`) — método novo (Playwright + html_to_figma), fidelidade OK
- [ ] `/` mobile — **adiado para o Lote 8.** Tentativa nesta sessão falhou: `html_to_figma` ignora o viewport de captura e sempre relayouta em largura desktop (frame saiu pixel-idêntico ao desktop, removido do arquivo). Ver limitação documentada em `CAPTURE_METHOD.md`.

### Lote 1 — Hubs de alto nível (concluído)
- [x] `/legislativo` — desktop — frame `4:1891` (section `1:5`) — conferido por screenshot, OK
- [x] `/executivo` — desktop — frame `4:4558` (section `1:7`)
- [x] `/judiciario` — desktop — frame `4:11075` (section `1:8`)
- [x] `/estados` — desktop — frame `4:14857` (section `1:9`)
- [x] `/municipios` — desktop — frame `4:15686` (section `1:10`)

### Lote 2 — Listagens de 2º nível (concluído)
- [x] `/legislativo/senadores` — desktop — frame `7:2` (section `1:5`)
- [x] `/legislativo/deputados` — desktop — frame `7:1927` (section `1:5`)
- [x] `/legislativo/proposicoes` — desktop — frame `7:4477` (section `1:5`) — reparent OK de primeira desta vez (conferido por screenshot)
- [x] `/legislativo/fornecedores` — desktop — frame `7:9871` (section `1:5`)
- [x] `/legislativo/partidos` — desktop — frame `7:10953` (section `1:5`)
- [x] `/legislativo/rankings` — desktop — frame `7:12488` (section `1:5`)
- [x] `/comissoes` — desktop — frame `7:19511` (section `1:5`)
- [x] `/judiciario/tribunais` — desktop — frame `7:20758` (section `1:8`)
- [x] `/judiciario/temas` — desktop — frame `7:22245` (section `1:8`)
- [x] `/estados/[uf]` (amostra: SP) — desktop — frame `7:23129` (section `1:9`) — conferido por screenshot
- [x] `/municipios/[ibge]` (amostra: São Paulo, ibge 3550308) — desktop — frame `7:27007` (section `1:10`)

### Lote 3 — Perfis e suas 4 abas (concluído)
Entidades de amostra: Senador Beto Faro (PT-PA, id `4639`), Deputado Federal id `121948` (Adriano do Baldy), Deputado Estadual SP (ALESP) id `1139`, Partido `PL`, Tribunal `JUD:TRIBUNAL:STF`, Fornecedor CNPJ `00097626000400`.

**Bug encontrado e corrigido nesta leva**: várias dessas páginas de perfil renderizavam com um vão vazio grande (conteúdo com altura reservada mas invisível) — causa: seções que só aparecem quando um `IntersectionObserver` detecta o scroll (animação de entrada). Corrigido adicionando um passo de scroll-through (scroll em incrementos de 600px por toda a página, depois volta ao topo) em `docs/figma/snapshot.mjs`, **antes** da serialização do HTML. Detalhe completo em `CAPTURE_METHOD.md`.

- [x] Senador — overview — frame `9:16007` (section `1:6`) — **afetado pelo bug, corrigido e recapturado** (substituiu o frame quebrado `9:2`, deletado)
- [x] Senador — gastos-equipe — frame `9:1100` (section `1:6`) — não afetado
- [x] Senador — atuacao-parlamentar — frame `9:2117` (section `1:6`) — não afetado
- [x] Senador — carreira-politica — frame `9:3123` (section `1:6`) — não afetado
- [x] Deputado federal — overview — frame `12:2` (section `1:6`) — **afetado, corrigido** (substituiu `9:4178`)
- [x] Deputado federal — gastos-equipe — frame `12:1694` (section `1:6`) — **afetado, corrigido** (substituiu `9:5468`)
- [x] Deputado federal — atuacao-parlamentar — frame `12:3936` (section `1:6`) — **afetado, corrigido** (substituiu `9:6705`)
- [x] Deputado federal — carreira-politica — frame `12:6996` (section `1:6`) — **afetado, corrigido** (substituiu `9:7931`)
- [x] Deputado estadual — overview — frame `9:9220` (section `1:6`) — não afetado
- [x] Deputado estadual — gastos-equipe — frame `9:10469` (section `1:6`) — não afetado
- [x] Deputado estadual — atuacao-parlamentar — frame `12:10493` (section `1:6`) — **afetado, corrigido** (substituiu `9:11184`)
- [x] Deputado estadual — carreira-politica — frame `9:11917` (section `1:6`) — não afetado
- [x] Partido (PL) — frame `12:11393` (section `1:5`) — **afetado, corrigido** (substituiu `9:12605`)
- [x] Tribunal (STF) — frame `9:14292` (section `1:8`) — não afetado — conferido por screenshot
- [x] Fornecedor — frame `9:15447` (section `1:11`) — não afetado (confirmado por byte-diff)

### Lote 4 — Painéis temáticos de território (concluído, exceto placeholder)
Amostra: Estado SP, Município São Paulo (ibge 3550308), Executivo Federal (Brasil).

- [x] `/estados/sp/educacao` — frame `16:2` (section `1:9`) — conferido por screenshot (frame alto, revisado em escala reduzida)
- [x] `/estados/sp/saude` — frame `16:4972` (section `1:9`)
- [x] `/estados/sp/seguranca` — frame `16:7153` (section `1:9`)
- [x] `/estados/sp/bem-estar` — frame `16:12544` (section `1:9`)
- [x] `/estados/sp/financas` — frame `16:15323` (section `1:9`)
- [x] `/estados/sp/infraestrutura` — frame `16:18470` (section `1:9`)
- [x] `/estados/sp/atlas` — frame `16:26536` (section `1:9`)
- [x] `/estados/sp/representacao` — frame `16:28482` (section `1:9`) — conferido por screenshot
- [x] `/municipios/3550308/educacao` — frame `16:29083` (section `1:10`)
- [x] `/municipios/3550308/saude` — frame `16:34221` (section `1:10`)
- [x] `/municipios/3550308/seguranca` — frame `16:36415` (section `1:10`)
- [x] `/municipios/3550308/bem-estar` — frame `16:41532` (section `1:10`)
- [x] `/municipios/3550308/financas` — frame `16:44686` (section `1:10`)
- [x] `/municipios/3550308/infraestrutura` — frame `16:47817` (section `1:10`)
- [x] `/executivo/federal` — frame `16:55029` (section `1:7`) — conferido por screenshot
- [x] `/executivo/federal/educacao` — frame `16:56272` (section `1:7`)
- [x] `/executivo/federal/saude` — frame `16:58101` (section `1:7`)
- [x] `/executivo/federal/seguranca` — frame `16:59181` (section `1:7`)
- [x] `/executivo/federal/bem-estar` — frame `16:61601` (section `1:7`)
- [x] `/executivo/federal/financas` — frame `16:62893` (section `1:7`)
- [x] `/executivo/federal/infraestrutura` — frame `16:66510` (section `1:7`)
- [ ] Placeholder "tema não publicado" (`[uf]/[tema]` ou `[ibge]/[tema]`) — **não capturável no momento**: todos os 6 temas em `THEMES` (código-fonte) estão com `ready: true`; a rota catch-all `[tema]` só resolve pra um placeholder quando existe uma entrada com `ready: false`, o que não é o caso hoje. Testado (`/estados/sp/cultura`): cai no not-found genérico, não no placeholder. Revisitar se algum tema for despublicado no futuro.

### Lote 5 — Exploradores analíticos e detalhes dinâmicos (concluído)
Amostras: proposição PL 1893/2026 (Câmara, id `2617268`), fornecedor radar CNPJ `02558157000162`, acórdão STF `sjur578040` (HC 278014 AgR), Ministro STF Alexandre de Moraes (matrícula `58`), precedente STJ `STJ:PRECEDENT:1601`, obra pública id `7` (SP).

Seção nova usada pela 1ª vez: `1:12` "Exploradores analíticos" (estava vazia/placeholder) — ficou com as páginas de busca/comparação cross-domain (explorar, radar, rede, comparar). Detalhes dinâmicos individuais (proposição, acórdão, ministro, precedente) foram colocados no domínio de conteúdo correspondente (Legislativo/Judiciário), não em "Exploradores", para manter esses domínios completos. A obra pública foi colocada em `1:13` "Outros módulos" por ser uma rota global, não aninhada em território (conforme comentário no próprio código-fonte).

- [x] `/legislativo/proposicoes/explorar` — frame `18:2` (section `1:12`) — conferido por screenshot
- [x] `/legislativo/proposicoes/camara/2617268` — frame `18:8861` (section `1:5`)
- [x] `/legislativo/fornecedores/explorar` — frame `18:1095` (section `1:12`)
- [x] `/legislativo/fornecedores/radar` — frame `18:2831` (section `1:12`)
- [x] `/legislativo/fornecedores/radar/02558157000162` — frame `18:3928` (section `1:12`)
- [x] `/legislativo/fornecedores-parlamentares/rede` — frame `18:6504` (section `1:12`)
- [x] `/judiciario/comparar` — frame `18:7064` (section `1:12`)
- [x] `/judiciario/stf/jurisprudencia` — frame `18:9519` (section `1:8`) — conferido por screenshot
- [x] `/judiciario/stf/jurisprudencia/acordao/sjur578040` — frame `18:10772` (section `1:8`)
- [x] `/judiciario/stf/remuneracao` — frame `18:11369` (section `1:8`)
- [x] `/judiciario/stf/remuneracao/58` — frame `18:12469` (section `1:8`)
- [x] `/judiciario/stj/precedentes` — frame `18:13259` (section `1:8`)
- [x] `/judiciario/stj/precedentes/STJ:PRECEDENT:1601` — frame `18:14112` (section `1:8`)
- [x] `/obras/7` — frame `18:14783` (section `1:13`) — conferido por screenshot
- [x] `/comparar` — frame `18:8228` (section `1:12`)

### Lote 6 — Institucionais fora da nav (concluído)
- [x] `/investigar` — frame `20:2` (section `1:13`)
- [x] `/quem-me-representa` — frame `20:690` (section `1:13`)
- [x] `/metodologia` — frame `20:1637` (section `1:13`)
- [x] `/design-system` — frame `20:2404` (section `1:13`) — conferido por screenshot

### Lote 7 — Estados/interações (concluído, exceto loading)
Capturado na página `1:3` ("Componentes & Estados"), sections `1:16`–`1:18` (todas vazias até agora, 1ª vez usadas). Método novo: `snapshot.mjs` ganhou um 6º argumento opcional `interaction` (`nav-legislativo` | `nav-judiciario` | `mobile-menu` | `search:<query>` | `loading`) — detalhe completo em `CAPTURE_METHOD.md`.

- [x] Dropdown nav "Legislativo" aberto — frame `23:2` (section `1:16`) — conferido por screenshot
- [x] Dropdown nav "Judiciário" aberto — frame `23:1902` (section `1:16`) — conferido por screenshot
- [x] Menu mobile `<details>` aberto — frame `23:3796` (section `1:16`) — capturado com `<details open>` de verdade, **mas visualmente idêntico à home normal**: o elemento é `xl:hidden` e o `html_to_figma` sempre relayouta em largura desktop (mesma limitação do Lote 8), então o menu aberto fica oculto no resultado. Documentado como limitação, não como falha de captura.
- [x] Busca global com resultados — frame `23:5685` (section `1:17`) — conferido por screenshot: diálogo aberto, query "senado", 2 resultados
- [x] Estado not-found / error — frame `23:7664` (section `1:18`) — amostra `/legislativo/senadores/999999999`
- [ ] Estado de loading (1 amostra) — **não capturável de forma confiável**: tentado com `interaction=loading` (navega com `waitUntil:'commit'`, sem esperar a resposta terminar, pra tentar flagrar o fallback do `loading.tsx` antes do streaming SSR substituir pelo conteúdo real). Resultado: o Postgres local responde rápido o bastante que a janela do fallback é sub-150ms e não dá pra capturar via timing de navegação sem lançar mão de throttling artificial do servidor/banco (fora de escopo — arriscaria perturbar a sessão de dev ativa do usuário). Ver `CAPTURE_METHOD.md` para detalhe da tentativa.

### Lote 8 — Responsivo (Fase 5, após desktop completo)
- [ ] **Resolver antes de capturar qualquer item deste lote**: `html_to_figma` ignora o viewport de captura (ver `CAPTURE_METHOD.md`) — precisa de uma abordagem que "congele" o estado responsivo no HTML antes do envio (provável candidato: inlinear `getComputedStyle()` por elemento no `snapshot.mjs`, em vez de confiar na cascata `@media` sendo respeitada pelo motor do `html_to_figma`).
- [ ] Tablet 768px — hubs principais
- [ ] Mobile 390px — hubs principais (inclui refazer a home mobile)

### Admin (bloqueio documentado)
- [ ] `/admin/**` — requer credencial de teste; sem acesso definido nesta sessão.

## Itens em aberto do inventário (ver §11 do ROUTE_INVENTORY.md) — resolvidos nesta sessão
- [x] Duplicidade `/proposicoes/explorar` vs `/legislativo/proposicoes/explorar`: **não é duplicidade** — `/proposicoes/explorar` é um redirect 307 puro pra `/legislativo/proposicoes/explorar` (confirmado via `curl -D -`). Só a rota canônica precisa de captura (já feita, Lote 5).
- [x] `/parlamentares/[source]/[id]` legado: **ainda ativo**, também como redirect 308 puro (ex. `/parlamentares/senado/4639` → `/legislativo/senadores/4639`, confirmado via `curl -D -`). Idem, sem página própria pra capturar.
- [x] Entidades representativas usadas nesta sessão (escolhidas ad hoc, registradas aqui como lista final): Senador Beto Faro (PT-PA, id `4639`); Deputado Federal id `121948` (Adriano do Baldy); Deputado Estadual SP/ALESP id `1139`; Partido `PL`; Tribunal `JUD:TRIBUNAL:STF`; Fornecedor CNPJ `00097626000400`; Estado `SP`; Município São Paulo (ibge `3550308`); Governo Federal/Brasil (Executivo); Proposição PL 1893/2026 (Câmara, id `2617268`); acórdão STF `sjur578040`; Ministro STF Alexandre de Moraes (matrícula `58`); precedente STJ `STJ:PRECEDENT:1601`; obra pública id `7` (SP).
