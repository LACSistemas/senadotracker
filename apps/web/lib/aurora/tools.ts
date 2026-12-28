import type OpenAI from 'openai';
import { searchAll, normalizeQuery } from '@/lib/search';
import { profile, comparisonDashboard, personComparisonSetup, rankings, expenseCategoryTotals, comparisonYears, congressSupplierOverview, partyDetail } from '@/lib/data';
import { personVotesFiltered } from '@/lib/person-vote-filter';
import { runGuardedSelect } from './sql-pool';
import { GLOSSARIO, type TermoChave } from '@/lib/glossario';
import { loadIndicatorRanking, loadIndicatorSearch, loadStates } from '@/lib/exec-territory';
import { MAP_METRICS } from '@/lib/territory-map-metrics';
import { loadIdebRanking, loadSaebRanking, loadSchoolCountRanking, loadFlowBrasil } from './territory';
import { searchKnowledge } from './knowledge';
import type { AuroraUsage } from './pricing';

const MAX_DEPTH = 6;
// Achado real rodando contra a API: "overview" de um parlamentar ativo tem VÁRIOS arrays grandes
// (despesas por ano, proposições, eleições...) -- um cap de 20 itens POR array ainda somou ~23.000
// tokens de prompt num perfil só (contrato pensado pra renderizar página, não pra caber num
// contexto de LLM). Por isso o corte de verdade é um orçamento de caracteres no JSON final, não só
// o cap por array: se o resultado "generoso" (20 itens/array) estourar o orçamento, cai pro cap
// "estrito" (3 itens/array); se ainda estourar, corta a string mesmo, nunca manda o bruto.
const CHAR_BUDGET = 6000;

// Só os indicadores do mapa territorial (territory-map-metrics.ts) que têm "code" -- "populacao" não
// é um indicador de exec_ind_def, é outra tabela. Reaproveita o mesmo registro do produto em vez de
// manter uma lista paralela que pode divergir.
const INDICADOR_TERRITORIAL_METRICAS = Object.keys(MAP_METRICS).filter((key) => MAP_METRICS[key]!.code);

function truncateForModel(value: unknown, maxArrayItems: number, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[profundidade máxima atingida]';
  if (Array.isArray(value)) {
    const items = value.slice(0, maxArrayItems).map((item) => truncateForModel(item, maxArrayItems, depth + 1));
    return value.length > maxArrayItems ? [...items, `… e mais ${value.length - maxArrayItems} itens (omitidos)`] : items;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) out[key] = truncateForModel(val, maxArrayItems, depth + 1);
    return out;
  }
  return value;
}

/** Orçamento de caracteres em camadas (20 itens/array -> 3 -> corte bruto da string). Centralizado
 * aqui, não em cada tool, pra nenhuma chamada nova esquecer o limite. */
function boundedJson(value: unknown): string {
  const lenient = JSON.stringify(truncateForModel(value, 20));
  if (lenient.length <= CHAR_BUDGET) return lenient;
  const strict = JSON.stringify(truncateForModel(value, 3));
  if (strict.length <= CHAR_BUDGET) return strict;
  return `${strict.slice(0, CHAR_BUDGET)}… (resultado cortado por tamanho, use uma seção mais específica)`;
}

