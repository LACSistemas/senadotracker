# Contexto para brainstorm: produtos para a Amunes (Associação dos Municípios do Espírito Santo)

## O que é a Cívica

A Cívica é uma plataforma de transparência e dados públicos (civicatracker — nome de trabalho
"senadotracker") que coleta, trata e publica dados oficiais sobre os três poderes no Brasil, nos
níveis federal, estadual e municipal. Tudo é dado público oficial (fontes como Siconfi/Tesouro
Nacional, PNCP, Censo Escolar/INEP, DataSUS, SICONV/Transferegov, TSE, portais de transparência de
tribunais, Senado/Câmara/Assembleias Legislativas), tratado, cruzado e apresentado de forma legível
para quem não é especialista — com metodologia, fonte e período sempre visíveis.

## O que já existe hoje (nível estado e município — o relevante para a Amunes)

### Por estado (`/estados/{uf}`, qualquer UF, incluindo ES)
- **Atlas/visão geral**: mapa e indicadores-chave do estado.
- **Saúde**: cobertura, estabelecimentos, indicadores por município do estado.
- **Educação**: matrícula, infraestrutura escolar, aprendizagem (Ideb/Saeb/fluxo), docentes.
- **Segurança pública**: indicadores de criminalidade por UF.
- **Infraestrutura**: obras públicas (federais/estaduais) em andamento/paradas, com valor e status.
- **Finanças**: receita e despesa do governo estadual (Siconfi/DCA), série histórica.
- **Bem-estar**: CadÚnico, Bolsa Família, BPC e outros indicadores sociais.
- **Representação**: deputados estaduais, composição partidária da Assembleia Legislativa (ALES no
  caso do ES), proposições.

### Por município (`/municipios/{ibge}`, qualquer um dos ~5.570 municípios, incluindo os 78 do ES)
- **Saúde, Educação, Segurança, Infraestrutura (+ obras), Finanças, Bem-estar**: mesmos eixos do
  estado, mas no recorte municipal — ou seja, dá para comparar os 78 municípios do ES entre si em
  todos esses eixos.

### Legislativo (nacional)
- Senado e Câmara: composição partidária, participação em votações, proposições apresentadas,
  fornecedores/contratos.
- **PIX/emendas parlamentares**: rastreamento de quais parlamentares destinaram recursos (emendas)
  para qual município — já existe o modelo de dados e componente de perfil (`pix-profile-model`,
  `pix-profile-section`), hoje exposto no perfil de cada parlamentar.
- Assembleias Legislativas estaduais agregadas (composição, votação, proposições) — ver `/legislativo`
  seção "O Congresso em ação" (Senado/Câmara/Assembleias).

### Judiciário
- STF (temas, jurisprudência, remuneração de ministros), STJ (precedentes).
- **27 Tribunais de Justiça estaduais com finanças e pessoal já coletados e publicados**, incluindo o
  **TJES (Tribunal de Justiça do Espírito Santo)** — orçamento, folha, quadro de pessoal.

### Contratos e compras públicas
- Dados do **PNCP** (Portal Nacional de Contratações Públicas) já integrados em várias frentes
  (educação, segurança, judiciário) — ou seja, já existe pipeline de ingestão/normalização de
  contratos públicos por órgão/ano/fornecedor, reaproveitável para qualquer recorte municipal.

### Ferramentas transversais já construídas
- `/comparar`: comparador de parlamentares/território.
- `/judiciario/comparar`: comparador de tribunais.
- Busca global, mapas coropléticos por UF/município, gráficos de série histórica, rankings com
  "ver mais" paginado, narrativas textuais geradas a partir de regra determinística sobre os próprios
  dados (nunca por IA generativa) — ou seja, já existe o padrão de "achar automaticamente o fato
  mais notável numa série de números e virar frase", usado em vários módulos.

## O gatilho desta pesquisa

Conversei com um assessor parlamentar que sugeriu que a **Amunes (Associação dos Municípios do
Espírito Santo)** pode ter interesse comercial/institucional na Cívica. A Amunes representa os 78
municípios do ES, faz advocacy perante o governo estadual e a bancada federal/estadual, oferece
assessoria técnica/jurídica aos municípios associados e articula ações coletivas entre eles (ex.
compras compartilhadas).

Já existe um primeiro brainstorm interno (não incluído aqui) cobrindo ideias óbvias de reempacotamento
do que já existe (dashboard white-label por município, boletins periódicos, ranking de gestão,
"quem ajudou meu município" via PIX/emendas, painel institucional pra diretoria da Amunes
acompanhando TJES/ALES). O objetivo agora é ir além desse primeiro nível.

## O que eu quero de você

Quero sugestões de **produtos ou serviços para vender à Amunes** (ou, por meio dela, aos seus 78
municípios associados), pensando em nível bem alto (visão de produto/negócio, não especificação
técnica). Duas restrições importantes:

1. **Tangenciar o que já existe** sempre que possível — ou seja, priorize ideias que consigam
   reaproveitar a infraestrutura de dados, pipelines e padrões de UI já descritos acima, para reduzir
   o trabalho de construção. Uma ideia que exige captar uma fonte de dado totalmente nova só vale a
   pena se o valor para a Amunes for claramente maior do que o custo extra de construção — sinalize
   quando for esse o caso.
2. Pense em quem decide a compra (diretoria da Amunes, não o cidadão final) e no que resolve uma dor
   real de gestão municipal ou de advocacy institucional — não apenas "mais um dashboard bonito".

Pode organizar por categoria (ex. benefício para associados, inteligência institucional para a
própria Amunes, capacitação/consultoria, dado como serviço/API) e, para cada ideia, dizer em uma
frase por que ela é vendável e o que ela reaproveita do que já existe.
