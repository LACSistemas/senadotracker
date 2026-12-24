# Inventário de rotas e templates — Cívica (apps/web)

Levantamento feito lendo `apps/web/app/**/page.tsx` (89 arquivos), `loading.tsx`/`error.tsx`/`not-found.tsx`, e os componentes de navegação/abas (`app-header.tsx`, `bottom-nav.tsx`, `profile-tabs-shell.tsx`, `profile/tabs-identity-nav.tsx`, `state-profile-ui.tsx`). Fonte de verdade: código, não a navbar (há rotas existentes que não aparecem em nenhum menu — marcadas abaixo como "fora da nav").

Legenda de status de captura: `[ ]` pendente · `[~]` em andamento · `[x]` capturado (ver CAPTURE_MANIFEST.json para o nodeId).

---

## 0. Já capturado (sessão anterior, aprovado)

- `[x]` `/` — Homepage — desktop 1440×900 — frame `1:2` no arquivo `P0BhqjDXaMfmkddZwG00O1`
- `[x]` `/` — Homepage — mobile ~390 (render real ~504px) — frame `2:2`

## 1. Navegação global (presente em toda página)

- `AppHeader` (`components/app-header.tsx`): logo, nav desktop (`xl:` breakpoint) com dropdown hover em **Legislativo** (5 sublinks) e **Judiciário** (2 sublinks), busca global (`GlobalSearch`), toggle de tradução, CTA "Explorar", menu mobile via `<details>/<summary>` nativo (não é um Dialog JS).
  - Estados a capturar: nav padrão; dropdown "Legislativo" aberto; dropdown "Judiciário" aberto; menu mobile `<details>` aberto (xl: fechado).
- `BottomNav` (`components/bottom-nav.tsx`): 5 itens fixos mobile (`md:hidden`) — Início, Legislativo, Executivo, Judiciário, Estados.
- `GlobalSearch` (`components/global-search.tsx`): usa padrão modal/dialog — capturar estado aberto com resultados.
- `error.tsx`, `global-error.tsx`, `not-found.tsx` (raiz): estados de erro globais.

## 2. Homepage e institucionais (fora de domínio)

| Rota | Tipo | Notas |
|---|---|---|
| `/` | estática | já capturada |
| `/comparar` | estática | comparador de entidades (provável estado "vazio" + estado "com seleção") |
| `/investigar` | estática | fora da nav principal |
| `/quem-me-representa` | estática | fora da nav principal |
| `/metodologia` | estática | fora da nav principal |
| `/design-system` | estática | página interna de referência de componentes/tokens — útil como página "Components" no Figma |
| `/proposicoes/explorar` | estática | explorador fora do namespace `/legislativo` — checar se é redirect/alias de `/legislativo/proposicoes/explorar` |

## 3. Legislativo

| Rota | Tipo | Notas |
|---|---|---|
| `/legislativo` | estática | hub do módulo |
| `/legislativo/parlamentares` | estática | fora da nav principal |
| `/legislativo/senadores` | estática | listagem |
| `/legislativo/senadores/[id]` | dinâmica | perfil — **4 abas** via `ProfileTabsShell` (ver §7) |
| `/legislativo/senadores/[id]/loading.tsx` | — | estado de loading do perfil |
| `/legislativo/deputados` | estática | listagem |
| `/legislativo/deputados/[id]` | dinâmica | perfil — 4 abas |
| `/legislativo/deputados/[id]/loading.tsx` | — | loading |
| `/legislativo/deputados/[id]/{gastos-equipe,atuacao-parlamentar,carreira-politica}` | dinâmica | rotas próprias de cada aba (deep-link) — mesma UI das abas, não precisam de captura extra além das 4 abas já previstas |
| `/legislativo/estaduais` | estática | hub das assembleias estaduais |
| `/legislativo/estaduais/[house]/deputados` | dinâmica | listagem por casa (ex.: `alesp`) |
| `/legislativo/estaduais/[house]/deputados/[id]` | dinâmica | perfil estadual — 4 abas (mesmo padrão) |
| `/legislativo/estaduais/[house]/deputados/[id]/{gastos-equipe,atuacao-parlamentar,carreira-politica}` | dinâmica | deep-links das abas |
| `/legislativo/estaduais/[house]/proposicoes/[proposalId]` | dinâmica | detalhe de proposição estadual |
| `/legislativo/proposicoes` | estática | listagem |
| `/legislativo/proposicoes/loading.tsx` | — | loading |
| `/legislativo/proposicoes/explorar` | estática | explorador analítico (filtros, provavelmente painéis/colunas) |
| `/legislativo/proposicoes/[source]/[id]` | dinâmica | detalhe de proposição federal |
| `/legislativo/fornecedores` | estática | listagem |
| `/legislativo/fornecedores/[id]` | dinâmica | perfil de fornecedor |
| `/legislativo/fornecedores/explorar` | estática | explorador |
| `/legislativo/fornecedores/radar` | estática | hub radar |
| `/legislativo/fornecedores/radar/[documento]` | dinâmica | detalhe radar |
| `/legislativo/fornecedores-parlamentares` | estática | fora da nav principal |
| `/legislativo/fornecedores-parlamentares/parlamentar/[source]/[id]` | dinâmica | perfil cruzado fornecedor×parlamentar |
| `/legislativo/fornecedores-parlamentares/rede` | estática | provável grafo/rede — checar lib de visualização |
| `/legislativo/partidos` | estática | listagem (também no menu top-level "Partidos") |
| `/legislativo/partidos/[party]` | dinâmica | perfil de partido — **inclui** `PartyHemicycle` (hemiciclo) |
| `/legislativo/rankings` | estática | (também no menu top-level "Ranking") |
| `/legislativo/rankings/loading.tsx` | — | loading |
| `/legislativo/rankings/dimensoes` | estática | |
| `/legislativo/patrimonio` | estática | fora da nav principal |
| `/comissoes` | estática | fora do prefixo `/legislativo` mas é módulo legislativo — listagem de comissões |
| `/comissoes/[id]` | dinâmica | detalhe de comissão |
| `/comissoes/agenda` | estática | agenda/calendário de comissões |

