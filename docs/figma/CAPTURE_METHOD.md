# Metodologia de captura — Figma Design Master V1

Este arquivo estava referenciado em `CAPTURE_PROGRESS.md` desde o "Lote 1" mas nunca tinha sido criado de fato nas sessões anteriores — provavelmente parte do motivo de elas perderem contexto. Criado numa sessão anterior, documentando o método já em uso (validado em 6 capturas: homepage, 4 hubs, senadores, deputados) no arquivo antigo.

## ⚠️ Troca de arquivo E de método (sessão atual) — ESTA SEÇÃO SUBSTITUI O MÉTODO ABAIXO

O arquivo Figma alvo mudou: a conta MCP autenticada nesta sessão (`fabiola.aurich@edu.ufes.br`, tier student) não tinha nenhum acesso ao arquivo antigo (`P0BhqjDXaMfmkddZwG00O1`) — nem leitura, então não deu pra copiar. Foi criado um arquivo novo e equivalente nessa conta: **`E6OjTmDDiy0wqOoQBQ8ltp`** ("Design Master — V1"), com a mesma estrutura de 3 páginas × sections (ver `CAPTURE_MANIFEST.json` para os IDs atuais).

**Além disso, a ferramenta `generate_figma_design` (base de todo o método documentado logo abaixo — hash URL + script injetado + poll) não existe nesta conta/servidor Figma MCP.** Confirmado via `ToolSearch`: só está disponível `html_to_figma`, que funciona de um jeito fundamentalmente diferente — recebe um documento HTML **autocontido** (sem JS, sem fetch de recursos externos) e o converte em layers Figma. O método abaixo (seções "Passo a passo de uma captura" em diante) é **histórico**, válido só para uma conta com `generate_figma_design`. O método atual, validado nesta sessão (captura da Homepage, frame `2:2`, fidelidade visual muito boa — melhor até que o método antigo, que rendeu só 762px de largura real; este rendeu 1280px corretos), é:

### Método atual: Playwright → HTML autocontido → `html_to_figma`

1. **Confirmar dev server rodando** (mesmo de sempre): `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/<rota>` → 200.
2. **Gerar o snapshot autocontido** com o script `docs/figma/snapshot.mjs` (usa Playwright + Chromium, já instalados no monorepo — não precisa de nova dependência). Ele abre a rota num Chromium headless real, espera hidratar, e serializa o DOM final com todo o CSS agregado num único `<style>` e toda imagem (`<img>` e `url()` de CSS com extensão de imagem) convertida para `data:` URI — exatamente o que `html_to_figma` exige, já que ele **não busca nenhum recurso externo**.
   ```bash
   node docs/figma/snapshot.mjs "http://127.0.0.1:3000/<rota>" "<scratchpad>/<nome>.html" <width> <height>
   ```
   `<width>`/`<height>` default pra 1440×900 (desktop); usar 768×1024 (tablet) ou 390×844 (mobile) pros outros breakpoints. A largura final renderizada no Figma pode ficar menor que o viewport se a página tiver um container com `max-width` (ex.: Homepage pediu 1440 e rendeu 1280 — correto, é o max-width real do layout, não um bug).
   - Limitações conhecidas (aceitas, não bloqueiam a captura): imagens de domínio cruzado sem CORS liberado podem não inlinear (ficam com a URL original, que o Figma não busca — aparecem ausentes); fontes customizadas via `@font-face`/`url()` não são inlineadas de propósito (o Figma substitui pelo nome da família mesmo, igual já acontecia no método antigo com Inter).
   - **⚠️ Limitação séria confirmada: `html_to_figma` IGNORA o viewport usado na captura (390/768/1440 passados ao `snapshot.mjs`).** Testado com `/` em 390×844 (mobile): o frame resultante saiu **pixel-idêntico ao capturado em 1440×900** (mesma largura 1280px, mesmo layout desktop completo, menu horizontal etc.) — ou seja, `html_to_figma` faz sua própria relayout interna num viewport fixo (aparenta ser ≥1024px, não documentado) e ignora que o DOM/CSS que recebeu foi originalmente renderizado pelo Playwright num viewport menor. Como o Tailwind esconde/mostra elementos por `@media` (não por JS condicional), o HTML final enviado contém as duas variantes e o motor do `html_to_figma` sempre resolve pela variante desktop. **Consequência prática: não tentar Lote 8 (Responsivo) com o método atual sem resolver isso antes** — provavelmente vai exigir "congelar" o estado responsivo manualmente no HTML antes de enviar (ex.: inlinear o resultado de `getComputedStyle()` por elemento, sobrescrevendo a cascata de `@media`, em vez de confiar que `html_to_figma` vai respeitar breakpoints). Não investigado a fundo ainda — ver `CAPTURE_PROGRESS.md`, Lote 8, quando chegar a vez. Por ora, **só capturar desktop** (Lotes 1–7); a home mobile que existia no arquivo antigo não foi recriada aqui por causa disso (removida depois de confirmado o problema).