export const AURORA_TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: 'function',
    function: {
      name: 'buscar_entidade',
      description: 'Resolve um nome livre de pessoa, partido, estado, município ou tribunal para o identificador e a URL canônica da página no Cívica. Use sempre antes de buscar dados de uma entidade específica.',
      parameters: {
        type: 'object',
        properties: { nome: { type: 'string', description: 'Nome ou trecho do nome buscado pelo usuário.' } },
        required: ['nome'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'perfil_parlamentar',
      description: 'Busca dados concretos (custos, votos/atuação ou carreira) de um deputado federal ou senador -- só chame se a pergunta pedir um número ou fato que buscar_entidade não tem (nome, partido, UF e link já vêm de buscar_entidade; não chame esta de novo só por causa disso). "source" e "externalId" vêm do resultado de buscar_entidade (id no formato "camara:123" ou "senado:456" — use só a parte numérica em externalId).',
      parameters: {
        type: 'object',
        properties: {
          source: { type: 'string', enum: ['camara', 'senado'] },
          externalId: { type: 'string', description: 'Identificador numérico da pessoa, sem o prefixo da fonte.' },
          secao: { type: 'string', enum: ['overview', 'costs', 'activity', 'career'], description: 'Seção do perfil. Use "overview" por padrão; só peça outra se a pergunta exigir.' },
        },
        required: ['source', 'externalId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'explicar_termo',
      description: 'Explica um termo/jargão do Cívica (ex: cota, subsídio, participação, relatoria, patrimônio) com a definição oficial usada no site.',
      parameters: {
        type: 'object',
        properties: { termo: { type: 'string', description: 'Só a palavra-chave (ex: "cota", "relatoria"), não a pergunta inteira.' } },
        required: ['termo'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'comparar_parlamentares',
      description: 'Compara 2 a 4 deputados ou senadores da MESMA casa lado a lado: custos, presença/participação em votações, proposições, relatorias e concordância de voto (% de votações em que cada par votou igual), num ano. "ids" são os externalId numéricos (do resultado de buscar_entidade, só a parte numérica do id "camara:123"/"senado:456"), todos da mesma casa.',
      parameters: {
        type: 'object',
        properties: {
          source: { type: 'string', enum: ['camara', 'senado'] },
          ids: { type: 'array', items: { type: 'string' }, description: '2 a 4 externalIds numéricos, todos da mesma casa de "source".' },
          ano: { type: 'number', description: 'Ano da comparação. Se omitido, usa o ano mais recente disponível pra essa casa.' },
        },
        required: ['source', 'ids'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'votos_do_parlamentar',
      description: 'Lista votações nominais de plenário de UM deputado ou senador, com filtros opcionais que podem ser combinados livremente: tema da proposição (ex: "Saúde", "Educação"), direção do próprio voto (sim/não/abstenção) e alinhamento com a posição majoritária de um PARTIDO na mesma votação. Use pra qualquer pergunta do tipo "quais PLs de [tema] [pessoa] votou [sim/não]", "em quais votações [pessoa] votou igual ao partido [X]", "[pessoa] já votou contra o [partido Y]?" -- sem precisar de uma tool nova pra cada combinação. Pra "quem vota MAIS junto ao partido X, a pessoa A ou a pessoa B?" (comparação entre duas pessoas quanto ao alinhamento com um PARTIDO, não entre si), chame esta tool uma vez pra cada pessoa com o mesmo "alinhado_com_partido" e ano, e compare "percentual_alinhamento" das duas respostas -- nunca a contagem bruta, que não é comparável entre pessoas com números de votos diferentes. Só use "comparar_parlamentares" quando a pergunta for a concordância das duas pessoas ENTRE SI (sem envolver um partido terceiro).',
      parameters: {
        type: 'object',
        properties: {
          source: { type: 'string', enum: ['camara', 'senado'] },
          externalId: { type: 'string', description: 'Identificador numérico da pessoa (de buscar_entidade), sem o prefixo da fonte.' },
          tema: { type: 'string', description: 'Tema da proposição votada (ex: "Saúde", "Educação", "Economia", "Defesa e Segurança"). Opcional -- omita pra qualquer tema.' },
          voto: { type: 'string', enum: ['sim', 'nao', 'abstencao'], description: 'Direção do voto da própria pessoa. Opcional -- omita pra qualquer direção.' },
          alinhado_com_partido: { type: 'string', description: 'Sigla de um partido (ex: "PT", "PL"). Se dado, só retorna votações em que a pessoa votou igual à posição majoritária desse partido na mesma votação, e a resposta inclui "percentual_alinhamento" (o campo certo pra comparar duas pessoas entre si quanto a esse partido). Opcional.' },
          ano: { type: 'number', description: 'Ano das votações. Se omitido, usa o ano mais recente disponível pra essa casa.' },
        },
        required: ['source', 'externalId'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ranking',
      description: 'Lista quem está no topo (ou na base) de uma dimensão dentro de uma casa -- gasto de cota, proposições, relatorias ou faltas -- com filtro opcional de UF/partido. Não tente montar um ranking chamando perfil_parlamentar várias vezes; use esta tool.',
      parameters: {
        type: 'object',
        properties: {
          casa: { type: 'string', enum: ['camara', 'senado'] },
          dimensao: {
            type: 'string',
            enum: ['expense_desc', 'expense_asc', 'proposals_desc', 'absences_desc', 'rapporteurships_desc'],
            description: 'expense_desc = maior gasto de cota; expense_asc = menor gasto de cota; proposals_desc = mais proposições; absences_desc = maior proporção de faltas; rapporteurships_desc = mais relatorias.',
          },
          uf: { type: 'string', description: 'Sigla de UF pra filtrar (opcional).' },
          partido: { type: 'string', description: 'Sigla de partido pra filtrar (opcional).' },
          ano: { type: 'number', description: 'Ano da dimensão de gasto/proposições/relatorias/faltas. Se omitido, usa o ano mais recente disponível -- sempre diga o ano retornado na resposta, nunca assuma que é o mesmo ano perguntado.' },
          limite: { type: 'number', description: 'Quantos nomes retornar. Padrão 10, máximo 20.' },
        },
        required: ['casa', 'dimensao'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'bancada_partido_por_uf',
      description: 'Conta quantos senadores e/ou deputados de UM partido existem em cada UF -- use pra "qual estado tem mais/menos senadores/deputados do <partido>" ou pra ver onde a bancada de um partido está concentrada. Não compara partidos entre si (pra bancada total de um partido, sem quebra por UF, isso já vem no resultado mesmo assim, em "total_parlamentares").',
      parameters: {
        type: 'object',
        properties: {
          partido: { type: 'string', description: 'Sigla do partido (ex: "PT", "PL").' },
          casa: { type: 'string', enum: ['camara', 'senado'], description: 'Se omitido, soma deputados e senadores juntos por UF.' },
          ano: { type: 'number', description: 'Se omitido, usa o ano mais recente disponível.' },
        },
        required: ['partido'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'maiores_fornecedores',
      description: 'Lista o fornecedor que mais recebeu dinheiro do Congresso (Câmara e/ou Senado) num ano -- soma cota parlamentar paga a esse CNPJ com despesa institucional (contratos/compras da própria Casa), e também cada uma separada. Use pra "qual fornecedor mais recebeu/faturou/ganhou dinheiro do Congresso/Câmara/Senado".',
      parameters: {
        type: 'object',
        properties: {
          casa: { type: 'string', enum: ['camara', 'senado'], description: 'Se omitido, soma Câmara e Senado juntos.' },
          ano: { type: 'number', description: 'Se omitido, usa o ano mais recente com publicação real (nunca o ano corrente do calendário sem checar se já tem dado).' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'gastos_por_categoria',
      description: 'Total gasto pela cota parlamentar (CEAPS no Senado, CEAP na Câmara) de uma casa inteira num ano, somado por categoria OFICIAL de despesa (ex.: "Locomoção, hospedagem, alimentação, combustíveis e lubrificantes", "Divulgação da atividade parlamentar"). As categorias oficiais não têm granularidade de "auxílio-moradia", "auxílio-paletó" nem separam refeição/transporte individualmente -- se o usuário pedir uma dessas rubricas específicas, explique que a cota não é dividida assim e mostre as categorias reais em vez de só recusar.',
      parameters: {
        type: 'object',
        properties: {
          casa: { type: 'string', enum: ['camara', 'senado'] },
          ano: { type: 'number', description: 'Se omitido, usa o ano mais recente disponível.' },
        },
        required: ['casa'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'indicador_territorial',
      description: 'Lista estados ou municípios ordenados por um indicador territorial (saúde, segurança, renda, saneamento) -- os mesmos indicadores do mapa/Atlas Vivo. AVISO: o Cívica, por decisão editorial, não publica ranking nacional pra praticamente nenhum desses indicadores (fontes/cobertura diferem entre territórios) -- a tool pode devolver "ranqueavel: false" com o motivo; nesse caso, explique isso ao usuário em vez de inventar uma lista.',
      parameters: {
        type: 'object',
        properties: {
          metrica: { type: 'string', enum: INDICADOR_TERRITORIAL_METRICAS, description: 'Qual indicador: homicidios (taxa de homicídio doloso), leitos (leitos hospitalares/1000 hab.), mortalidade (mortalidade infantil), renda (renda domiciliar per capita mediana), saneamento (% com esgotamento adequado).' },
          nivel: { type: 'string', enum: ['estado', 'municipio'] },
          uf: { type: 'string', description: 'Sigla de UF. Obrigatório quando nivel=municipio (ranking de município é sempre dentro de uma UF).' },
          limite: { type: 'number', description: 'Quantos nomes retornar. Padrão 10, máximo 50.' },
          ordem: { type: 'string', enum: ['maior', 'menor'], description: 'maior = valores mais altos primeiro (padrão); menor = valores mais baixos primeiro.' },
        },
        required: ['metrica', 'nivel'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ranking_ideb',
      description: 'Lista estados ou municípios ordenados pela nota do Ideb numa etapa/rede/ano -- ao contrário de indicador_territorial, este ranking É publicável (Ideb/Saeb são tratados pelo Cívica como notas comparáveis entre territórios).',
      parameters: {
        type: 'object',
        properties: {
          nivel: { type: 'string', enum: ['estado', 'municipio'] },
          etapa: { type: 'string', enum: ['anos_iniciais', 'anos_finais', 'ensino_medio'], description: 'anos_iniciais = 1º-5º ano; anos_finais = 6º-9º ano.' },
          rede: { type: 'string', enum: ['todas', 'publica', 'municipal', 'estadual'], description: 'Rede de ensino. Padrão "todas".' },
          ano: { type: 'number', description: 'Se omitido, usa o ano mais recente disponível.' },
          uf: { type: 'string', description: 'Sigla de UF pra restringir municípios a um estado. Só vale com nivel=municipio; omitido = municípios do Brasil inteiro.' },
          limite: { type: 'number', description: 'Quantos nomes retornar. Padrão 10, máximo 50.' },
          ordem: { type: 'string', enum: ['maior', 'menor'], description: 'maior = melhores notas primeiro (padrão); menor = piores primeiro.' },
        },
        required: ['nivel', 'etapa'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'buscar_indicador',
      description: 'Busca por palavra-chave no catálogo COMPLETO de indicadores territoriais do Cívica (saúde, segurança, bem-estar -- 666 indicadores, bem mais do que os 6 cobertos por indicador_territorial). Use quando a pergunta for sobre um indicador que não está na lista de indicador_territorial (ex.: mortes no trânsito, atendimento pré-hospitalar, qualquer indicador de saúde/segurança/bem-estar fora de homicídio/leitos/mortalidade infantil/renda/saneamento) -- ANTES de dizer que o Cívica não tem o dado. Devolve os indicadores que combinam com a busca (pode vir vazio, aí sim não existe); se "uf" for passado, também traz o valor daquele estado pro indicador encontrado. Mesma regra de indicador_territorial: quase nenhum indicador tem ranking nacional permitido ("ranqueavel": false) -- não ranqueie mesmo tendo o valor de vários estados, a menos que "ranqueavel" venha true.',
      parameters: {
        type: 'object',
        properties: {
          termo: { type: 'string', description: 'Palavra-chave a buscar no nome do indicador (ex.: "trânsito", "hospital", "saneamento").' },
          uf: { type: 'string', description: 'Sigla de UF, se quiser o valor de um estado específico pro indicador encontrado (opcional).' },
        },
        required: ['termo'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ranking_saeb',
      description: 'Lista estados ou municípios ordenados pela nota média do Saeb numa disciplina/série/rede/ano -- igual a ranking_ideb, mas pra nota do Saeb (não confundir: Saeb é só a prova; Ideb combina a nota do Saeb com o fluxo escolar). Nunca use ranking_ideb pra responder uma pergunta sobre Saeb, nem vice-versa.',
      parameters: {
        type: 'object',
        properties: {
          nivel: { type: 'string', enum: ['estado', 'municipio'] },
          materia: { type: 'string', enum: ['matematica', 'lingua_portuguesa'] },
          serie: { type: 'string', enum: ['5_ano', '9_ano', 'ensino_medio'], description: '5_ano e 9_ano são do ensino fundamental.' },
          rede: { type: 'string', enum: ['todas', 'publica', 'municipal', 'estadual'], description: 'Rede de ensino. Padrão "todas".' },
          ano: { type: 'number', description: 'Se omitido, usa o ano mais recente disponível.' },
          uf: { type: 'string', description: 'Sigla de UF pra restringir municípios a um estado. Só vale com nivel=municipio; omitido = municípios do Brasil inteiro.' },
          limite: { type: 'number', description: 'Quantos nomes retornar. Padrão 10, máximo 50.' },
          ordem: { type: 'string', enum: ['maior', 'menor'], description: 'maior = melhores notas primeiro (padrão); menor = piores primeiro.' },
        },
        required: ['nivel', 'materia', 'serie'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ranking_escolas',
      description: 'Lista os estados ordenados pelo número de escolas (contagem do Censo Escolar) numa rede/ano. Contagem, não taxa -- sempre comparável entre estados.',
      parameters: {
        type: 'object',
        properties: {
          rede: { type: 'string', enum: ['todas', 'publica', 'federal', 'estadual', 'municipal', 'privada'], description: 'Padrão "publica" (federal+estadual+municipal).' },
          ano: { type: 'number', description: 'Se omitido, usa o ano mais recente disponível.' },
          limite: { type: 'number', description: 'Quantos estados retornar. Padrão 10, máximo 27.' },
          ordem: { type: 'string', enum: ['maior', 'menor'], description: 'maior = mais escolas primeiro (padrão); menor = menos escolas primeiro.' },
        },
        required: [],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fato_educacao_brasil',
      description: 'O número oficial do Brasil inteiro (não uma média calculada aqui, é o dado que o INEP já publica agregado nacionalmente) pra uma taxa de fluxo escolar numa etapa. Use pra "qual a média/taxa do Brasil de X" quando X for abandono, reprovação, aprovação ou distorção idade-série -- não serve pra Ideb/Saeb (esses têm sua própria tool de ranking, sem fato nacional avulso).',
      parameters: {
        type: 'object',
        properties: {
          medida: { type: 'string', enum: ['abandono', 'reprovacao', 'aprovacao', 'distorcao'] },
          etapa: { type: 'string', enum: ['fundamental', 'anos_iniciais', 'anos_finais', 'ensino_medio'] },
          ano: { type: 'number', description: 'Se omitido, usa o ano mais recente disponível.' },
        },
        required: ['medida', 'etapa'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'buscar_conhecimento',
      description: 'Busca por semelhança na metodologia, nas fichas de fontes oficiais e nos textos institucionais do Cívica -- não serve pra dado de parlamentar específico (pra isso use perfil_parlamentar). Use para "como o Cívica calcula/coleta X", "de onde vem Y" ou perguntas sobre o próprio produto.',
      parameters: {
        type: 'object',
        properties: { pergunta: { type: 'string', description: 'A pergunta ou tópico de metodologia/fonte buscado.' } },
        required: ['pergunta'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'consultar_dados',
      description:
        'Roda uma consulta SQL (um único SELECT, só leitura) contra views do Cívica, pra perguntas que nenhuma outra tool cobre -- agregações, comparações ou cruzamentos novos que não têm forma pronta (ex: "qual partido mais votou Sim em pautas de Educação em 2026", "quantos deputados do PL faltaram mais de 10 votações", "gasto médio de cota por UF", "qual TJ pagou mais em pessoal em 2025", "quanto a bancada do RS recebeu de emenda em 2026"). SEMPRE prefira uma tool nomeada quando ela já cobre a pergunta (mais rápida e já testada); use esta só quando nenhuma serve. Views disponíveis, todas no schema "civica_aurora_sql" (use o nome sem prefixo, ex: "FROM votos"):\n' +
        '\nLegislativo:\n' +
        '- "pessoas" (source, person_external_id, name, uf, party): cadastro de deputados/senadores ativos.\n' +
        '- "votos" (source, year, deliberation_id, person_external_id, person_party_no_voto, voto_bruto, direcao [\'sim\'/\'nao\'/\'abstencao\'/\'obstrucao\' já normalizado, NULL se não for voto direcional], data_votacao, orgao [\'PLEN\'=plenário, outro=comissão], proposal_id, pl, descricao, resultado_votacao, fonte_oficial): um voto nominal por linha, qualquer casa/ano/órgão -- "person_party_no_voto" é o partido da pessoa NAQUELE voto (não o atual).\n' +
        '- "proposicao_temas" (source, proposal_id, tema): classificação temática de proposições (join por "source" e "proposal_id" com "votos"; cobertura é parcial -- nem toda proposição tem tema).\n' +
        '- "despesas" (source, person_external_id, year, month, category, valor_liquido_centavos, supplier): despesa de cota parlamentar por pessoa/mês/categoria.\n' +
        '\nExecutivo/território:\n' +
        '- "indicadores_territoriais" (indicador_codigo, indicador_nome, unidade, ranking_permitido, territorio_tipo [\'pais\'/\'regiao\'/\'uf\'/\'municipio\'], territorio_uf, territorio_ibge7, territorio_nome, periodo_inicio, valor): catálogo INTEIRO de ~666 indicadores territoriais (saúde, segurança, mobilidade, energia, renda etc.) -- filtre por "indicador_nome ILIKE" pra achar o indicador certo. Quando "ranking_permitido" vier false, NUNCA monte ranking/ordene por valor nem diga "maior"/"menor" -- é uma decisão editorial do Cívica (cobertura/metodologia não sustenta comparação), só responda o valor pontual pedido.\n' +
        '- "mandatos_executivos" (cargo [\'presidente\'/\'vice_presidente\'/\'governador\'/\'vice_governador\'/\'prefeito\'/\'vice_prefeito\'], territorio_uf, territorio_ibge7, territorio_nome, ano_eleicao, mandate_start, mandate_end, nome, partido, turno_eleito, reeleicao): quem ocupa cada cargo executivo.\n' +
        '\nEducação:\n' +
        '- "educacao_ideb" (ano, territorio_tipo [\'uf\'/\'municipio\'], territorio_uf, territorio_ibge7, territorio_nome, etapa [1=anos_iniciais, 2=anos_finais, 3=ensino_medio], rede [0=todas, 2=estadual, 3=municipal, 5=pública(federal+estadual+municipal)], ideb, meta): nota do Ideb, comparável entre territórios.\n' +
        '- "educacao_saeb" (ano, territorio_tipo, territorio_uf, territorio_ibge7, territorio_nome, rede [mesmos códigos do Ideb], localizacao, recorte_capital, serie [5=5_ano, 9=9_ano, 14=ensino_medio], disciplina [1=lingua_portuguesa, 2=matematica], nota_media): nota média do Saeb. Pra comparação padrão entre territórios, filtre "localizacao = 0 AND recorte_capital = 0" (rede total, sem recorte) -- outros valores existem na fonte mas o Cívica não documenta o que significam, não presuma.\n' +
        '- "educacao_escolas" (ano, territorio_uf, territorio_nome, rede [1=federal, 2=estadual, 3=municipal, 4=privada -- convenção DIFERENTE da de Ideb/Saeb, não confundir], localizacao [1=urbana, 2=rural], escolas, matriculas_educacao_basica): contagem de escolas/matrículas do Censo Escolar, por UF.\n' +
        '\nJudiciário:\n' +
        '- "tribunais_financas" (tribunal_sigla, tribunal_nome, ano, mes, conta, fase_orcamentaria [sempre um destes 5, comparar com "=": AUTHORIZED_BUDGET, COMMITTED, EXPENSE_REPORTED, LIQUIDATED, PAID], categoria_despesa, tipo_beneficiario [hoje sempre NULL, não usar], valor_reais): despesa/receita dos tribunais (STF/STJ/TJs estaduais e DF), já em reais. "conta"/"categoria_despesa" misturam código limpo (STF/STJ, ex: "PAGO", "PERSONNEL_TOTAL") com texto livre em português (TJs estaduais, redação varia por tribunal) -- NUNCA compare por frase exata, sempre por palavra-chave curta com unaccent(lower(coluna)) ILIKE unaccent(lower(\'%pessoal%\')) (ex: "%pessoal%", "%pago%", "%custas%").\n' +
        '- "tribunais_pessoal" (tribunal_sigla, tribunal_nome, ano, mes, carreira, cargo, classe, status, quantidade): quadro de pessoal dos tribunais. "cargo"/"carreira"/"classe" são texto livre que varia por tribunal -- busque por palavra-chave com unaccent(lower(coluna)) ILIKE unaccent(lower(\'%termo%\')), nunca frase exata. "status" já é um código fixo (comparar com "=", nunca ILIKE/com espaço) -- os mais úteis pra contagem de quadro: ATIVO_ESTAVEL, ATIVO_NAO_ESTAVEL, INATIVO_APOSENTADO, COMISSIONADO_SEM_VINCULO, VAGO, EFETIVO, DESEMBARGADOR, JUIZ_SUBSTITUTO_DE_CARREIRA (há outros, mais raros, sempre em MAIUSCULAS_COM_UNDERSCORE, nunca com espaço).\n' +
        '\nOrçamento:\n' +
        '- "emendas_parlamentares" (ano, autor, tipo_emenda, uf, municipio, funcao, subfuncao, empenhado_reais, liquidado_reais, pago_reais, a_pagar_reais): emendas parlamentares ao orçamento federal, por autor/território/função, já em reais.\n' +
        '\nRegras: só SELECT (sem CTE/"WITH"), uma instrução, sem ";" interno nem comentário, sempre com JOIN explícito (nunca vírgula na cláusula FROM), nenhuma outra tabela/schema além das views acima. Resultado limitado a 200 linhas. A convenção de maiúsculas/acento varia de coluna pra coluna (algumas vêm em caixa alta sem acento na fonte, ex: cargo/carreira de tribunais_pessoal) -- pra filtrar QUALQUER coluna de texto livre por um termo (cargo, carreira, categoria_despesa, indicador_nome, autor, municipio, funcao, nome etc.), sempre use unaccent(lower(coluna)) ILIKE unaccent(lower(\'%termo%\')), nunca ILIKE direto -- um ILIKE direto pode não bater mesmo quando o dado existe. Se a consulta for rejeitada, o erro diz o motivo -- ajuste e tente de novo, no máximo mais uma vez; se continuar falhando, desista e diga ao usuário que não conseguiu montar essa consulta.',
      parameters: {
        type: 'object',
        properties: { sql: { type: 'string', description: 'A consulta SELECT, usando só as views listadas na descrição.' } },
        required: ['sql'],
      },
    },
  },
];

async function toolBuscarEntidade(args: Record<string, unknown>): Promise<unknown> {
  const nome = String(args.nome ?? '').trim();
  if (!nome) return { erro: 'nome_obrigatorio' };
  const resultados = await searchAll(nome);
  return { resultados };
}

async function toolPerfilParlamentar(args: Record<string, unknown>): Promise<unknown> {
  const source = args.source === 'senado' ? 'senado' : args.source === 'camara' ? 'camara' : null;
  const externalId = String(args.externalId ?? '').trim();
  if (!source || !/^\d+$/.test(externalId)) return { erro: 'parametros_invalidos' };
  const secao = (['overview', 'costs', 'activity', 'career'] as const).includes(args.secao as never) ? (args.secao as 'overview' | 'costs' | 'activity' | 'career') : 'overview';
  const resultado = await profile(source, externalId, secao);
  const root = source === 'camara' ? 'deputados' : 'senadores';
  return { href: `/legislativo/${root}/${externalId}`, resultado };
}

function toolExplicarTermo(args: Record<string, unknown>): unknown {
  const bruto = String(args.termo ?? '').trim();
  if (!bruto) return { erro: 'termo_obrigatorio' };
  const direto = GLOSSARIO[bruto as TermoChave];
  if (direto) return { termo: direto };
  // Achado real testando ao vivo: o modelo às vezes manda a pergunta inteira ("relatoria no
  // Cívica"), não só a palavra -- um `includes` de string inteira não acha nada aí. Por palavra (≥3
  // letras, qualquer direção) cobre isso e também singular/plural ("relatoria" acha "Relatorias").
  const tokensOf = (s: string) => normalizeQuery(s).split(/\s+/).filter((w) => w.length >= 3);
  const consultaTokens = tokensOf(bruto);
  const achado = Object.values(GLOSSARIO).find((t) => {
    const candidateTokens = [...tokensOf(t.curto), ...tokensOf(t.termo)];
    return consultaTokens.some((q) => candidateTokens.some((c) => c.includes(q) || q.includes(c)));
  });
  if (achado) return { termo: achado };
  return { erro: 'termo_nao_encontrado', termos_disponiveis: Object.values(GLOSSARIO).map((t) => t.curto) };
}

async function toolCompararParlamentares(args: Record<string, unknown>): Promise<unknown> {
  const source = args.source === 'senado' ? 'senado' : args.source === 'camara' ? 'camara' : null;
  if (!source) return { erro: 'source_invalido' };
  const idsRaw = Array.isArray(args.ids) ? args.ids : [];
  const ids = [...new Set(idsRaw.map((x) => String(x).trim()).filter((x) => /^\d+$/.test(x)))];
  if (ids.length < 2 || ids.length > 4) return { erro: 'precisa_de_2_a_4_ids_numericos' };

  let ano = Number.isInteger(args.ano) ? (args.ano as number) : null;
  if (!ano) {
    const setup = await personComparisonSetup(source);
    ano = setup.status === 'available' ? (setup.data.years[0] ?? null) : null;
    if (!ano) return { erro: 'ano_indisponivel_para_essa_casa' };
  }

  const resultado = await comparisonDashboard(source, ano, ids);
  if (resultado.status !== 'available') return { erro: 'comparacao_indisponivel' };
  const { people, expenses, costs, cabinet, benchmarks, coverage, agreements } = resultado.data;
  const root = source === 'camara' ? 'deputados' : 'senadores';
  const nomePorId = new Map(people.map((p) => [p.profile.externalId, p.profile.name]));
  const concordancia = agreements.map((a) => ({
    pessoaA: nomePorId.get(a.leftId) ?? a.leftId,
    pessoaB: nomePorId.get(a.rightId) ?? a.rightId,
    percentual_concordancia: a.ratio,
    votacoes_em_comum: a.total,
    votacoes_concordantes: a.equal,
  }));
  // Achado real testando ao vivo: a primeira versão repassava "profile" inteiro por pessoa (o mesmo
  // contrato enriquecido de página, com um array "events" de histórico de carreira) -- grande o
  // bastante pra estourar o orçamento de caracteres e cortar fora, na truncagem, os números de
  // participação/produção que a pergunta realmente precisava. O modelo então tentou de novo com
  // outro argumento e chamou perfil_parlamentar atrás do mesmo dado, estourando o limite de 4 idas
  // e vindas sem nunca fechar a resposta. Agora só os campos que interessam pra comparação,
  // achatados, com href incluído (mesma lição do "ranking" abaixo: nunca forçar o modelo a buscar
  // o link à parte quando a tool já sabe o externalId e a casa).
  const pessoas = people.map((p) => ({
    externalId: p.profile.externalId,
    nome: p.profile.name,
    partido: p.profile.party,
    uf: p.profile.uf,
    href: `/legislativo/${root}/${p.profile.externalId}`,
    participacao: p.participation,
    producao: p.production,
  }));
  return { ano, pessoas, gastos: expenses.map(({ months, ...rest }) => rest), custos: costs, gabinete: cabinet, concordancia_de_voto: concordancia, referencia: benchmarks, cobertura: coverage };
}

async function toolVotosDoParlamentar(args: Record<string, unknown>): Promise<unknown> {
  const source = args.source === 'senado' ? 'senado' : args.source === 'camara' ? 'camara' : null;
  const externalId = String(args.externalId ?? '').trim();
  if (!source || !/^\d+$/.test(externalId)) return { erro: 'parametros_invalidos' };
  const voteFilter = args.voto === 'sim' || args.voto === 'nao' || args.voto === 'abstencao' ? (args.voto as 'sim' | 'nao' | 'abstencao') : null;
  const theme = typeof args.tema === 'string' && args.tema.trim() ? args.tema.trim() : null;
  const alinhadoComPartido = typeof args.alinhado_com_partido === 'string' && args.alinhado_com_partido.trim() ? args.alinhado_com_partido.trim().toUpperCase() : null;

  let ano = Number.isInteger(args.ano) ? (args.ano as number) : null;
  if (!ano) {
    const setup = await personComparisonSetup(source);
    ano = setup.status === 'available' ? (setup.data.years[0] ?? null) : null;
    if (!ano) return { erro: 'ano_indisponivel_para_essa_casa' };
  }

  const resultado = await personVotesFiltered(source, externalId, { year: ano, theme, voteFilter, alignedWithParty: alinhadoComPartido });
  if (!resultado) return { erro: 'votos_indisponiveis' };
  if (theme && !resultado.themeMatched) return { erro: 'tema_nao_encontrado', tema_pedido: theme };
  const root = source === 'camara' ? 'deputados' : 'senadores';
  return {
    ano: resultado.year,
    tema: resultado.themeMatched,
    total_encontrado: resultado.total,
    href: `/legislativo/${root}/${externalId}`,
    // Pra comparar DUAS pessoas (ex: "quem vota mais junto ao PT, A ou B?"), use sempre
    // "percentual_alinhamento", nunca "votacoes_alinhadas" bruto: cada pessoa pode ter um número
    // diferente de votações registradas no universo, então só o percentual sobre o mesmo
    // "universo_comparavel" é comparável entre as duas.
    alinhamento_com_partido: resultado.alignment
      ? {
          partido: resultado.alignment.partido,
          universo_comparavel: resultado.alignment.universoComparavel,
          votacoes_alinhadas: resultado.alignment.votosAlinhados,
          percentual_alinhamento: resultado.alignment.percentualAlinhamento,
        }
      : null,
    votos: resultado.items.map((item) => ({
      data: item.date,
      voto: item.vote,
      pl: item.proposalLabel,
      descricao: item.description,
      resultado_da_votacao: item.result,
      fonte_oficial: item.officialUrl,
    })),
  };
}

function rankingUnidade(dimension: string): 'reais' | 'proporcao' | 'contagem' {
  if (dimension.startsWith('expense')) return 'reais';
  if (dimension === 'absences_desc') return 'proporcao';
  return 'contagem';
}

const RANKING_DIMENSOES = ['expense_desc', 'expense_asc', 'proposals_desc', 'absences_desc', 'rapporteurships_desc'] as const;

async function toolRanking(args: Record<string, unknown>): Promise<unknown> {
  const casa = args.casa === 'senado' ? 'senado' : args.casa === 'camara' ? 'camara' : null;
  if (!casa) return { erro: 'casa_invalida' };
  const dimensao = (RANKING_DIMENSOES as readonly string[]).includes(args.dimensao as string)
    ? (args.dimensao as (typeof RANKING_DIMENSOES)[number])
    : 'expense_desc';
  const pageSize = Math.min(Math.max(Math.trunc(Number(args.limite)) || 10, 1), 20);
  const query: Record<string, unknown> = { source: casa, dimension: dimensao, page: 1, pageSize };
  if (typeof args.uf === 'string' && args.uf.trim()) query.uf = args.uf.trim().toUpperCase();
  if (typeof args.partido === 'string' && args.partido.trim()) query.party = args.partido.trim().toUpperCase();
  // Achado real testando ao vivo: "ranking" não tinha "ano", então uma conversa inteira sobre 2025
  // virava, sem aviso nenhum pro usuário notar de propósito, um ranking de 2026 (o ano mais recente
  // default de "rankings()", que sempre aceitou "year" -- só não estava sendo repassado aqui).
  if (Number.isInteger(args.ano)) query.year = args.ano;

  const resultado = await rankings(query);
  if (resultado.status !== 'available') return { erro: 'ranking_indisponivel' };
  const { dimension, year, total, items, availableYears } = resultado.data;
  const unidade = rankingUnidade(dimension);
  const root = casa === 'camara' ? 'deputados' : 'senadores';
  // Valor cru vem em centavos pra dimensão de gasto -- convertido aqui pra reais, senão o modelo
  // trata centavo como se fosse real.
  //
  // Achado real testando ao vivo: a primeira versão não incluía "href" -- o modelo então chamava
  // buscar_entidade UMA VEZ PRA CADA pessoa do ranking só pra pegar o link, estourando o limite de
  // 4 idas e vindas (MAX_TOOL_ROUNDS) antes de conseguir fechar a resposta. A tool já sabe o
  // externalId e a casa, não tem razão nenhuma pra forçar o modelo a redescobrir o link à parte.
  return {
    dimensao: dimension,
    unidade,
    ano: year,
    anos_disponiveis: availableYears,
    total,
    itens: items.map((item) => ({
      posicao: item.rank,
      externalId: item.externalId,
      nome: item.profile.name,
      partido: item.profile.party,
      uf: item.profile.uf,
      href: `/legislativo/${root}/${item.externalId}`,
      valor: unidade === 'reais' ? Math.round(item.value) / 100 : item.value,
    })),
  };
}

async function toolBancadaPartidoPorUf(args: Record<string, unknown>): Promise<unknown> {
  const partido = String(args.partido ?? '').trim().toUpperCase();
  if (!partido) return { erro: 'partido_obrigatorio' };
  const casa = args.casa === 'senado' ? 'senado' : args.casa === 'camara' ? 'camara' : null;
  const ano = Number.isInteger(args.ano) ? (args.ano as number) : undefined;
  const resultado = await partyDetail(partido, ano);
  if (resultado.status !== 'available' || !resultado.data) return { erro: 'partido_nao_encontrado' };
  const data = resultado.data as { year: number; people: Array<{ source: string; profile: { uf?: string | null } }> };
  const pessoas = data.people.filter((p) => !casa || p.source === casa);
  const porUf = new Map<string, number>();
  for (const p of pessoas) {
    const uf = p.profile.uf;
    if (!uf) continue;
    porUf.set(uf, (porUf.get(uf) ?? 0) + 1);
  }
  const ranking = [...porUf.entries()].map(([uf, contagem]) => ({ uf, contagem })).sort((a, b) => b.contagem - a.contagem || a.uf.localeCompare(b.uf));
  return {
    partido,
    casa: casa ?? 'senado_e_camara',
    ano: data.year,
    total_parlamentares: pessoas.length,
    por_uf: ranking,
    href: `/legislativo/partidos/${partido}`,
  };
}

async function toolMaioresFornecedores(args: Record<string, unknown>): Promise<unknown> {
  const casaArg = args.casa === 'senado' ? 'SENADO' : args.casa === 'camara' ? 'CAMARA' : 'all';
  const anoPedido = Number.isInteger(args.ano) ? (args.ano as number) : undefined;
  const primeira = await congressSupplierOverview({ year: anoPedido, house: casaArg });
  if (primeira.status !== 'available') return { erro: 'sem_dado_de_fornecedores' };
  type Overview = {
    year: number;
    years: number[];
    totalObservedCents: number;
    suppliersLinked: number;
    topSupplier: { supplierId: string; name: string; parliamentary: number; institutional: number; total: number } | null;
    topSupplierParliamentary: { supplierId: string; name: string; parliamentary: number; institutional: number; total: number } | null;
    topSupplierInstitutional: { supplierId: string; name: string; parliamentary: number; institutional: number; total: number } | null;
  };
  let data = primeira.data as Overview;
  // Achado real: esta tool nunca devolve "unavailable" -- se o ano (pedido ou o ano corrente do
  // calendário, usado como padrão) ainda não tem publicação, ela só devolve tudo nulo/zerado em vez
  // de avisar. Detecta esse caso pelos 3 "maior fornecedor" vindo nulos e, só quando o ano não foi
  // pedido explicitamente, tenta de novo com o ano mais recente que a própria tool diz ter publicação.
  const semDado = !data.topSupplier && !data.topSupplierParliamentary && !data.topSupplierInstitutional;
  if (semDado && !anoPedido && data.years?.length && data.years[0] !== data.year) {
    const retry = await congressSupplierOverview({ year: data.years[0], house: casaArg });
    if (retry.status === 'available') data = retry.data as Overview;
  }
  const fornecedor = (row: Overview['topSupplier']) =>
    row
      ? {
          nome: row.name,
          valor_total_reais: Math.round(row.total) / 100,
          valor_cota_parlamentar_reais: Math.round(row.parliamentary) / 100,
          valor_despesa_institucional_reais: Math.round(row.institutional) / 100,
          href: `/legislativo/fornecedores/${row.supplierId}`,
        }
      : null;
  return {
    casa: casaArg === 'all' ? 'senado_e_camara' : casaArg === 'CAMARA' ? 'camara' : 'senado',
    ano: data.year,
    anos_disponiveis: data.years,
    total_observado_reais: Math.round(data.totalObservedCents) / 100,
    fornecedores_vinculados: data.suppliersLinked,
    maior_fornecedor: fornecedor(data.topSupplier),
    maior_fornecedor_cota_parlamentar: fornecedor(data.topSupplierParliamentary),
    maior_fornecedor_despesa_institucional: fornecedor(data.topSupplierInstitutional),
  };
}

async function toolGastosPorCategoria(args: Record<string, unknown>): Promise<unknown> {
  const casa = args.casa === 'senado' ? 'senado' : args.casa === 'camara' ? 'camara' : null;
  if (!casa) return { erro: 'casa_invalida' };
  let ano = Number.isInteger(args.ano) ? (args.ano as number) : undefined;
  if (!ano) {
    const anosResultado = await comparisonYears(casa);
    ano = anosResultado.status === 'available' ? (anosResultado.data as number[])[0] : undefined;
    if (!ano) return { erro: 'ano_indisponivel_para_essa_casa' };
  }
  const resultado = await expenseCategoryTotals(casa, ano);
  if (resultado.status !== 'available' || !resultado.data) return { erro: 'sem_despesa_publicada_para_esse_ano' };
  const { totalCents, categories } = resultado.data as { totalCents: number; categories: Array<{ category: string; valueCents: number; records: number; share: number | null }> };
  return {
    casa,
    ano,
    total_reais: Math.round(totalCents) / 100,
    categorias: categories.map((c) => ({ categoria: c.category, valor_reais: Math.round(c.valueCents) / 100, registros: c.records, participacao: c.share })),
  };
}

async function ufCodeOf(sigla: unknown): Promise<number | undefined> {
  if (typeof sigla !== 'string' || !sigla.trim()) return undefined;
  const estados = await loadStates();
  return estados.find((e) => e.uf.toUpperCase() === sigla.trim().toUpperCase())?.ufCode;
}

async function toolIndicadorTerritorial(args: Record<string, unknown>): Promise<unknown> {
  const metrica = MAP_METRICS[String(args.metrica ?? '')];
  if (!metrica?.code) return { erro: 'metrica_invalida' };
  const nivel = args.nivel === 'municipio' ? 'municipio' : args.nivel === 'estado' ? 'estado' : null;
  if (!nivel) return { erro: 'nivel_invalido' };

  let ufCode: number | undefined;
  if (args.uf !== undefined) {
    ufCode = await ufCodeOf(args.uf);
    if (!ufCode) return { erro: 'uf_invalida' };
  }
  if (nivel === 'municipio' && !ufCode) return { erro: 'uf_obrigatoria_para_ranking_de_municipio' };

  const limite = Math.min(Math.max(Math.trunc(Number(args.limite)) || 10, 1), 50);
  const ordem = args.ordem === 'menor' ? 'asc' : 'desc';
  const resultado = await loadIndicatorRanking({ code: metrica.code, kind: nivel === 'estado' ? 3 : 4, ufCode, limit: limite, order: ordem });
  if (!resultado) return { erro: 'indicador_nao_encontrado' };

  // Achado real investigando (não um bug ao vivo desta vez, mas uma decisão editorial do próprio
  // produto): hoje NENHUM indicador de exec_ind_def tem `ranking_allowed = true` -- map-table.tsx já
  // ordena por nome, não por valor, por essa razão. Respeitar isso aqui em vez de montar uma lista
  // ordenada mesmo assim é o que transforma um "não tenho esse dado" (falso -- o dado existe) numa
  // explicação correta (o Cívica decide não comparar por causa de fonte/cobertura divergente).
  if (!resultado.rankingAllowed) {
    return {
      ranqueavel: false,
      indicador: resultado.label,
      motivo: 'O Cívica não publica ranking nacional para este indicador: comparar diretamente exigiria mesma fonte, cobertura e metodologia entre todos os territórios, o que nem sempre é o caso. O valor de cada território isolado continua disponível na página dele (use buscar_entidade pra achar o link).',
    };
  }
  const root = nivel === 'estado' ? 'estados' : 'municipios';
  return {
    indicador: resultado.label,
    unidade: resultado.unit,
    itens: resultado.rows.map((r, i) => ({
      posicao: i + 1,
      nome: r.name,
      uf: r.uf,
      periodo: r.periodStart,
      valor: r.value,
      href: nivel === 'estado' ? `/${root}/${r.uf}` : `/${root}/${r.ibge7}`,
    })),
  };
}

async function toolBuscarIndicador(args: Record<string, unknown>): Promise<unknown> {
  const termo = String(args.termo ?? '').trim();
  if (!termo) return { erro: 'termo_obrigatorio' };
  let ufCode: number | undefined;
  let uf: string | undefined;
  if (args.uf !== undefined) {
    ufCode = await ufCodeOf(args.uf);
    if (!ufCode) return { erro: 'uf_invalida' };
    uf = String(args.uf).trim().toUpperCase();
  }
  // Estado: entity_id == uf_code neste schema (ver read.ts/listStates) -- dá pra passar ufCode direto
  // como entityId pro `searchIndicatorValue`, sem resolver de novo.
  const achados = await loadIndicatorSearch({ term: termo, entityId: ufCode, limit: 5 });
  if (!achados.length) return { encontrados: 0 };
  return {
    encontrados: achados.length,
    indicadores: achados.map((a) => ({
      indicador: a.label,
      unidade: a.unit,
      ranqueavel: a.rankingAllowed,
      ...(uf ? { uf, valor: a.value, periodo: a.periodStart } : {}),
      aviso: a.rankingAllowed ? undefined : 'O Cívica não publica ranking nacional para este indicador (fonte/cobertura/metodologia podem divergir entre territórios).',
    })),
  };
}

const IDEB_STAGE_OF: Record<string, number> = { anos_iniciais: 1, anos_finais: 2, ensino_medio: 3 };
const IDEB_REDE_OF: Record<string, number> = { todas: 0, publica: 5, municipal: 3, estadual: 2 };

async function toolRankingIdeb(args: Record<string, unknown>): Promise<unknown> {
  const nivel = args.nivel === 'municipio' ? 'municipio' : args.nivel === 'estado' ? 'estado' : null;
  if (!nivel) return { erro: 'nivel_invalido' };
  const stage = IDEB_STAGE_OF[String(args.etapa ?? '')];
  if (!stage) return { erro: 'etapa_invalida' };
  // "todas as redes" (dep=0) só existe agregado em nível nacional/regional/UF -- município nunca tem essa
  // linha (confirmado na base: dep=0 não aparece em nenhum ano pra kind=4). Por isso o padrão de município,
  // sem rede explícita, é "rede pública", a mesma lógica de "comparar só na mesma rede" de `education/bench.ts`.
  const redeArg = typeof args.rede === 'string' ? args.rede : nivel === 'municipio' ? 'publica' : 'todas';
  const dep = IDEB_REDE_OF[redeArg] ?? 0;

  let ufCode: number | undefined;
  if (nivel === 'municipio' && args.uf !== undefined) {
    ufCode = await ufCodeOf(args.uf);
    if (!ufCode) return { erro: 'uf_invalida' };
  }

  const ano = Number.isInteger(args.ano) ? (args.ano as number) : undefined;
  const limite = Math.min(Math.max(Math.trunc(Number(args.limite)) || 10, 1), 50);
  const ordem = args.ordem === 'menor' ? 'asc' : 'desc';
  const resultado = await loadIdebRanking({ scope: nivel === 'estado' ? 'uf' : 'municipio', ufCode, year: ano, stage, dep, limit: limite, order: ordem });
  if (!resultado) return { erro: 'sem_dado_para_esses_parametros' };

  const root = nivel === 'estado' ? 'estados' : 'municipios';
  return {
    ano: resultado.year,
    etapa: args.etapa,
    rede: redeArg,
    itens: resultado.rows.map((r, i) => ({
      posicao: i + 1,
      nome: r.name,
      uf: r.uf,
      nota: r.value,
      href: nivel === 'estado' ? `/${root}/${r.uf}/educacao` : `/${root}/${r.ibge7}/educacao`,
    })),
  };
}

const SAEB_MATERIA_OF: Record<string, number> = { matematica: 2, lingua_portuguesa: 1 };
const SAEB_SERIE_OF: Record<string, number> = { '5_ano': 5, '9_ano': 9, ensino_medio: 14 };

async function toolRankingSaeb(args: Record<string, unknown>): Promise<unknown> {
  const nivel = args.nivel === 'municipio' ? 'municipio' : args.nivel === 'estado' ? 'estado' : null;
  if (!nivel) return { erro: 'nivel_invalido' };
  const subj = SAEB_MATERIA_OF[String(args.materia ?? '')];
  if (!subj) return { erro: 'materia_invalida' };
  const grade = SAEB_SERIE_OF[String(args.serie ?? '')];
  if (!grade) return { erro: 'serie_invalida' };
  // Diferente do Ideb: Saeb tem linha "todas as redes" (dep=0) também em nível de município
  // (confirmado na base), então não precisa do mesmo ajuste de padrão que ranking_ideb faz.
  const redeArg = typeof args.rede === 'string' ? args.rede : 'todas';
  const dep = IDEB_REDE_OF[redeArg] ?? 0;

  let ufCode: number | undefined;
  if (nivel === 'municipio' && args.uf !== undefined) {
    ufCode = await ufCodeOf(args.uf);
    if (!ufCode) return { erro: 'uf_invalida' };
  }

  const ano = Number.isInteger(args.ano) ? (args.ano as number) : undefined;
  const limite = Math.min(Math.max(Math.trunc(Number(args.limite)) || 10, 1), 50);
  const ordem = args.ordem === 'menor' ? 'asc' : 'desc';
  const resultado = await loadSaebRanking({ scope: nivel === 'estado' ? 'uf' : 'municipio', ufCode, year: ano, subj, grade, dep, limit: limite, order: ordem });
  if (!resultado) return { erro: 'sem_dado_para_esses_parametros' };

  const root = nivel === 'estado' ? 'estados' : 'municipios';
  return {
    ano: resultado.year,
    materia: args.materia,
    serie: args.serie,
    rede: redeArg,
    itens: resultado.rows.map((r, i) => ({
      posicao: i + 1,
      nome: r.name,
      uf: r.uf,
      nota: r.value,
      href: nivel === 'estado' ? `/${root}/${r.uf}/educacao` : `/${root}/${r.ibge7}/educacao`,
    })),
  };
}

// Dependência administrativa CRUA do Censo Escolar (ver `schoolCountRanking` em `educacao-oferta-read.ts`)
// -- NÃO é a mesma convenção de `IDEB_REDE_OF` acima, por isso fica num mapa à parte.
const ESCOLA_REDE_OF: Record<string, number[]> = { todas: [1, 2, 3, 4], publica: [1, 2, 3], federal: [1], estadual: [2], municipal: [3], privada: [4] };

async function toolRankingEscolas(args: Record<string, unknown>): Promise<unknown> {
  const redeArg = typeof args.rede === 'string' ? args.rede : 'publica';
  const deps = ESCOLA_REDE_OF[redeArg];
  if (!deps) return { erro: 'rede_invalida' };
  const ano = Number.isInteger(args.ano) ? (args.ano as number) : undefined;
  const limite = Math.min(Math.max(Math.trunc(Number(args.limite)) || 10, 1), 27);
  const ordem = args.ordem === 'menor' ? 'asc' : 'desc';
  const resultado = await loadSchoolCountRanking({ year: ano, deps, limit: limite, order: ordem });
  if (!resultado) return { erro: 'sem_dado_para_esses_parametros' };
  return {
    ano: resultado.year,
    rede: redeArg,
    itens: resultado.rows.map((r, i) => ({ posicao: i + 1, nome: r.name, uf: r.uf, escolas: r.schools, href: `/estados/${r.uf}/educacao` })),
  };
}

const FLOW_MEDIDA_OF: Record<string, string> = { abandono: 'ab', reprovacao: 'rp', aprovacao: 'ap', distorcao: 'td' };
const FLOW_ETAPA_OF: Record<string, string> = { fundamental: 'fun', anos_iniciais: 'ai', anos_finais: 'af', ensino_medio: 'med' };

async function toolFatoEducacaoBrasil(args: Record<string, unknown>): Promise<unknown> {
  const medida = FLOW_MEDIDA_OF[String(args.medida ?? '')];
  if (!medida) return { erro: 'medida_invalida' };
  const etapa = FLOW_ETAPA_OF[String(args.etapa ?? '')];
  if (!etapa) return { erro: 'etapa_invalida' };
  const ano = Number.isInteger(args.ano) ? (args.ano as number) : undefined;
  const resultado = await loadFlowBrasil({ col: `${medida}_${etapa}`, year: ano });
  if (!resultado) return { erro: 'sem_dado_para_esses_parametros' };
  return { ano: resultado.year, medida: args.medida, etapa: args.etapa, valor_percentual: resultado.value };
}

async function toolBuscarConhecimento(args: Record<string, unknown>): Promise<{ data: unknown; usage: AuroraUsage[] }> {
  const pergunta = String(args.pergunta ?? '').trim();
  if (!pergunta) return { data: { erro: 'pergunta_obrigatoria' }, usage: [] };
  const { hits, usage } = await searchKnowledge(pergunta);
  return {
    data: { resultados: hits.map((h) => ({ fonte: h.sourcePath, href: h.href, trecho: h.content, relevancia: Math.round(h.score * 100) / 100 })) },
    usage,
  };
}

async function toolConsultarDados(args: Record<string, unknown>): Promise<unknown> {
  const sql = String(args.sql ?? '').trim();
  if (!sql) return { erro: 'sql_obrigatoria' };
  const resultado = await runGuardedSelect(sql);
  if (!resultado.ok) return { erro: resultado.erro };
  return { colunas: resultado.data.colunas, linhas: resultado.data.linhas, truncado_em_200_linhas: resultado.data.truncado };
}

export interface ToolExecutionResult { content: string; usage: AuroraUsage[] }

/** "consultar_dados" é a ÚNICA forma do modelo rodar SQL, e mesmo essa não é arbitrária: toda consulta
 * passa por `validateReadOnlySelect` (só SELECT, só as views de `civica_aurora_sql` no allowlist, sem CTE/`;`/
 * comentário/função-como-tabela/join por vírgula) e roda numa transação `READ ONLY` com timeout -- ver
 * `sql-guard.ts`/`sql-pool.ts`. Fora isso, nenhum caso abaixo chama função arbitrária; qualquer erro
 * (dado indisponível, argumento ruim) vira um objeto de erro pro modelo explicar ao usuário, nunca uma
 * exceção que derruba a resposta inteira. */
export async function runAuroraTool(name: string, rawArgs: string): Promise<ToolExecutionResult> {
  let args: Record<string, unknown>;
  try {
    args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
  } catch {
    return { content: JSON.stringify({ erro: 'argumentos_invalidos' }), usage: [] };
  }
  try {
    switch (name) {
      case 'buscar_entidade':
        return { content: boundedJson(await toolBuscarEntidade(args)), usage: [] };
      case 'perfil_parlamentar':
        return { content: boundedJson(await toolPerfilParlamentar(args)), usage: [] };
      case 'explicar_termo':
        return { content: boundedJson(toolExplicarTermo(args)), usage: [] };
      case 'comparar_parlamentares':
        return { content: boundedJson(await toolCompararParlamentares(args)), usage: [] };
      case 'votos_do_parlamentar':
        return { content: boundedJson(await toolVotosDoParlamentar(args)), usage: [] };
      case 'ranking':
        return { content: boundedJson(await toolRanking(args)), usage: [] };
      case 'bancada_partido_por_uf':
        return { content: boundedJson(await toolBancadaPartidoPorUf(args)), usage: [] };
      case 'maiores_fornecedores':
        return { content: boundedJson(await toolMaioresFornecedores(args)), usage: [] };
      case 'gastos_por_categoria':
        return { content: boundedJson(await toolGastosPorCategoria(args)), usage: [] };
      case 'indicador_territorial':
        return { content: boundedJson(await toolIndicadorTerritorial(args)), usage: [] };
      case 'buscar_indicador':
        return { content: boundedJson(await toolBuscarIndicador(args)), usage: [] };
      case 'ranking_ideb':
        return { content: boundedJson(await toolRankingIdeb(args)), usage: [] };
      case 'ranking_saeb':
        return { content: boundedJson(await toolRankingSaeb(args)), usage: [] };
      case 'ranking_escolas':
        return { content: boundedJson(await toolRankingEscolas(args)), usage: [] };
      case 'fato_educacao_brasil':
        return { content: boundedJson(await toolFatoEducacaoBrasil(args)), usage: [] };
      case 'buscar_conhecimento': {
        const { data, usage } = await toolBuscarConhecimento(args);
        return { content: boundedJson(data), usage };
      }
      case 'consultar_dados':
        return { content: boundedJson(await toolConsultarDados(args)), usage: [] };
      default:
        return { content: JSON.stringify({ erro: 'ferramenta_desconhecida' }), usage: [] };
    }
  } catch (error) {
    return { content: JSON.stringify({ erro: 'falha_interna', detalhe: error instanceof Error ? error.message : 'desconhecido' }), usage: [] };
  }
}