### Legado `/parlamentares` (fora da nav, possivelmente rota antiga mantida)
| Rota | Tipo | Notas |
|---|---|---|
| `/parlamentares/[source]/[id]` | dinâmica | perfil — checar se é alias/redirect do perfil atual |
| `/parlamentares/[source]/[id]/gastos` | dinâmica | sub-rota de gastos |

## 4. Executivo

| Rota | Tipo | Notas |
|---|---|---|
| `/executivo` | estática | hub do módulo |
| `/executivo/federal` | estática | visão federal consolidada |
| `/executivo/federal/{educacao,saude,seguranca,bem-estar,financas,infraestrutura}` | estática ×6 | 6 painéis temáticos |
| `/obras/[projectId]` | dinâmica | detalhe de obra (fora do prefixo `/executivo`) |

## 5. Judiciário

| Rota | Tipo | Notas |
|---|---|---|
| `/judiciario` | estática | hub ("Explorar" na nav) |
| `/judiciario/comparar` | estática | comparador entre tribunais |
| `/judiciario/tribunais` | estática | listagem ("Lista de tribunais" na nav) |
| `/judiciario/tribunais/loading.tsx` | — | loading |
| `/judiciario/tribunais/[id]` | dinâmica | perfil de tribunal |
| `/judiciario/temas` | estática | listagem de temas |
| `/judiciario/temas/[tema]` | dinâmica | 6 valores válidos: `TAX_EXECUTION, GENERAL_EXECUTION, CRIMINAL_EXECUTION, DOMESTIC_VIOLENCE, CRIMINAL, CONCILIATION` — template único, capturar 1 amostra + variação com `?tribunal=` (série por tribunal em vez de nacional) |
| `/judiciario/stf/jurisprudencia` | estática | |
| `/judiciario/stf/jurisprudencia/[base]/[docId]` | dinâmica | detalhe de julgado |
| `/judiciario/stf/remuneracao` | estática | |
| `/judiciario/stf/remuneracao/[matricula]` | dinâmica | perfil de remuneração individual |
| `/judiciario/stf/temas` | estática | |
| `/judiciario/stf/temas/[tema]` | dinâmica | variante STF do template de tema |
| `/judiciario/stj/precedentes` | estática | |
| `/judiciario/stj/precedentes/[id]` | dinâmica | detalhe de precedente |

## 6. Estados e Municípios (território)

Usam o mesmo "motor" (`components/territory/state-frame.tsx`, `territory-ui.tsx`, `lib/exec-territory.ts`).

| Rota | Tipo | Notas |
|---|---|---|
| `/estados` | estática | listagem/mapa |
| `/estados/[uf]` | dinâmica | overview do estado |
| `/estados/[uf]/loading.tsx` | — | loading |
| `/estados/[uf]/atlas` | dinâmica | "Atlas Vivo" — componente de mapa dedicado (`territory/atlas-vivo.tsx`) |
| `/estados/[uf]/representacao` | dinâmica | representação política do estado |
| `/estados/[uf]/{educacao,saude,seguranca,bem-estar,financas}` | dinâmica ×5 | painéis temáticos "prontos" |
| `/estados/[uf]/infraestrutura` | dinâmica | painel infraestrutura |
| `/estados/[uf]/infraestrutura/obras` | dinâmica | listagem de obras do estado |
| `/estados/[uf]/[tema]` | dinâmica (catch-all) | **placeholder "ainda não publicado"** para temas com `ready:false` em `THEMES` — capturar 1 amostra do estado vazio |
| `/municipios` | estática | listagem/busca |
| `/municipios/[ibge]` | dinâmica | overview do município |
| `/municipios/[ibge]/loading.tsx` | — | loading |
| `/municipios/[ibge]/{educacao,saude,seguranca,bem-estar,financas}` | dinâmica ×5 | painéis temáticos |
| `/municipios/[ibge]/infraestrutura` | dinâmica | painel infraestrutura |
| `/municipios/[ibge]/infraestrutura/obras` | dinâmica | listagem de obras do município |
| `/municipios/[ibge]/[tema]` | dinâmica (catch-all) | mesmo placeholder "ainda não publicado" |