2.5. **⚠️ Bug confirmado: páginas de perfil (senador/deputado/partido) podem renderizar com um vão vazio grande, mesmo com o scroll-through do `snapshot.mjs` em dia.** Descoberto na captura de `/legislativo/senadores/4639` (overview): a página renderizava com um espaço em branco enorme entre a barra de abas e a tabela "Ano a ano" no fim. Investigado e descartado `<canvas>` como causa (nenhum na página). Causa real: seções reveladas por `IntersectionObserver` no scroll (animação de entrada tipo fade/slide-in) — o conteúdo tem a altura reservada no layout, mas fica com opacidade/visibilidade zero até o observer disparar, o que nunca acontece numa captura sem scroll. **Fix aplicado em `docs/figma/snapshot.mjs`**: logo após o primeiro `waitForTimeout`, antes do `page.evaluate` de serialização, um passo que rola a página inteira em incrementos de 600px (120ms de delay entre cada), volta pro topo (`scrollTo(0,0)`) e espera mais 800ms pra animações assentarem:
   ```js
   await page.evaluate(async () => {
     const distance = 600, delay = 120;
     let total = 0;
     while (total < document.body.scrollHeight) {
       window.scrollBy(0, distance);
       total += distance;
       await new Promise((r) => setTimeout(r, delay));
     }
     window.scrollTo(0, 0);
   });
   await page.waitForTimeout(800);
   ```
   **Escopo do bug, confirmado por byte-diff** (`cmp -l` entre a captura com e sem esse fix, mesma rota): afeta especificamente páginas de perfil de parlamentar/partido com animação de entrada nas seções — confirmado em senador-overview, as 4 abas de deputado federal, a aba atuacao-parlamentar de deputado estadual, e partido-detalhe. **Não afeta** hubs de alto nível (`/executivo`, `/judiciario`, `/estados`, `/municipios`), `/legislativo/rankings`, nem as outras abas de deputado estadual/senador, nem fornecedor-detalhe (testados e confirmados sem diferença byte-a-byte). **Prática recomendada**: com o fix já embutido no `snapshot.mjs`, toda captura nova já sai correta; só é preciso reconferir capturas feitas *antes* deste fix ser adicionado — testar por byte-diff contra uma recaptura é mais barato que recapturar tudo às cegas, já que o bug não é universal.
3. **Gerar um `promptId`** novo (`node -e "console.log(require('crypto').randomUUID())"`).
4. **Chamar `html_to_figma`** com `fileKey` + `sessionId` + `promptId` + `nodeId` = a section de destino (ex. `1:4` Homepage) → retorna `submitUrl` (URL de upload de uso único, expira em 1h).
5. **Fazer o POST do HTML** pro `submitUrl`:
   ```bash
   curl -f -s -X POST "<submitUrl>" -H "Content-Type: text/html" --data-binary @"<scratchpad>/<nome>.html"
   ```
   Resposta: `{"success":true,"fileUrl":"...","nodeIds":["X:Y"]}` — `nodeIds[0]` é o frame novo.
   - Se vier `html_to_figma_rate_limited`: seguir as instruções de retry da própria resposta (não documentado ainda quanto tempo esperar — tratar com a mesma cautela do rate limit do plano Starter: parar, persistir estado, não insistir na mesma sessão).
6. **Atenção, igual no método antigo: passar `nodeId` da section NÃO garante reparent.** Em 100% dos casos testados até agora (1/1), o frame novo ficou **solto na página**, encostado do lado da section de destino (não dentro dela). **Sempre reparentar manualmente** via `use_figma`:
   ```js
   const page = await figma.getNodeByIdAsync('0:1'); // page da section
   await figma.setCurrentPageAsync(page);
   const section = await figma.getNodeByIdAsync('<sectionId>');
   const frame = await figma.getNodeByIdAsync('<nodeIds[0] do passo 5>');
   section.appendChild(frame);
   frame.x = 0;
   frame.y = /* y do frame anterior na mesma section + altura + 200, ou 200 se for o primeiro */;
   section.resize(Math.max(section.width, frame.width + 80), frame.y + frame.height + 200);
   return { sectionId: section.id, frameId: frame.id, x: frame.x, y: frame.y, w: frame.width, h: frame.height };
   ```
7. **Conferir visualmente**: `get_screenshot` do frame novo (`maxDimension` alto o bastante, ex. 1400), baixar com `curl` e olhar antes de seguir — comparar com a rota real em `http://127.0.0.1:3000/<rota>`.
8. **Atualizar os 3 docs de progresso na hora** (mesma disciplina de sempre): `CAPTURE_MANIFEST.json`, `CAPTURE_PROGRESS.md`, `VISUAL_QA.md`.

Limites de chamada da conta atual (tier student) para `use_figma`/`get_metadata`/`get_screenshot` ainda não foram testados a fundo nesta sessão (só o rate limit específico de `html_to_figma`, mencionado no passo 5, está documentado pela própria ferramenta). Por precaução, manter a mesma disciplina de economia de chamadas que valia para o plano Starter do arquivo antigo — ver regras abaixo, ainda válidas:

## ⚠️ Antes de tudo: rate limit (precaução, limites da conta atual não confirmados)

O Figma MCP no plano Starter (arquivo antigo) tinha um **limite de chamadas de ferramenta** agregado (não documentado publicamente quanto nem a janela de reset). Ao bater nele, qualquer chamada (`use_figma`, `generate_figma_design`, `get_metadata` etc.) retornava:

```
You've reached the Figma MCP tool call limit on the Starter plan. Upgrade your plan for more tool calls: ...
```

Isso é quase certamente a causa real das sessões anteriores "caírem no meio da tarefa" — não um crash, um erro de rate limit que interrompe o fluxo. Regras para não desperdiçar cota:

- **Nunca** chamar `get_metadata` sem `nodeId` específico, ou com `nodeId` de uma page inteira — o retorno pode passar de 3 milhões de caracteres e estoura o limite de tokens da própria resposta (visto nesta sessão), além de gastar cota à toa. Sempre mirar o node mais específico possível (ex. a section ou o frame, nunca a page).
- Agrupar o máximo de trabalho num único `use_figma` por vez, em vez de várias chamadas pequenas.
- Evitar `create_session` repetido sem necessidade — uma vez por sessão/tarefa basta, reusar o `sessionId`.
- Se uma chamada falhar com esse erro: **parar imediatamente e persistir o estado em disco** (este diretório `docs/figma/`) antes de tentar qualquer outra chamada Figma. Não insistir tentando de novo na mesma sessão — a cota não parece liberar na hora.

## Passo a passo de uma captura

1. **Confirmar dev server rodando**: `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3000/<rota>` deve responder 200. O projeto já roda `npm run dev` tipicamente via `npm run dev --workspace=@senadotracker/web` (Next.js/Turbopack em `apps/web`, porta 3000, hostname `127.0.0.1`). Não subir um segundo servidor se um já estiver de pé (checar processos node antes).
2. **Chamar `create_session`** uma vez (fileKey + descrição da tarefa), guardar o `sessionId`.
3. **Chamar `generate_figma_design`** com `fileKey` + `nodeId` = o id da **section** de destino no Figma (ex. `9:5` para Legislativo) + `sessionId` + um `promptId` (UUID novo por prompt do usuário, reaproveitado entre chamadas da mesma tarefa). Isso retorna um `captureId` e as instruções de hash URL.
   - **Atenção**: passar `nodeId` da section NÃO garante que o frame capturado vire filho dela — em pelo menos 1 caso (`/legislativo/proposicoes`, frame `35:2`) o frame ficou solto na page, longe de tudo (x=26436). **Sempre conferir depois** (passo 6) se o frame novo está de fato dentro da section esperada; se não estiver, reparentar manualmente via `use_figma` (`section.appendChild(frame)`).