## 7. Admin / Analytics (área autenticada — fora da nav pública)

| Rota | Tipo | Notas |
|---|---|---|
| `/admin` | estática | dashboard raiz |
| `/admin/login` | estática | formulário de login — capturar estado padrão + estado de erro, se existir |
| `/admin/analytics` | estática | hub de analytics |
| `/admin/analytics/{acquisition,audience,behavior,product,realtime}` | estática ×5 | 5 abas/sub-relatórios |

Requer autenticação — capturar exige sessão de admin válida; se não houver credencial de teste disponível, registrar como pendência técnica documentada (não simular dados).

## 8. Templates de abas internas (não são rotas novas, são estados visuais)

### 8.1 Perfil de parlamentar (`ProfileTabsShell`, `profile-tabs-shell.tsx`)
Aplica-se a: `/legislativo/senadores/[id]`, `/legislativo/deputados/[id]`, `/legislativo/estaduais/[house]/deputados/[id]`.
4 abas, renderizadas todas no servidor e alternadas por `data-profile-section` (sem novo fetch):
1. **Visão geral** (`overview`, raiz)
2. **Gastos e equipe** (`costs`, `/gastos-equipe`)
3. **Atuação parlamentar** (`activity`, `/atuacao-parlamentar`)
4. **Carreira política** (`career`, `/carreira-politica`)

Capturar as 4 abas para **1 senador** e **1 deputado federal** (amostra representativa); para estaduais, 1 amostra adicional só se o layout divergir visivelmente do federal.

### 8.2 Perfil de estado (`StateProfileHeader`, `state-profile-ui.tsx`)
Mesmo padrão de 4 estados: `overview | activity | costs | career` — usado em `/estados/[uf]/representacao` e correlatos.

### 8.3 `profile/tabs-identity-nav.tsx`
Nav de identidade compacta que aparece "colada" no topo ao rolar (ver `ProfileTabsShell` linha 21-31) — é um sub-estado visual do scroll, não uma rota; capturar como "estado de scroll" dentro do Lote de interações (Fase 4), não como frame extra no Lote desktop.

## 9. Padrões de modal/overlay identificados

- `GlobalSearch` (`components/global-search.tsx`) — overlay de busca com resultados.
- `components/education/education-page.tsx` e `explorer-columns.tsx` — modal/drawer dentro do explorador de educação (verificar se há rota própria ou se é só um componente usado dentro de `/estados/[uf]/educacao` e `/municipios/[ibge]/educacao`).
- Dropdowns de nav (`AppHeader`) — ver §1.
- Menu mobile `<details>` (`AppHeader`, `BottomNav` não tem overlay).

Nenhum uso de `Dialog`/`Modal`/`Drawer`/`Popover` de biblioteca de componentes foi encontrado fora desses três pontos — a maior parte das "abas" do site é implementada como troca de seção via `data-*` + CSS, não como componente de modal.

## 10. Resumo quantitativo (Fase 1)

- **Rotas estáticas**: 51
- **Rotas dinâmicas (templates)**: 38
- **Templates visualmente distintos estimados**: ~34 (várias rotas dinâmicas de 1 segmento, ex. os 5 painéis temáticos de estado/município, repetem o mesmo componente `TerritoryFrame` com dado diferente — contam como 1 template cada, não 1 por UF/município)
- **Conjuntos de abas internas identificados**: 2 (perfil parlamentar — 4 abas; perfil de estado — 4 abas)
- **Overlays/dropdowns identificados**: nav dropdown (Legislativo, Judiciário), menu mobile, busca global
- **Páginas fora de qualquer nav**: `/investigar`, `/quem-me-representa`, `/metodologia`, `/design-system`, `/legislativo/parlamentares`, `/legislativo/patrimonio`, `/legislativo/fornecedores-parlamentares`, `/parlamentares/[source]/[id]` (legado)
- **Área autenticada**: `/admin/**` (7 rotas) — captura condicionada a credencial de teste

## 11. Pendências de inventário (a resolver antes/durante a captura)

- [ ] Confirmar se `/proposicoes/explorar` e `/legislativo/proposicoes/explorar` são a mesma UI ou divergem.
- [ ] Confirmar se `/parlamentares/[source]/[id]` (legado) ainda é servido ou é redirect morto.
- [ ] Obter/definir credencial de teste para `/admin/**` ou documentar como bloqueio técnico.
- [ ] Verificar comportamento de `/legislativo/fornecedores-parlamentares/rede` (grafo) — pode exigir espera extra para renderização de canvas/SVG.
- [ ] Selecionar entidades representativas definitivas (1 UF com dado completo, 1 UF com placeholder de tema, 1 município grande, 1 município pequeno, 1 senador, 1 deputado federal, 1 deputado estadual, 1 tribunal, 1 precedente STJ, 1 julgado STF, 1 proposição federal, 1 proposição estadual, 1 fornecedor, 1 partido, 1 obra).