4. **Montar a hash URL** e abrir num browser que execute JS de verdade. Este ambiente (Windows, sessão não-interativa) **não tem desktop interativo** — o comando `start`/`open` não abre um navegador visível. Usar Chrome headless em background:
   ```bash
   PROFILE_DIR="<scratchpad>/figma-capture-profile-$(date +%s)"
   URL='http://127.0.0.1:3000/<rota>#figmacapture=<captureId>&figmaendpoint=<endpoint-urlencoded>&figmadelay=1000'
   "/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --no-sandbox --user-data-dir="$PROFILE_DIR" "$URL" &
   sleep 8
   ```
   - **Não usar `--virtual-time-budget`** — atrapalha o POST assíncrono que o `capture.js` faz pro endpoint do Figma (o processo fecha antes de completar o envio).
   - Usar sempre um `--user-data-dir` dedicado e **com timestamp único** (nunca reaproveitar), isolado dentro do scratchpad da sessão — nunca em `/tmp` direto nem dentro do repo.
   - `figmadelay=1000` dá 1s pra página hidratar antes de capturar; suficiente nas rotas testadas até agora (listagens simples). Páginas mais pesadas (mapas, gráficos pesados) podem precisar de mais delay — se a captura vier incompleta, subir esse valor.
5. **Fazer o poll**: chamar `generate_figma_design` de novo só com `fileKey` + `captureId` (+ `sessionId`), esperando ~5-6s entre tentativas. Status passa por `pending` → `processing` → `completed`. Não trocar de método nem gerar novo `captureId` enquanto isso — só esperar. Na prática, levou 2-3 polls (~15-20s) em todas as capturas feitas.
6. **Conferir o resultado**: pedir `get_metadata` do **node específico** (section de destino, não a page) pra confirmar que o novo frame está dentro dela e na posição certa. Convenção de posicionamento usada neste arquivo (ver próxima seção).
7. **Encerrar e limpar o Chrome headless**: nunca matar processos `chrome.exe` por nome genérico (o usuário pode ter o Chrome normal aberto com várias abas/processos). Filtrar por `CommandLine` contendo o `--user-data-dir` específico desta captura:
   ```powershell
   Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -like '*<nome-do-profile-dir>*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
   ```
   Depois apagar o `$PROFILE_DIR` (`rm -rf`).
8. **Atualizar os 3 arquivos de progresso na hora** (não deixar para o fim da sessão — é o que se perde quando a sessão para sem aviso):
   - `CAPTURE_MANIFEST.json` → novo item em `captures[]` com `nodeId`, `sectionId`, `status`, `capturedAt`, `captureId`.
   - `CAPTURE_PROGRESS.md` → marcar o item do lote correspondente.
   - `VISUAL_QA.md` → uma linha com o resultado da checagem visual (comparar com `http://127.0.0.1:3000/<rota>` real: tipografia, cores, espaçamento, bordas, sombras, alinhamento, imagens, gráficos, mapas, conteúdo abaixo da dobra).

## Convenção de posicionamento dentro de cada section

Dentro de cada `SECTION` (uma por domínio, ex. `9:5` Legislativo), os frames capturados ficam **empilhados verticalmente em x=0**, com **200px de gap vertical** entre o fim de um e o início do próximo:

```
frame[0]: x=0, y=200
frame[1]: x=0, y = frame[0].y + frame[0].height + 200
frame[2]: x=0, y = frame[1].y + frame[1].height + 200
...
```

Exemplo real, do arquivo antigo (section `9:5` Legislativo, IDs não existem mais no arquivo atual — mantido só como ilustração da convenção): `27:2` (Senadores) em y=200, altura 11057 → termina em 11257; `30:2` (Deputados) em y=11457 (gap de 200), altura 11163 → termina em 22620; o próximo frame deve ir em y=22820.

No arquivo atual (`E6OjTmDDiy0wqOoQBQ8ltp`), cada section começa em 900x400 (placeholder) lado a lado em x (gap 4000) na própria página — a convenção de empilhamento acima vale para os frames *dentro* de cada section, relativa ao x=0/y=0 da própria section.

A largura dos frames capturados costuma ficar em **762px** (não os 1440px de `resolutions.desktop` no manifest — é a largura real renderizada pelo Chrome headless nesse setup; aceitar como está, consistente com o resto do arquivo).

## Capturando estados de interação (Lote 7): `snapshot.mjs` com argumento `interaction`

`docs/figma/snapshot.mjs` ganhou um 6º argumento CLI opcional, `interaction`, pra forçar um estado de UI específico no DOM **antes** de serializar — necessário porque `html_to_figma` recebe HTML estático sem JS, então qualquer estado que dependa de `:hover`, clique ou debounce precisa ser "congelado" no próprio HTML antes do envio:

```bash
node docs/figma/snapshot.mjs <url> <outPath> [width] [height] [interaction] [arg extra]
```

Valores aceitos:
- **`nav-legislativo` / `nav-judiciario`**: o dropdown de navegação desktop é CSS puro (`group-hover`/`group-focus-within` do Tailwind) — não sobrevive à serialização estática porque não há `:hover` real num documento sem JS. Fix: localizar o painel (`div` irmão do link do item de menu) via `page.evaluate` e forçar `style.visibility='visible'`, `style.opacity='1'`, `style.transform='none'` diretamente nele, antes de serializar. Como são estilos inline, vencem a cascata CSS independente de hover.
- **`mobile-menu`**: o menu mobile é um `<details>`/`<summary>` nativo — basta `details.setAttribute('open', '')` via `page.evaluate` (atributo HTML real, sobrevive à serialização, diferente do caso CSS acima). Usar viewport estreito (ex. 390×844) pra consistência, embora **isso não resolva** a limitação de viewport do `html_to_figma` (ver abaixo).
- **`search:<query>`**: clica no botão de busca (`button[aria-label^="Buscar"]`, seletor que bate só na variante do header, não na variante hero que não tem `aria-label`), preenche o `<dialog>` aberto (`dialog[open] input[aria-label^="Buscar"]`) com `<query>`, espera ~1.2s pro debounce/fetch dos resultados resolver. O atributo `open` do `<dialog>` nativo (setado por `showModal()`) sobrevive à serialização igual o `<details>`.
- **`loading`**: tentativa de flagrar o fallback do `loading.tsx` — navega com `waitUntil:'commit'` (não espera a resposta terminar) e serializa quase imediatamente, numa corrida contra o streaming SSR do React/Next trocar o fallback pelo conteúdo real **dentro da mesma resposta HTTP**. **Não funcionou de forma confiável nesta sessão**: com Postgres local rápido, a janela do fallback ficou sub-150ms — capturas tentadas voltaram ou com `document.documentElement` ainda nulo (commit cedo demais) ou já com o conteúdo final (commit tarde demais). Não investigado further: exigiria throttling artificial do servidor/banco pra alargar a janela, o que arriscaria perturbar a sessão de dev ativa do usuário — fora de escopo. Documentado como pendência em `CAPTURE_PROGRESS.md`, Lote 7.
- Quando `interaction` não é passado (ou é `loading`), o passo de scroll-through (ver seção anterior) continua rodando normalmente; para os outros 4 valores, ele também roda (inofensivo — os estilos inline/atributos forçados não são afetados por scroll).

**⚠️ Corolário da limitação de viewport já documentada**: a captura `mobile-menu` tecnicamente forçou o `<details open>` de verdade (confirmado no HTML gerado), mas como esse elemento tem a classe `xl:hidden` e o `html_to_figma` sempre relayouta em largura desktop (≥1024px, documentado acima), o menu aberto fica **oculto** no resultado final — o frame sai visualmente idêntico à home normal. Não há como contornar isso sem resolver primeiro a limitação geral de viewport (mesma dependência do Lote 8).

## Decisão de projeto: raw frames, não componentes do design system

Capturas feitas só com `generate_figma_design` → frames "crus" (texto/retângulos soltos, não instâncias de componente). Decisão registrada em `VISUAL_QA.md` (Lote 1): servem como referência de layout pixel-perfect; refinar com componentes do design system (via `use_figma` + `search_design_system`) fica para uma passada posterior **se solicitado** — não fazer isso por iniciativa própria durante a captura em massa.

## Pendências conhecidas

- Nenhum arquivo de fontes customizadas foi necessário até agora (Inter padrão do sistema, parece resolver sem setup extra).
- Arquivo antigo (`P0BhqjDXaMfmkddZwG00O1`) abandonado por falta de acesso da conta atual — ver `CAPTURE_PROGRESS.md`, seção "Troca de arquivo". Todas as 9 capturas feitas lá precisam ser refeitas no arquivo atual; nenhuma pendência de reparent carrega para o arquivo novo (começa limpo).
