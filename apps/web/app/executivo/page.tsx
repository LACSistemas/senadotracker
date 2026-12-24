import Link from 'next/link';
import Image from 'next/image';
import { Banknote, Building2, ChevronDown, CircleHelp, GraduationCap, Globe, HeartHandshake, HeartPulse, Landmark, Route, ShieldAlert, Users, Wallet } from 'lucide-react';
import { mapMarkup } from '@/components/brazil-map-markup';
import { paintStateMap, markupUfs, type StatePaint } from '@/components/state-map-paint';
import { sequentialRamp, emptyFill } from '@/lib/scale';
import { formatInt } from '@/components/territory/territory-ui';
import { AnimatedNumber } from '@/components/animated-number';
import { ScrollyChart } from '@/components/scrolly-chart';
import { CitedNumber } from '@/components/cited-number';
import { loadStates, loadNationalHealthSummary, isUf } from '@/lib/exec-territory';
import { loadHdiComparison, loadHdiAllStates } from '@/lib/territory-idhm';
import { loadWellbeingOverview } from '@/lib/wellbeing';
import { loadExecutiveLevelOverview } from '@/lib/territory-executive';
import { loadHdiGlobalComparison } from '@/lib/hdi-global';
import { loadPublicDebtSeries } from '@/lib/public-debt';
import { loadFederalFinancas, loadFederalFinancasHistory } from '@/lib/financas-publicas';
import {
  getOrganizedCrimeNational, getIdebTerritory,
  getHealthBedsHistory, getHospitalizationsHistory, getFlowTerritory, getWellbeingSeries, getIndicatorSeries,
  getInfrastructureWorksRegisteredByYear, getInfrastructureWorksCommittedByYear, getInfrastructureWorksCompletedByYear,
  getGdpSeries, getIdebAllUfs, getGdpPerCapitaAllUfs, getBedsPer10kAllUfs, getAggressionRateAllUfs,
} from '@senadotracker/db';
import { webPostgresPool } from '@/lib/postgres-pool';
import { loadBrasilIndicatorsCached } from '@/lib/infrastructure/load';
import { toChartCoverage, JudiciaryAvailabilityNote } from '@/components/judiciary/availability';
import { FederativeExplorer, type FederativeArea } from '@/components/executivo/federative-explorer';
import { StateRace, type RaceDataset } from '@/components/executivo/state-race';
import { CompactTrend, RankedBars } from '@/components/charts';
import { memo } from '@/lib/security/load';

/** Todo o Promise.all da página não depende de searchParams (uf/indicador só pintam o mapa com dado já
 * carregado) — cacheado como uma unidade só (60s, mesmo TTL já usado em `loadInfrastructurePageCached`)
 * pra não repetir as consultas nacionais (obras, segurança, bem-estar, Ideb, leitos) a cada carga da página. */
async function loadExecutivoHubData() {
  return Promise.all([
    loadStates(),
    loadNationalHealthSummary(),
    loadHdiComparison({ level: 'BRASIL' }),
    loadHdiAllStates(),
    loadWellbeingOverview({ entityId: 76 }),
    loadBrasilIndicatorsCached(),
    getOrganizedCrimeNational(webPostgresPool()),
    getIdebTerritory(webPostgresPool(), { stage: 1 }),
    // "As cinco áreas" (E-exec, pedido do usuário): 3 séries históricas reais por setor — Educação
    // (Ideb) e Segurança (tráfico) reaproveitam dado já carregado acima; a taxa de distorção
    // idade-série (Educação) também vem de `flowTerritory`, já carregado, sem consulta extra.
    getHealthBedsHistory(webPostgresPool()),
    getHospitalizationsHistory(webPostgresPool()),
    getFlowTerritory(webPostgresPool(), {}),
    getWellbeingSeries(webPostgresPool(), { entityId: 76 }, 'WB-LABOR-CAGED-BAL'),
    getWellbeingSeries(webPostgresPool(), { entityId: 76 }, 'WB-LABOR-RAIS-STOCK'),
    getWellbeingSeries(webPostgresPool(), { entityId: 76 }, 'WB-LABOR-CAGED-ADM'),
    getInfrastructureWorksRegisteredByYear(webPostgresPool()),
    getInfrastructureWorksCommittedByYear(webPostgresPool()),
    getInfrastructureWorksCompletedByYear(webPostgresPool()),
    getIndicatorSeries(webPostgresPool(), 76, 'IND-SAU-10'),
    loadExecutiveLevelOverview(),
    // "O Brasil em 5 números" (pedido do usuário): PIB total/per capita (IBGE/SIDRA) e IDH Global
    // (PNUD/ONU, PARALELO ao IDHM decenal já usado no mapa — metodologia diferente, nunca combinados).
    getGdpSeries(webPostgresPool(), { level: 'BRASIL' }),
    loadHdiGlobalComparison(),
    loadPublicDebtSeries(),
    // "De onde vem e para onde vai o dinheiro" (P14.46, só União): despesa por função (DCA I-E, já
    // carregada desde o P9.5) + receita (DCA I-C), novas nesta onda.
    loadFederalFinancas(),
    // 6ª área "Finanças" (P14.49): reaproveita a MESMA série 2014–2026 que `/executivo/federal` já
    // carrega (`loadFederalFinancasHistory`, cache de 1h) — só pros 3 sparklings do card, não repete coleta.
    loadFederalFinancasHistory(),
    // "Corrida dos Estados" (P14.50): 4 índices nacionais com série anual por UF numa única consulta
    // cada (nunca 27 round-trips) — Ideb (3 etapas), PIB per capita, leitos por 10 mil hab. e taxa de
    // mortes por agressão (SIM). Escolha dos índices confirmada com o usuário após sondagem real do
    // banco (ver AskUserQuestion da sessão): PIB per capita e leitos/10k, que o pedido original dava
    // como fora de escopo, na verdade têm série completa por UF — só faltava o leitor "todas as UFs".
    getIdebAllUfs(webPostgresPool(), { stage: 1, dep: 0 }),
    getIdebAllUfs(webPostgresPool(), { stage: 2, dep: 0 }),
    getIdebAllUfs(webPostgresPool(), { stage: 3, dep: 0 }),
    getGdpPerCapitaAllUfs(webPostgresPool()),
    getBedsPer10kAllUfs(webPostgresPool()),
    getAggressionRateAllUfs(webPostgresPool()),
  ] as const);
}
const loadExecutivoHubDataCached = () => memo('executivo:hub', loadExecutivoHubData, 5 * 60_000);

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Executivo · Cívica', description: 'O Brasil que as políticas públicas revelam — saúde, educação, segurança, bem-estar e infraestrutura, estado por estado, com fontes oficiais.' };

const int = new Intl.NumberFormat('pt-BR');
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const moneyCompact = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });
const THEME_META: Record<string, { label: string; question: string; icon: typeof HeartPulse; anchor: string }> = {
  saude: { label: 'Saúde', question: 'Como o Brasil cuida de sua população?', icon: HeartPulse, anchor: 'saude' },
  educacao: { label: 'Educação', question: 'O que os alunos brasileiros estão aprendendo?', icon: GraduationCap, anchor: 'educacao' },
  seguranca: { label: 'Segurança', question: 'O que os registros revelam sobre a segurança pública?', icon: ShieldAlert, anchor: 'seguranca' },
  'bem-estar': { label: 'Bem-estar', question: 'Como vivem os brasileiros?', icon: HeartHandshake, anchor: 'bem-estar' },
  infraestrutura: { label: 'Infraestrutura', question: 'Que Brasil estamos construindo?', icon: Route, anchor: 'infraestrutura' },
};
// "Quem cuida de quê" (E7-B): texto institucional validado por área de política pública — não há base
// estruturada de competências no banco, então o mandato (§12.2) autoriza texto cuidadosamente verificado
// em vez de uma funcionalidade de dado inexistente. Nenhuma competência é exclusiva quando a lei prevê
// cooperação; nenhuma hierarquia entre esferas é insinuada (§12.3).
const FEDERATIVE_AREAS: FederativeArea[] = [
  { key: 'saude', label: 'Saúde', icon: 'saude', question: 'Quem participa da oferta de serviços de saúde?',
    uniao: 'Define as políticas nacionais do SUS, regula e fiscaliza (Anvisa, ANS), e cofinancia o sistema por transferências a estados e municípios — além de manter hospitais federais e universitários.',
    estados: 'Organizam a rede regional entre municípios, mantêm hospitais e policlínicas estaduais, e cofinanciam o SUS — sempre em cooperação com a União e os municípios, nunca isoladamente.',
    municipios: 'Executam a atenção básica (UBS), a vigilância sanitária local e grande parte do atendimento direto à população — a porta de entrada do SUS para a maioria dos brasileiros.',
    shared: 'O SUS (Lei 8.080/1990) é um sistema único de gestão tripartite: comissões intergestores (CIT, nacional; CIB, estadual) decidem em conjunto como as responsabilidades se dividem em cada região.',
    href: '/estados#saude' },
  { key: 'educacao', label: 'Educação', icon: 'educacao', question: 'Como as responsabilidades educacionais se distribuem entre União, estados e municípios?',
    uniao: 'Define diretrizes nacionais (como a BNCC), complementa o financiamento das redes mais pobres pelo Fundeb, e mantém universidades e institutos federais.',
    estados: 'Respondem prioritariamente pelo ensino médio e por parte do ensino fundamental, mantendo as redes estaduais de escolas.',
    municipios: 'Respondem prioritariamente pela educação infantil e pelo ensino fundamental — a maior parte das matrículas do país está em redes municipais.',
    shared: 'O regime de colaboração entre as três esferas é previsto na Constituição (art. 211); o Fundeb redistribui recursos entre redes de diferentes municípios e estados conforme o número de matrículas, não por decisão isolada de uma esfera.',
    href: '/estados#educacao' },
  { key: 'seguranca', label: 'Segurança', icon: 'seguranca', question: 'Quem é responsável pela segurança pública no dia a dia?',
    uniao: 'Mantém a Polícia Federal e a Polícia Rodoviária Federal, e coordena nacionalmente o Sistema Único de Segurança Pública (SUSP, Lei 13.675/2018).',
    estados: 'Mantêm a Polícia Civil e a Polícia Militar — o policiamento ostensivo e a investigação criminal cotidianos no Brasil são, em grande parte, responsabilidade estadual.',
    municipios: 'Podem manter guardas municipais, de atuação mais limitada (sem polícia judiciária), voltadas sobretudo à proteção de bens, serviços e instalações municipais.',
    shared: 'O SUSP criou instâncias de cooperação entre as três esferas desde 2018, mas a espinha dorsal da segurança pública no Brasil continua sendo estadual — não há uma força nacional única.',
    href: '/estados#seguranca' },
  { key: 'assistencia', label: 'Assistência social', icon: 'assistencia', question: 'Quem sustenta a rede de proteção social no Brasil?',
    uniao: 'Coordena o Sistema Único de Assistência Social (SUAS) nacionalmente, cofinancia via Fundo Nacional de Assistência Social, e define benefícios como o BPC.',
    estados: 'Oferecem apoio técnico e cofinanciamento regional, com papel mais limitado de execução direta frente aos municípios.',
    municipios: 'Operam os CRAS e CREAS — a porta de entrada da proteção social básica e especializada, atendendo diretamente famílias em situação de vulnerabilidade.',
    shared: 'O cofinanciamento tripartite (União, estados e municípios) é regra no SUAS (Lei 8.742/1993, a LOAS) — nenhuma esfera sustenta a rede sozinha.',
    href: '/estados' },
  { key: 'infraestrutura', label: 'Infraestrutura', icon: 'infraestrutura', question: 'Quem decide e quem presta os serviços de saneamento?',
    uniao: 'Define o marco regulatório nacional do saneamento (Lei 14.026/2020), financia obras estruturantes, e estabelece metas de universalização até 2033.',
    estados: 'Companhias estaduais de saneamento prestam o serviço, por concessão, em grande parte dos municípios brasileiros.',
    municipios: 'São os titulares constitucionais do serviço de saneamento — decidem se operam diretamente, concedem à companhia estadual ou contratam outro operador.',
    shared: 'A titularidade do saneamento é municipal, mas a prestação é frequentemente estadual (ou por consórcio) — por delegação escolhida pelo titular, não por subordinação administrativa.',
    href: '/estados#infraestrutura' },
];

type Params = Record<string, string | string[] | undefined>;
const scalar = (v: string | string[] | undefined) => typeof v === 'string' ? v : undefined;
const INDICATORS = [['populacao', 'População residente'], ['idhm', 'IDHM (2010)']] as const;

export default async function ExecutivoPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const ufParam = scalar(sp.uf);
  const selectedUf = ufParam && isUf(ufParam) ? ufParam.toUpperCase() : undefined;
  const indicator = scalar(sp.indicador) === 'idhm' ? 'idhm' as const : 'populacao' as const;

  const [states, health, hdiBrasil, hdiStates, wellbeing, infraIndicators, orgCrime, idebBrasil,
    bedsHistory, hospitalizationsHistory, flowTerritory, cagedBalSeries, raisStockSeries, cagedAdmSeries,
    worksRegisteredByYear, worksCommittedByYear, worksCompletedByYear, icsapSeries,
    levelOverview, gdpBrasilSeries, hdiGlobal, publicDebt, federalFinancas, federalFinancasHistory,
    idebRaceStage1, idebRaceStage2, idebRaceStage3, gdpPerCapitaAllUfs, bedsPer10kAllUfs, aggressionRateAllUfs,
  ] = await loadExecutivoHubDataCached();

  const totalPop = states.reduce((s, st) => s + (st.population ?? 0), 0);
  const municipalityCount = 5571;

  // "A federação em números" (P14.42): mesma população (totalPop, soma das 27 UFs já calculada
  // acima) sob os 3 níveis do Executivo — o que muda é a divisão entre chefes do executivo e
  // orçamento. Os 3 orçamentos NUNCA se somam entre si (há transferências intergovernamentais,
  // mesma restrição de FIN_RESTRICTIONS em packages/db) — cada card mostra só o total do seu nível.
  const LEVEL_META = [
    { level: 'UNIAO' as const, label: 'União', chiefLabel: 'Presidente', subtitle: 'O governo federal — um único presidente para todo o país.', photo: '/executivo/planalto.jpg', photoAlt: 'Fachada do Palácio do Planalto, sede do Poder Executivo federal, em Brasília', credit: 'Pedro França/Agência Senado · CC BY 2.0' },
    { level: 'ESTADOS' as const, label: 'Estados', chiefLabel: 'Governadores', subtitle: '27 estados e o Distrito Federal, cada um com seu próprio governo.', photo: '/executivo/bandeirantes.jpg', photoAlt: 'Fachada do Palácio dos Bandeirantes, sede do governo do Estado de São Paulo', credit: 'Governo do Estado de SP · CC BY 2.0' },
    { level: 'MUNICIPIOS' as const, label: 'Municípios', chiefLabel: 'Prefeitos', subtitle: '5.571 municípios — a esfera de governo mais próxima do dia a dia.', photo: '/executivo/paco-municipal-sp.jpg', photoAlt: 'Fachada do Paço Municipal de São Paulo, sede da Prefeitura de São Paulo', credit: 'Dornicke · CC BY-SA 4.0' },
  ];
  const levelByCode = new Map(levelOverview.map(l => [l.level, l]));
  const levelCards = LEVEL_META.map(meta => {
    const row = levelByCode.get(meta.level);
    const chiefCount = row?.chiefCount ?? 0;
    const budgetTotal = row ? Number(row.totalBudgetCents) / 100 : null;
    const habitantesPorChefe = chiefCount > 0 ? totalPop / chiefCount : null;
    const orcamentoPerCapita = budgetTotal != null && totalPop > 0 ? budgetTotal / totalPop : null;
    return { ...meta, entityCount: row?.entityCount ?? 0, chiefCount, budgetTotal, entitiesWithBudget: row?.entitiesWithBudget ?? 0,
      minBudgetYear: row?.minBudgetYear ?? null, maxBudgetYear: row?.maxBudgetYear ?? null, habitantesPorChefe, orcamentoPerCapita };
  });
  // Achado real: `loadHdiComparison({level:'BRASIL'})` devolve o próprio Brasil em `.territory` (não em
  // `.brasil`, que fica null quando o território pedido já é o Brasil — ver territory-idhm.ts) — a
  // referência nacional nunca aparecia (bug pré-existente, não desta sessão; corrigido ao descobrir a
  // mesma causa reaparecendo na nova página /executivo/federal).
  const idhmBrasil2010 = hdiBrasil.territory?.points.find(p => p.year === 2010)?.idhm ?? null;
  const rendaBrasil = ((wellbeing?.observations ?? []) as any[]).find(o => o.indicatorCode === 'WB-INC-RDPC-MEAN');
  const esgotoBrasil = infraIndicators.find(i => i.code === 'IES0001');
  const trafficSeries = orgCrime.series.find(s => s.family === 'OC.DRUG.TRAFFICKING_RECORDS');
  const trafficLatest = trafficSeries?.years.filter(y => y.complete).at(-1) ?? null;
  const idebRows = ((idebBrasil?.rows ?? []) as any[]).filter(r => r.dep === 0).sort((a, b) => a.year - b.year);
  const idebRow = idebRows.find(r => r.year === Math.max(...(idebBrasil?.editions ?? [0])));
  const idebYear = idebBrasil ? Math.max(...idebBrasil.editions) : null;

  // EDUCAÇÃO — evolução do Ideb (anos iniciais, todas as redes) por edição; nunca a mesma série do hero.
  const idebChartData = idebRows.map(r => ({ label: String(r.year), value: r.values?.ideb ?? null }));

  // SEGURANÇA — evolução anual dos registros de tráfico (VDE, abrangência Estadual, 27 UFs); anos
  // incompletos (nem todas as 27 UFs × 12 meses) viram lacuna, nunca um valor parcial disfarçado de total.
  const trafficYears = trafficSeries?.years ?? [];
  const trafficTrend = trafficYears.map(y => ({ label: String(y.year), value: y.complete ? y.value : null }));

  // "AS CINCO ÁREAS" — 3 séries históricas reais por setor (P14.43, antes eram 2), cada setor com sua
  // cor de assinatura (mesmas rampas já validadas do produto, reaproveitadas — nunca uma paleta nova):
  // Saúde=verde (`--primary`), Educação=azul, Segurança=vermelho/rose, Desenvolvimento Social=
  // roxo/violet, Infraestrutura=amarelo/amber. Todos os 15 gráficos usam `CompactTrend` (variante
  // pequena de LineChart/AreaTrend, canvas menor, sem rótulo flutuante por ponto) — é essa variante,
  // não o componente de tamanho cheio, que permite 3 por linha em vez de 2 sem forçar rolagem
  // horizontal permanente (o `min-w-[620px]` do LineChart/AreaTrend cheios nunca cabe 3 vezes dentro
  // do `page-shell`, que tem teto de 1200px).
  const MONTH_ABBR = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const yearCoverage = (source: string, data: Array<{ label: string }>) => toChartCoverage('AVAILABLE', source, { from: data[0] ? `${data[0].label}-01-01` : null, to: data.length ? `${data.at(-1)!.label}-12-31` : null, grain: 'year' });
  const monthCoverage = (source: string, data: Array<{ periodStart: string | null }>) => toChartCoverage('AVAILABLE', source, { from: data[0]?.periodStart ?? null, to: data.at(-1)?.periodStart ?? null, grain: 'month' });

  const SAUDE_COLOR = 'var(--primary)';
  const bedsChartData = bedsHistory.map(r => ({ label: String(r.year), value: r.bedsExisting || null }));
  const bedsCoverage = yearCoverage('CNES/DataSUS · vigente em dezembro de cada ano', bedsChartData);
  const aihChartData = hospitalizationsHistory.map(r => ({ label: String(r.year), value: r.aih || null }));
  const aihCoverage = yearCoverage('SIH/DataSUS · internações custeadas pelo SUS', aihChartData);
  // ICSAP: proporção mensal publicada (2013–atual); aqui agregada em média anual simples (não
  // ponderada pelo nº de AIH de cada mês) pra ficar no mesmo grão anual dos outros 2 gráficos de Saúde.
  const icsapByYear = new Map<number, number[]>();
  for (const r of icsapSeries) { if (r.value == null) continue; const y = Number(r.periodStart.slice(0, 4)); if (!icsapByYear.has(y)) icsapByYear.set(y, []); icsapByYear.get(y)!.push(r.value); }
  const icsapChartData = [...icsapByYear.keys()].sort((a, b) => a - b).map(y => { const vals = icsapByYear.get(y)!; return { label: String(y), value: vals.reduce((s, v) => s + v, 0) / vals.length }; });
  const icsapCoverage = yearCoverage('SIH/DataSUS · ICSAP, média simples dos meses do ano', icsapChartData);

  const EDUCACAO_COLOR = 'var(--map-blue-4)';
  const abandonoChartData = (flowTerritory?.series ?? []).map(r => ({ label: String(r.year), value: r.values.ab_fun ?? null }));
  const abandonoCoverage = yearCoverage('INEP · Indicadores Educacionais, ensino fundamental total', abandonoChartData);
  const distorcaoChartData = (flowTerritory?.series ?? []).map(r => ({ label: String(r.year), value: r.values.td_fun ?? null }));
  const distorcaoCoverage = yearCoverage('INEP · Indicadores Educacionais, ensino fundamental total', distorcaoChartData);

  const SEGURANCA_COLOR = 'var(--map-rose-4)';
  const warrantsSeries = orgCrime.series.find(s => s.family === 'OC.ENFORCEMENT.ARREST_WARRANTS_SERVED' && s.source === 'VDE' && s.abrangencia === 'Estadual');
  const warrantsChartData = (warrantsSeries?.years ?? []).map(y => ({ label: String(y.year), value: y.complete ? y.value : null }));
  const warrantsCoverage = yearCoverage('Sinesp VDE · 27 UFs', warrantsChartData);
  const firearmsSeries = orgCrime.series.find(s => s.family === 'OC.WEAPON.FIREARMS_SEIZED' && s.source === 'VDE' && s.abrangencia === 'Estadual');
  const firearmsChartData = (firearmsSeries?.years ?? []).map(y => ({ label: String(y.year), value: y.complete ? y.value : null }));
  const firearmsCoverage = yearCoverage('Sinesp VDE · 27 UFs', firearmsChartData);

  const DEV_SOCIAL_COLOR = 'var(--map-violet-4)';
  const cagedBalChartData = (cagedBalSeries ?? []).map(o => ({ label: o.periodStart ? `${MONTH_ABBR[Number(o.periodStart.slice(5, 7)) - 1]}/${o.periodStart.slice(2, 4)}` : '—', value: o.value }));
  const cagedCoverage = toChartCoverage('AVAILABLE', 'Novo Caged (MTE) · saldo = admissões − desligamentos', { from: (cagedBalSeries ?? [])[0]?.periodStart ?? null, to: (cagedBalSeries ?? []).at(-1)?.periodStart ?? null, grain: 'month' });
  const raisChartData = (raisStockSeries ?? []).map(o => ({ label: o.periodStart?.slice(0, 4) ?? '—', value: o.value }));
  const raisCoverage = yearCoverage('RAIS (MTE) · estoque em 31/12', raisChartData);
  const cagedAdmChartData = (cagedAdmSeries ?? []).map(o => ({ label: o.periodStart ? `${MONTH_ABBR[Number(o.periodStart.slice(5, 7)) - 1]}/${o.periodStart.slice(2, 4)}` : '—', value: o.value }));
  const cagedAdmCoverage = monthCoverage('Novo Caged (MTE) · admissões', cagedAdmSeries ?? []);

  const INFRA_COLOR = 'var(--map-amber-4)';
  const worksRegisteredChartData = worksRegisteredByYear.map(r => ({ label: String(r.year), value: r.count }));
  const worksRegisteredCoverage = yearCoverage('Obrasgov · ano de cadastro', worksRegisteredChartData);
  const worksCommittedChartData = worksCommittedByYear.map(r => ({ label: String(r.year), value: r.committedCents / 100 }));
  const worksCommittedCoverage = yearCoverage('Obrasgov · valor empenhado', worksCommittedChartData);
  const worksCompletedChartData = worksCompletedByYear.map(r => ({ label: String(r.year), value: r.count }));
  const worksCompletedCoverage = yearCoverage('Obrasgov · ano de conclusão efetiva', worksCompletedChartData);

  // 6ª área "Finanças" (P14.49): série 2014–2026 já carregada por `loadFederalFinancasHistory` —
  // mesma fonte que alimenta o aprofundamento de /executivo/federal, só reaproveitada em sparkline.
  const FINANCAS_COLOR = 'var(--map-cyan-4)';
  const finHistYears = federalFinancasHistory.years;
  const finHistLatest = finHistYears.at(-1);
  const despesaPrimariaChartData = finHistYears.map(y => ({ label: String(y.year), value: y.despesaPrimaria?.value ?? null }));
  const despesaPrimariaHistCoverage = yearCoverage('Siconfi · DCA I-D (Total − Juros − Amortização)', despesaPrimariaChartData);
  const receitaPrimariaChartData = finHistYears.map(y => ({ label: String(y.year), value: y.receitaPrimaria?.value ?? null }));
  const receitaPrimariaCoverage = yearCoverage('Siconfi · DCA I-C (Total − Operações de Crédito)', receitaPrimariaChartData);
  const resultadoPrimarioChartData = finHistYears.map(y => ({ label: String(y.year), value: y.resultadoPrimario?.value ?? null }));
  const resultadoPrimarioCoverage = yearCoverage('Resultado primário aproximado (base DCA/Siconfi)', resultadoPrimarioChartData);

  // Mapa único do hero: analítico desde a abertura — colorido pelo indicador selecionado, com legenda real
  // (mandato §14/§15). A versão anterior tinha 2 mapas (um neutro no hero, outro analítico numa seção
  // separada abaixo) — repetição cartográfica sem diferenciação (mandato §16). Agora é um só: a descoberta
  // territorial É o hero, não uma seção depois dele.
  const ufHdi = new Map(hdiStates.map(h => [h.entityId, h.idhm]));
  const stateByUfCode = new Map(states.map(s => [s.ufCode, s.uf]));

  // "Corrida dos Estados" (P14.50): cada leitor `AllUfs` devolve pontos soltos (ufCode × ano × valor);
  // aqui eles viram `RaceEdition[]` — uma edição por ano onde PELO MENOS 1 UF tem valor real (anos em
  // que NENHUMA UF tem dado — ex. 2007/2010/2022/2023 do PIB per capita, sem população oficial de UF
  // nesta base — nunca aparecem como um quadro vazio, nem são inventados).
  const raceUfs = states.map(s => ({ uf: s.uf, name: s.name })).filter(u => u.uf);
  const ufMetaByCode = new Map(states.map(s => [s.ufCode, { uf: s.uf, name: s.name }]));
  function toRaceEditions<T extends { ufCode: number; year: number }>(points: T[], valueOf: (p: T) => number | null): RaceDataset['editions'] {
    const byYear = new Map<number, RaceDataset['editions'][number]>();
    for (const p of points) {
      const meta = ufMetaByCode.get(p.ufCode); if (!meta) continue;
      const value = valueOf(p); if (value == null) continue;
      if (!byYear.has(p.year)) byYear.set(p.year, { year: p.year, bars: [] });
      byYear.get(p.year)!.bars.push({ uf: meta.uf, name: meta.name, value });
    }
    return [...byYear.values()].sort((a, b) => a.year - b.year);
  }
  const RACE_DATASETS: RaceDataset[] = [
    { key: 'ideb-1', group: 'Ideb', area: 'Educação', stageLabel: 'Anos iniciais', unit: 'nota (0–10)', decimals: 1, color: EDUCACAO_COLOR,
      source: 'Fonte: INEP · Ideb, todas as redes; período 2005–2025; grão por edição (bienal).',
      restrictions: ['O Ideb de uma rede não é a média dos Idebs das escolas.', 'A meta oficial só existe até a edição de 2021 — as edições seguintes são comparáveis, mas sem meta própria.'],
      editions: toRaceEditions(idebRaceStage1, p => p.ideb) },
    { key: 'ideb-2', group: 'Ideb', area: 'Educação', stageLabel: 'Anos finais', unit: 'nota (0–10)', decimals: 1, color: EDUCACAO_COLOR,
      source: 'Fonte: INEP · Ideb, todas as redes; período 2005–2025; grão por edição (bienal).',
      restrictions: ['O Ideb de uma rede não é a média dos Idebs das escolas.', 'A meta oficial só existe até a edição de 2021 — as edições seguintes são comparáveis, mas sem meta própria.'],
      editions: toRaceEditions(idebRaceStage2, p => p.ideb) },
    { key: 'ideb-3', group: 'Ideb', area: 'Educação', stageLabel: 'Ensino médio', unit: 'nota (0–10)', decimals: 1, color: EDUCACAO_COLOR,
      source: 'Fonte: INEP · Ideb, todas as redes; período 2005–2025; grão por edição (bienal).',
      restrictions: ['O Ideb de uma rede não é a média dos Idebs das escolas.', 'A meta oficial só existe até a edição de 2021 — as edições seguintes são comparáveis, mas sem meta própria.'],
      editions: toRaceEditions(idebRaceStage3, p => p.ideb) },
    { key: 'pib-percapita', group: 'PIB per capita', area: 'Economia', stageLabel: null, unit: 'R$ por habitante/ano (preços correntes)', decimals: 0, color: INFRA_COLOR,
      source: 'Fonte: IBGE/SIDRA · PIB per capita a preços correntes (nominal); grão anual.',
      restrictions: ['Valor nominal, não ajustado pela inflação: comparar edições distantes exige cautela.', '2007, 2010, 2022 e 2023 não têm estimativa oficial de população por UF nesta base — essas edições não aparecem na corrida (não são zero nem foram reconstruídas).'],
      editions: toRaceEditions(gdpPerCapitaAllUfs, p => p.perCapitaReais) },
    { key: 'leitos-10k', group: 'Leitos hospitalares', area: 'Saúde', stageLabel: null, unit: 'leitos por 10 mil hab.', decimals: 1, color: SAUDE_COLOR,
      source: 'Fonte: CNES/DataSUS · leitos existentes, vigentes em dezembro de cada ano; grão anual.',
      restrictions: ['Leitos de hospital-dia são excluídos; não distingue leitos SUS de particulares.', '2022 e 2023 não têm estimativa oficial de população por UF nesta base — essas edições não aparecem na corrida.'],
      editions: toRaceEditions(bedsPer10kAllUfs, p => p.bedsPer10k) },
    { key: 'seg-agressao', group: 'Mortes por agressão', area: 'Segurança', stageLabel: null, unit: 'mortes por 100 mil hab.', decimals: 1, color: SEGURANCA_COLOR,
      source: 'Fonte: SIM/DATASUS · taxa de mortes por agressão (CID-10 X85–Y09, residência); grão anual.',
      restrictions: ['É mortalidade por causa básica (óbito), não é o crime de homicídio doloso registrado pela polícia (VDE) — as séries não são equivalentes.', '2022 e 2023 não têm estimativa oficial de população por UF nesta base — essas edições não aparecem na corrida.'],
      editions: toRaceEditions(aggressionRateAllUfs, p => p.ratePer100k) },
  ];

  const indicatorValueByUf = new Map<string, number>();
  if (indicator === 'populacao') {
    for (const s of states) if (s.population != null) indicatorValueByUf.set(s.uf, s.population);
  } else {
    for (const [ufCode, idhm] of ufHdi) { const uf = stateByUfCode.get(ufCode); if (uf) indicatorValueByUf.set(uf, idhm); }
  }
  const sortedValues = [...indicatorValueByUf.values()].sort((a, b) => a - b);
  const edges = [0.2, 0.4, 0.6, 0.8].map(q => sortedValues[Math.floor(q * sortedValues.length)] ?? 0);
  const paints = new Map<string, StatePaint>(markupUfs(mapMarkup).map(uf => {
    const value = indicatorValueByUf.get(uf);
    const band = value == null ? -1 : edges.filter(e => value >= e).length;
    const label = indicator === 'populacao' ? `${formatInt(value ?? null)} habitantes` : value != null ? value.toFixed(3) : 's/d';
    return [uf, { fill: band < 0 ? emptyFill : sequentialRamp[band]!, ...(band >= 3 ? { ink: '#fff' } : {}), href: `/executivo?indicador=${indicator}&uf=${uf}#explorar`, title: `${states.find(s => s.uf === uf)?.name ?? uf}: ${label}`, ariaLabel: label }];
  }));
  const analyticalMap = paintStateMap(mapMarkup, paints, { variant: 'exec-analytical-map', emptyFill, description: `Estados coloridos por ${indicator === 'populacao' ? 'população residente' : 'IDHM 2010'}; selecione um estado para ver o valor e abrir o perfil.`, href: uf => `/executivo?indicador=${indicator}&uf=${uf}#explorar` });
  const selectedState = selectedUf ? states.find(s => s.uf === selectedUf) : null;
  const selectedValue = selectedUf ? indicatorValueByUf.get(selectedUf) : undefined;

  const popYear = Math.max(...states.map(s => s.year ?? 0));
  const popCoverage = toChartCoverage('AVAILABLE', 'IBGE · soma das 27 UFs, ano mais recente publicado por UF', { from: `${popYear}-01-01`, to: `${popYear}-12-31`, grain: 'year' });
  const structureCoverage = toChartCoverage('AVAILABLE', 'Catálogo institucional civica_exec', { grain: 'snapshot' });
  const healthCompYear = health.competence != null ? Math.floor(health.competence / 100) : null;
  const healthCompMonth = health.competence != null ? health.competence % 100 : null;
  const healthCoverage = toChartCoverage('AVAILABLE', 'CNES/DataSUS', healthCompYear && healthCompMonth ? { from: `${healthCompYear}-${String(healthCompMonth).padStart(2, '0')}-01`, to: `${healthCompYear}-${String(healthCompMonth).padStart(2, '0')}-28`, grain: 'month' } : { grain: 'snapshot' });

  // "O Brasil em 5 números" (pedido do usuário: "coisa geral mesmo, tipo PIB total, IDH médio") —
  // retrato amplo do país (população/economia/desenvolvimento humano/divisão territorial), não um
  // recorte por área de política pública (isso já é "As cinco áreas", logo abaixo). IDH aqui é o
  // Global (PNUD/ONU, anual, o número internacionalmente reconhecido) — PARALELO ao IDHM (PNUD/IPEA/
  // FJP, decenal 1991-2010) usado no mapa do hero; nunca a mesma série, nunca somados.
  const leitosPorMilHab = totalPop > 0 ? (health.bedsExisting / totalPop) * 1000 : null;
  const gdpBrasilLatest = gdpBrasilSeries?.latest ?? null;
  const hdiGlobalLatest = hdiGlobal.brasil.at(-1) ?? null;
  const debtLatest = publicDebt.latest;
  const debtSub = debtLatest ? `BCB · ${MONTH_ABBR[Number(debtLatest.periodStart.slice(5, 7)) - 1]}/${debtLatest.periodStart.slice(0, 4)}` : 'BCB · —';
  const hubKpis = [
    { id: 'populacao', label: 'População', icon: Users, value: formatInt(totalPop), sub: `IBGE · ${popYear}` },
    { id: 'pib', label: 'PIB total', icon: Wallet, value: gdpBrasilLatest ? moneyCompact.format(gdpBrasilLatest.gdpThousandReais * 1000) : '—', sub: `IBGE/SIDRA · ${gdpBrasilLatest?.year ?? '—'}` },
    { id: 'divida-publica', label: 'Dívida pública', icon: Banknote, value: debtLatest ? `${debtLatest.value.toFixed(1).replace('.', ',')}% do PIB` : '—', sub: debtSub },
    { id: 'idh', label: 'IDH', icon: HeartHandshake, value: hdiGlobalLatest ? hdiGlobalLatest.hdi.toFixed(3).replace('.', ',') : '—', sub: `PNUD/ONU · ${hdiGlobalLatest?.year ?? '—'}` },
    { id: 'municipios', label: 'Municípios', icon: Building2, value: int.format(municipalityCount), sub: '27 UFs + DF · IBGE' },
  ];

  // "Como estão as contas públicas do Brasil?" (P14.46, só União). `despesa` (por função, DCA I-E) já
  // tinha dado desde o P9.5; `receita`/`despesaPorCategoria` (DCA I-C/I-D) são novas — cada uma fica
  // `null` até o Siconfi publicar o exercício, nunca um valor inventado. Função (Previdência, Saúde...)
  // e categoria econômica/GND (Pessoal, Juros...) são eixos DIFERENTES e nunca aparecem na mesma barra
  // empilhada: "Pessoal" atravessa todas as funções, somar as duas contaria dinheiro em dobro.
  const finDespesa = federalFinancas.despesa;
  const finReceita = federalFinancas.receita;
  const funcaoBars = (finDespesa?.porFuncao ?? []).map(f => ({ key: f.code, label: f.label === f.code ? 'Outras funções' : f.label, value: f.value, meta: `${f.percent.toFixed(1).replace('.', ',')}% do total` }));
  // "De onde vem": composição da Receita por origem (nível 2, DCA I-C) — a Despesa por categoria
  // econômica/GND (Pessoal, Juros...) saiu daqui e virou a 6ª área "Finanças" mais abaixo, pra não
  // misturar 3 recortes diferentes (função/origem/categoria) numa visão geral que devia ser enxuta.
  const receitaOrigemBars = (finReceita?.composicao ?? []).map(r => ({ key: r.code, label: r.label, value: r.value, meta: `${r.percent.toFixed(1).replace('.', ',')}% do total` }));
  const finKpis = [
    { id: 'receita-total', label: 'Receita (União)', icon: Wallet, value: finReceita?.total ?? null, kind: 'currency-compact' as const, sub: finReceita ? `Siconfi/DCA I-C · ${finReceita.year}` : 'Siconfi/DCA I-C · sem dado publicado' },
    { id: 'despesa-total', label: 'Despesa total (União)', icon: Banknote, value: finDespesa?.total ?? null, kind: 'currency-compact' as const, sub: finDespesa ? `Siconfi/DCA I-E · ${finDespesa.year}` : 'Siconfi/DCA I-E · —' },
    { id: 'resultado-primario', label: 'Déficit/superávit do ano', icon: Landmark, value: finHistLatest?.resultadoPrimario?.value ?? null, kind: 'currency-compact' as const, sub: finHistLatest?.resultadoPrimario ? `Resultado primário aprox. · ${finHistLatest.year}` : 'Resultado primário aprox. · sem dado publicado' },
    { id: 'divida-acumulada', label: 'Dívida acumulada', icon: Banknote, value: debtLatest?.value ?? null, kind: 'percent-gdp' as const, sub: debtSub },
  ];

  return (
    <main id="conteudo" tabIndex={-1}>
      <section id="explorar" className="page-shell py-4 sm:py-6">
        <div className="relative isolate overflow-hidden rounded-[1.75rem] text-white">
          <div className="absolute inset-0 -z-10 bg-gradient-to-br from-[#0a2f26] via-[#0e4939] to-[#123f33]" />
          <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[0.95fr_1.05fr] lg:gap-8 lg:p-8">
            <div className="flex flex-col justify-center">
              <p className="eyebrow text-white/70">Executivo · Atlas do Brasil</p>
              <h1 className="display-title text-balance mt-2 text-xl leading-[1.1] sm:text-3xl lg:text-[1.95rem]">O Brasil que as políticas públicas revelam.</h1>
              <p className="mt-2 max-w-lg text-xs leading-5 text-white/80 sm:text-sm sm:leading-6">Da escola do seu bairro aos serviços de saúde, da segurança às obras públicas. Selecione um indicador, explore o mapa e compare territórios.</p>
              <form action="/executivo/buscar" method="get" className="mt-3 flex w-full max-w-md gap-2"><label className="sr-only" htmlFor="exec-q">Buscar município ou estado</label><input id="exec-q" name="q" placeholder="Buscar município ou estado" autoComplete="off" className="h-9 min-w-0 flex-1 rounded-full border-0 bg-white px-4 text-sm text-foreground" /><button type="submit" className="h-9 shrink-0 rounded-full bg-white px-5 text-sm font-bold text-primary">Buscar</button></form>
              <form action="/executivo" className="mt-2 flex flex-wrap items-center gap-2">
                {selectedUf && <input type="hidden" name="uf" value={selectedUf} />}
                <label htmlFor="indicador" className="text-[0.7rem] font-bold text-white/70">Indicador do mapa</label>
                <select id="indicador" name="indicador" defaultValue={indicator} className="h-7 rounded-full border border-white/25 bg-white/10 px-2.5 text-xs text-white [color-scheme:dark]">
                  {INDICATORS.map(([v, l]) => <option key={v} value={v} className="text-foreground">{l}</option>)}
                </select>
                <button type="submit" className="h-7 rounded-full border border-white/35 px-3 text-xs font-bold text-white hover:bg-white/10">Aplicar</button>
              </form>
              <div className="mt-2 flex flex-wrap gap-1.5">{Object.values(THEME_META).map(m => <Link key={m.anchor} href={`#${m.anchor}`} className="rounded-full border border-white/25 px-2.5 py-0.5 text-[0.68rem] font-bold text-white/85 hover:bg-white/10">{m.label}</Link>)}</div>
              <Link href="/executivo/federal" className="focus-ring mt-2 inline-flex items-center gap-1 text-xs font-bold text-white underline underline-offset-2">Ver o perfil do Governo Federal (presidente, IDH Global, PISA) →</Link>
            </div>

            <div className="flex h-full flex-col rounded-2xl bg-white/[0.05] p-4 ring-1 ring-inset ring-white/10 sm:p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-[0.68rem] font-bold uppercase tracking-wider text-white/60">{indicator === 'populacao' ? 'População residente' : 'IDHM 2010'}</p>
                <p className="text-[0.68rem] text-white/45">{indicator === 'populacao' ? `IBGE · ${popYear}` : 'PNUD/IPEA/FJP · 2010'}</p>
              </div>
              <div className="mt-2 flex flex-1 flex-col items-center justify-center gap-4 sm:flex-row">
                <div className={`w-full shrink-0 ${selectedState ? 'max-w-[210px] sm:max-w-[230px]' : 'max-w-[230px] sm:max-w-[260px]'}`}>
                  <div dangerouslySetInnerHTML={{ __html: analyticalMap }} />
                  <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[0.6rem] text-white/55">
                    {sequentialRamp.map((c, i) => <span key={i} className="inline-flex items-center gap-1"><span className="inline-block size-2 rounded-sm" style={{ background: c }} /> {['menor', '', '', '', 'maior'][i] || `faixa ${i + 1}`}</span>)}
                  </div>
                </div>
                {selectedState && (
                  <div className="w-full min-w-0 rounded-xl border border-white/10 bg-black/10 p-4 sm:max-w-xs">
                    <p className="text-[0.68rem] font-bold uppercase text-white/55">{selectedState.name}</p>
                    <p className="mt-1 text-2xl font-black">{indicator === 'populacao' ? formatInt(selectedValue ?? null) : selectedValue != null ? selectedValue.toFixed(3) : '—'}</p>
                    <p className="mt-0.5 text-[0.68rem] text-white/55">{indicator === 'populacao' ? `habitantes · ${selectedState.year}` : 'IDHM · 2010'}{indicator === 'idhm' && idhmBrasil2010 != null ? ` · Brasil ${idhmBrasil2010.toFixed(3)}` : ''}</p>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[0.68rem]">
                      <Link href={`/estados/${selectedState.uf}`} className="font-bold text-white underline">Ver perfil</Link>
                      <Link href={`/estados/${selectedState.uf}#atlas`} className="font-bold text-white underline">Abrir Atlas Vivo</Link>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
          <details className="border-t border-white/10 bg-black/15 px-6 py-3.5 text-sm text-white/80 sm:px-10">
            <summary className="cursor-pointer font-bold text-white">Ver todos os estados em tabela</summary>
            <div className="mt-3 overflow-x-auto rounded-xl bg-white/5">
              <table className="w-full min-w-[480px] text-left text-sm"><thead><tr><th className="px-4 py-2">UF</th><th className="px-4 py-2">Estado</th><th className="px-4 py-2 text-right">Valor</th><th className="px-4 py-2 text-right">Perfil</th></tr></thead>
                <tbody>{states.map(s => { const v = indicatorValueByUf.get(s.uf); return <tr key={s.uf} className="border-t border-white/10"><td className="px-4 py-2 font-bold">{s.uf}</td><td className="px-4 py-2">{s.name}</td><td className="px-4 py-2 text-right tabular-nums">{v == null ? '—' : indicator === 'populacao' ? formatInt(v) : v.toFixed(3)}</td><td className="px-4 py-2 text-right"><Link href={`/estados/${s.uf}`} className="font-bold text-white underline">Abrir</Link></td></tr>; })}</tbody>
              </table>
            </div>
          </details>
        </div>
      </section>

      <section className="border-t bg-card py-10">
        <div className="page-shell">
          <div className="flex items-start gap-3">
            <Globe className="mt-1 shrink-0 text-primary" aria-hidden />
            <div>
              <h2 className="text-3xl font-black tracking-tight">O Brasil em 5 números</h2>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Um retrato rápido do país — população, economia e desenvolvimento humano, direto das fontes oficiais.</p>
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {hubKpis.map(k => (
              <div key={k.id} className="rounded-2xl border bg-background p-4">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground"><k.icon size={13} aria-hidden /> {k.label}</span>
                <strong className="display-title mt-1.5 block text-2xl leading-none">{k.value}</strong>
                <span className="mt-1.5 block text-xs text-muted-foreground">{k.sub}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border-t bg-card py-10">
        <div className="page-shell">
          <div className="flex items-start gap-3">
            <Building2 className="mt-1 shrink-0 text-primary" aria-hidden />
            <div>
              <h2 className="text-3xl font-black tracking-tight">A federação em números</h2>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">União, estados e municípios governam a mesma população. O que muda é a divisão entre chefes do executivo e orçamento de cada nível.</p>
            </div>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            {levelCards.map(c => (
              <div key={c.level} className="flex flex-col rounded-2xl border bg-background">
                <div className="relative h-36 w-full overflow-hidden rounded-t-2xl bg-muted">
                  <Image src={c.photo} alt={c.photoAlt} fill sizes="(min-width: 1024px) 33vw, 100vw" className="object-cover" />
                  <span className="absolute bottom-1 right-1.5 rounded bg-black/55 px-1.5 py-0.5 text-[0.55rem] leading-none text-white/85">Foto: {c.credit}</span>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="display-title text-xl leading-tight">{c.label}</h3>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground">{int.format(c.entityCount)} {c.entityCount === 1 ? 'ente' : 'entes'}</span>
                      <details className="group relative">
                        <summary className="focus-ring grid size-6 cursor-pointer list-none place-items-center rounded-full text-muted-foreground hover:text-primary"><CircleHelp size={16} aria-hidden /><span className="sr-only">Ressalvas sobre estes números</span></summary>
                        <div className="absolute right-0 top-full z-10 mt-2 w-64 max-w-[80vw] rounded-xl border bg-card p-3 text-xs font-normal leading-5 text-muted-foreground shadow-xl">
                          {c.level === 'UNIAO' && <>Inclui Previdência, transferências a estados/municípios e serviço da dívida — não é "tamanho do governo". Os 3 orçamentos desta seção não se somam entre si: parte da despesa da União é transferência que reaparece na despesa de estados e municípios.</>}
                          {c.level === 'ESTADOS' && <>Os {c.entitiesWithBudget} estados publicaram o exercício de {c.maxBudgetYear} — mesmo ano em todos.</>}
                          {c.level === 'MUNICIPIOS' && <>{int.format(c.entitiesWithBudget)} dos {int.format(c.entityCount)} municípios têm orçamento publicado — nem todos no mesmo exercício (a maioria em {c.maxBudgetYear}). {int.format(c.chiefCount)} têm prefeito vigente resolvido (ciclo 2024); os demais (DF, Fernando de Noronha, eleições anuladas sem suplementar) não entram na contagem.</>}
                        </div>
                      </details>
                    </div>
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{c.subtitle}</p>

                  <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 border-t pt-4">
                    <div className="min-w-0">
                      <span className="flex items-center gap-1 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground"><Users size={13} aria-hidden /> {c.chiefLabel} em exercício</span>
                      <strong className="display-title mt-1 block text-xl leading-none">{int.format(c.chiefCount)}</strong>
                    </div>
                    <div className="min-w-0">
                      <span className="flex items-center gap-1 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground"><Globe size={13} aria-hidden /> População sob este nível</span>
                      <strong className="display-title mt-1 block text-xl leading-none">{formatInt(totalPop)}</strong>
                      <span className="mt-1 block text-[0.65rem] text-muted-foreground">mesma nos 3 níveis</span>
                    </div>
                    <div className="min-w-0">
                      <span className="flex items-center gap-1 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground"><Wallet size={13} aria-hidden /> Orçamento total anual</span>
                      <strong className="display-title mt-1 block text-xl leading-none">{c.budgetTotal != null ? moneyCompact.format(c.budgetTotal) : '—'}</strong>
                      <span className="mt-1 block text-[0.65rem] text-muted-foreground">empenhado, {c.minBudgetYear === c.maxBudgetYear ? c.minBudgetYear : `${c.minBudgetYear}–${c.maxBudgetYear}`}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="flex items-center gap-1 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground"><Landmark size={13} aria-hidden /> Habitantes por chefe</span>
                      <strong className="display-title mt-1 block text-xl leading-none">{c.habitantesPorChefe != null ? formatInt(Math.round(c.habitantesPorChefe)) : '—'}</strong>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-3">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground"><Banknote size={14} aria-hidden /> Orçamento per capita</span>
                    <strong className="display-title text-lg leading-none">{c.orcamentoPerCapita != null ? money.format(c.orcamentoPerCapita) : '—'}</strong>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Siconfi, DCA Anexo I-E (orçamento) · TSE (chefes do executivo) · IBGE (população).</p>
        </div>
      </section>

      <section className="border-t bg-card py-10">
        <div className="page-shell">
          <div className="flex items-start gap-3">
            <Landmark className="mt-1 shrink-0 text-primary" aria-hidden />
            <div>
              <h2 className="text-3xl font-black tracking-tight">De onde vem e para onde vai o dinheiro</h2>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">O orçamento do Governo Federal — receita por origem e despesa por função. Aprofunde (séries históricas, Resultado Primário, Juros x Dívida) na área <Link href="#financas" className="font-bold underline">Finanças</Link>, logo abaixo.</p>
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {finKpis.map(k => (
              <div key={k.id} className="rounded-2xl border bg-background p-4">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted-foreground"><k.icon size={13} aria-hidden /> {k.label}</span>
                <strong className="display-title mt-1.5 block text-2xl leading-none">{k.value != null ? <AnimatedNumber value={k.value} kind={k.kind} /> : '—'}</strong>
                <span className="mt-1.5 block text-xs text-muted-foreground">{k.sub}</span>
              </div>
            ))}
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <RankedBars title="De onde vem?" items={receitaOrigemBars} formatValue={moneyCompact.format} limit={7} coverage={finReceita ? toChartCoverage('AVAILABLE', 'Siconfi · DCA Anexo I-C, receitas brutas realizadas', { from: `${finReceita.year}-01-01`, to: `${finReceita.year}-12-31`, grain: 'year' }) : toChartCoverage('NOT_PUBLISHED', 'Siconfi · DCA Anexo I-C')} />
            <RankedBars title="Pra onde vai?" items={funcaoBars} formatValue={moneyCompact.format} limit={7} coverage={finDespesa ? toChartCoverage('AVAILABLE', 'Siconfi · DCA Anexo I-E, empenhada', { from: `${finDespesa.year}-01-01`, to: `${finDespesa.year}-12-31`, grain: 'year' }) : toChartCoverage('NOT_PUBLISHED', 'Siconfi · DCA Anexo I-E')} />
          </div>
          <p className="mt-4 text-xs leading-5 text-muted-foreground">Receita por ORIGEM (acima, à esquerda) e despesa por FUNÇÃO (à direita) são recortes independentes da mesma União — nunca somados entre si, nem com a despesa por categoria econômica (Pessoal, Juros...), que vive na área Finanças abaixo. "Despesa primária" é o total menos Juros e Amortização da Dívida — a parcela comparável ano a ano, já que a União toma empréstimo novo (vira receita) e amortiza dívida velha (vira despesa) no mesmo exercício, o que infla os dois totais brutos. Estágio empenhado (não é o mesmo que pago). Fonte: Siconfi/Tesouro Nacional, declaração anual (DCA).</p>
        </div>
      </section>

      <section className="page-shell py-12">
        <p className="eyebrow">Políticas públicas na prática</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight">Quem cuida de quê no Brasil?</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Escolha uma área de política pública e veja como União, estados e municípios participam dela — a maioria das políticas é execução compartilhada, não de uma única esfera isolada.</p>
        <div className="mt-6"><FederativeExplorer areas={FEDERATIVE_AREAS} /></div>
      </section>

      <section className="border-t bg-card py-12">
        <div className="page-shell">
          <p className="eyebrow">Políticas públicas na prática</p>
          <h2 className="mt-2 text-3xl font-black tracking-tight">As áreas da gestão pública</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Seis maneiras diferentes de compreender a realidade brasileira — cada área com sua cor, sua pergunta e sua própria história ao longo do tempo, nunca números intercambiáveis com ícones diferentes.</p>
          <div className="mt-8 space-y-6">
            <details id="saude" open className="scroll-mt-24 group rounded-3xl border bg-background p-6 sm:p-8" style={{ borderTopColor: SAUDE_COLOR, borderTopWidth: 4 }}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="flex items-center gap-2" style={{ color: SAUDE_COLOR }}><HeartPulse size={20} aria-hidden /><p className="eyebrow" style={{ color: SAUDE_COLOR }}>Saúde</p></div>
                <ChevronDown size={18} className="shrink-0 text-muted-foreground transition group-open:rotate-180" aria-hidden />
              </summary>
              <h3 className="mt-1 text-2xl font-black">{THEME_META.saude!.question}</h3>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
                <div><strong className="display-title text-3xl tabular-nums">{leitosPorMilHab != null ? leitosPorMilHab.toFixed(2) : '—'}</strong><span className="ml-1.5 text-sm text-muted-foreground">leitos por mil hab.</span></div>
                <div><strong className="display-title text-3xl tabular-nums">{int.format(health.hospitals)}</strong><span className="ml-1.5 text-sm text-muted-foreground">hospitais no cadastro</span></div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">CNES/DataSUS, competência {health.competence}</p>
              <div className="mt-5">
                <ScrollyChart
                  steps={[
                    { id: 'leitos', title: 'Quantos leitos o país tem', text: 'Soma nacional de leitos vigentes em dezembro de cada ano, pelo cadastro CNES — leitos de hospital-dia ficam de fora da contagem.' },
                    { id: 'internacoes', title: 'Quantas internações o SUS pagou', text: 'Só procedimentos custeados pelo SUS (SIH/AIH) — não inclui atendimento particular nem de planos de saúde; o ano corrente ainda aparece parcial.' },
                    { id: 'icsap', title: 'Quanta internação seria evitável com atenção básica', text: 'ICSAP mede a proporção de internações por condições sensíveis à atenção primária — é um indicador de cobertura da atenção básica, não "internação evitável" em sentido literal, e não é padronizado por idade.' },
                  ]}
                  charts={[
                    <CompactTrend key="leitos" title="Leitos existentes no país, por ano" data={bedsChartData} coverage={bedsCoverage} color={SAUDE_COLOR} />,
                    <CompactTrend key="internacoes" title="Internações custeadas pelo SUS, por ano" data={aihChartData} coverage={aihCoverage} color={SAUDE_COLOR} />,
                    <CompactTrend key="icsap" title="Internações evitáveis (ICSAP), por ano" data={icsapChartData} coverage={icsapCoverage} color={SAUDE_COLOR} suffix="%" />,
                  ]}
                />
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">Leitos: soma nacional vigente em dezembro de cada ano (cadastro CNES; leitos de hospital-dia excluídos). Internações: SIH/AIH, só procedimentos custeados pelo SUS — não inclui atendimento particular nem de planos de saúde; o ano corrente aparece parcial. ICSAP: proporção de internações por condições sensíveis à atenção primária — mede cobertura de atenção básica, não "internações evitáveis" em sentido literal; não é taxa padronizada por idade.</p>
              <Link href={selectedUf ? `/estados/${selectedUf}#saude` : '/estados'} className="focus-ring mt-4 inline-flex items-center gap-1 text-sm font-bold" style={{ color: SAUDE_COLOR }}>Explorar Saúde →</Link>
            </details>

            <details id="educacao" open className="scroll-mt-24 group rounded-3xl border bg-background p-6 sm:p-8" style={{ borderTopColor: EDUCACAO_COLOR, borderTopWidth: 4 }}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="flex items-center gap-2" style={{ color: EDUCACAO_COLOR }}><GraduationCap size={20} aria-hidden /><p className="eyebrow" style={{ color: EDUCACAO_COLOR }}>Educação</p></div>
                <ChevronDown size={18} className="shrink-0 text-muted-foreground transition group-open:rotate-180" aria-hidden />
              </summary>
              <h3 className="mt-1 text-2xl font-black">{THEME_META.educacao!.question}</h3>
              <div className="mt-3"><strong className="display-title text-3xl tabular-nums">{idebRow ? String(idebRow.values.ideb) : '—'}</strong><span className="ml-1.5 text-sm text-muted-foreground">Ideb, anos iniciais{idebYear ? ` (${idebYear})` : ''}</span></div>
              <div className="mt-5">
                <ScrollyChart
                  steps={[
                    { id: 'ideb', title: 'Como anda o aprendizado', text: 'Ideb dos anos iniciais, todas as redes — o Ideb de uma rede não é a média dos Idebs das escolas; a meta oficial só existe até a edição de 2021 (2023 e 2025 são comparáveis, mas sem meta própria).' },
                    { id: 'abandono', title: 'Quem está saindo da escola', text: 'Taxa de abandono do ensino fundamental total (anos iniciais + finais) — uma taxa de rendimento, diferente da distorção idade-série.' },
                    { id: 'distorcao', title: 'Quem está atrasado na série', text: '% de alunos com 2 ou mais anos de atraso para a série esperada — sem dado em 2013-2014, porque a planilha da fonte não traz essa coluna nesses anos.' },
                  ]}
                  charts={[
                    <CompactTrend key="ideb" title="Ideb, anos iniciais, por edição (todas as redes)" data={idebChartData} coverage={toChartCoverage('AVAILABLE', 'INEP · Ideb, todas as redes', { from: '2005-01-01', to: `${idebYear ?? 2025}-12-31`, grain: 'year' })} color={EDUCACAO_COLOR} min={0} max={10} />,
                    <CompactTrend key="abandono" title="Taxa de abandono, ensino fundamental, por ano" data={abandonoChartData} coverage={abandonoCoverage} color={EDUCACAO_COLOR} suffix="%" />,
                    <CompactTrend key="distorcao" title="Taxa de distorção idade-série, por ano" data={distorcaoChartData} coverage={distorcaoCoverage} color={EDUCACAO_COLOR} suffix="%" />,
                  ]}
                />
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">O Ideb de uma rede não é a média dos Idebs das escolas; a meta oficial só existe até a edição de 2021 — 2023 e 2025 são comparáveis às anteriores, mas sem meta própria. Abandono é uma taxa de rendimento (diferente de distorção idade-série), do ensino fundamental total (anos iniciais + finais). Distorção idade-série: % de alunos com 2+ anos de atraso para a série — sem dado em 2013-2014 (planilha da fonte não traz a coluna nesses anos).</p>
              <Link href={selectedUf ? `/estados/${selectedUf}#educacao` : '/estados'} className="focus-ring mt-4 inline-flex items-center gap-1 text-sm font-bold" style={{ color: EDUCACAO_COLOR }}>Explorar Educação →</Link>
            </details>

            <details id="seguranca" open className="scroll-mt-24 group rounded-3xl border bg-background p-6 sm:p-8" style={{ borderTopColor: SEGURANCA_COLOR, borderTopWidth: 4 }}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="flex items-center gap-2" style={{ color: SEGURANCA_COLOR }}><ShieldAlert size={20} aria-hidden /><p className="eyebrow" style={{ color: SEGURANCA_COLOR }}>Segurança</p></div>
                <ChevronDown size={18} className="shrink-0 text-muted-foreground transition group-open:rotate-180" aria-hidden />
              </summary>
              <h3 className="mt-1 text-2xl font-black">{THEME_META.seguranca!.question}</h3>
              <div className="mt-3"><strong className="display-title text-3xl tabular-nums">{trafficLatest ? int.format(trafficLatest.value) : '—'}</strong><span className="ml-1.5 text-sm text-muted-foreground">registros de tráfico{trafficLatest ? ` (${trafficLatest.year})` : ''}</span></div>
              <div className="mt-5">
                <ScrollyChart
                  steps={[
                    { id: 'trafico', title: 'Quantos registros de tráfico a polícia fez', text: 'Atividade policial registrada (Sinesp VDE, 27 UFs) — mais registros pode refletir mais notificação ou mais policiamento, não necessariamente mais tráfico de fato.' },
                    { id: 'mandados', title: 'Quantos mandados de prisão foram cumpridos', text: 'Um ato processual — não é prova de organização criminosa nem mede a criminalidade em si.' },
                    { id: 'armas', title: 'Quantas armas foram apreendidas', text: 'Soma de todos os tipos de arma apreendidos; não inclui recolhimento administrativo, entrega voluntária, posse ou porte legal.' },
                  ]}
                  charts={[
                    <CompactTrend key="trafico" area title="Registros de tráfico de drogas, por ano" data={trafficTrend} coverage={toChartCoverage('AVAILABLE', 'Sinesp VDE · 27 UFs', { from: trafficYears[0] ? `${trafficYears[0].year}-01-01` : null, to: trafficYears.length ? `${trafficYears.at(-1)!.year}-12-31` : null, grain: 'year' })} color={SEGURANCA_COLOR} badge="Atividade policial, não extensão real do tráfico" />,
                    <CompactTrend key="mandados" area title="Mandados de prisão cumpridos, por ano" data={warrantsChartData} coverage={warrantsCoverage} color={SEGURANCA_COLOR} badge="Ato processual, não prova de organização criminosa" />,
                    <CompactTrend key="armas" area title="Armas de fogo apreendidas, por ano" data={firearmsChartData} coverage={firearmsCoverage} color={SEGURANCA_COLOR} badge="Apreensão registrada, não recolhimento voluntário" />,
                  ]}
                />
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">Fonte estadual (Sinesp VDE, 27 UFs) — Polícia Federal/PRF têm séries próprias, não somadas aqui. Mais registros pode refletir mais notificação ou mais policiamento, não necessariamente mais crime. Armas apreendidas: soma de todos os tipos informados; não inclui recolhimento administrativo, entrega voluntária, posse ou porte.</p>
              <Link href={selectedUf ? `/estados/${selectedUf}#seguranca` : '/estados'} className="focus-ring mt-4 inline-flex items-center gap-1 text-sm font-bold" style={{ color: SEGURANCA_COLOR }}>Explorar Segurança →</Link>
            </details>

            <details id="bem-estar" open className="scroll-mt-24 group rounded-3xl border bg-background p-6 sm:p-8" style={{ borderTopColor: DEV_SOCIAL_COLOR, borderTopWidth: 4 }}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="flex items-center gap-2" style={{ color: DEV_SOCIAL_COLOR }}><HeartHandshake size={20} aria-hidden /><p className="eyebrow" style={{ color: DEV_SOCIAL_COLOR }}>Desenvolvimento Social</p></div>
                <ChevronDown size={18} className="shrink-0 text-muted-foreground transition group-open:rotate-180" aria-hidden />
              </summary>
              <h3 className="mt-1 text-2xl font-black">{THEME_META['bem-estar']!.question}</h3>
              {rendaBrasil && <div className="mt-3"><strong className="display-title text-3xl tabular-nums">{money.format(rendaBrasil.value)}</strong><span className="ml-1.5 text-sm text-muted-foreground">renda domiciliar per capita{rendaBrasil.periodStart ? ` (${String(rendaBrasil.periodStart).slice(0, 4)})` : ''}</span></div>}
              <div className="mt-5">
                <ScrollyChart
                  steps={[
                    { id: 'saldo', title: 'O mercado de trabalho formal está criando ou destruindo vagas', text: 'Saldo do Novo Caged (admissões menos desligamentos) — mede o fluxo mensal, não o estoque total de empregos.' },
                    { id: 'rais', title: 'Quantos vínculos formais existem', text: 'Estoque anual da RAIS — uma foto do fim do ano, diferente do saldo mensal do Caged; as duas nunca devem ser somadas.' },
                    { id: 'admissoes', title: 'Quantas admissões o mercado formal fez', text: 'Admissões brutas do Caged, sem descontar desligamentos — por isso é sempre maior que o saldo.' },
                  ]}
                  charts={[
                    <CompactTrend key="saldo" title="Saldo do mercado de trabalho formal, por mês" data={cagedBalChartData} coverage={cagedCoverage} color={DEV_SOCIAL_COLOR} />,
                    <CompactTrend key="rais" title="Vínculos formais ativos (RAIS), por ano" data={raisChartData} coverage={raisCoverage} color={DEV_SOCIAL_COLOR} />,
                    <CompactTrend key="admissoes" title="Admissões no mercado formal, por mês" data={cagedAdmChartData} coverage={cagedAdmCoverage} color={DEV_SOCIAL_COLOR} />,
                  ]}
                />
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">Saldo do Novo Caged (admissões menos desligamentos), admissões (bruto) e estoque anual da RAIS são 3 medidas diferentes, nunca somadas entre si. CadÚnico, Bolsa Família e BPC ainda não têm fonte agregada publicável nesta base.</p>
              <Link href={selectedUf ? `/estados/${selectedUf}#bem-estar` : '/estados'} className="focus-ring mt-4 inline-flex items-center gap-1 text-sm font-bold" style={{ color: DEV_SOCIAL_COLOR }}>Explorar Desenvolvimento Social →</Link>
            </details>

            <details id="infraestrutura" open className="scroll-mt-24 group rounded-3xl border bg-background p-6 sm:p-8" style={{ borderTopColor: INFRA_COLOR, borderTopWidth: 4 }}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="flex items-center gap-2" style={{ color: INFRA_COLOR }}><Route size={20} aria-hidden /><p className="eyebrow" style={{ color: INFRA_COLOR }}>Infraestrutura</p></div>
                <ChevronDown size={18} className="shrink-0 text-muted-foreground transition group-open:rotate-180" aria-hidden />
              </summary>
              <h3 className="mt-1 text-2xl font-black">{THEME_META.infraestrutura!.question}</h3>
              <div className="mt-3"><strong className="display-title text-3xl tabular-nums">{esgotoBrasil ? <CitedNumber source={`Fonte: SNIS (Sistema Nacional de Informações sobre Saneamento), referência ${esgotoBrasil.referenceYear}. Cobertura declarada pelos prestadores de serviço — pode não refletir áreas não atendidas por operador cadastrado.`} href="/metodologia">{`${Number(esgotoBrasil.value).toFixed(1)}%`}</CitedNumber> : '—'}</strong><span className="ml-1.5 text-sm text-muted-foreground">domicílios com rede coletora de esgoto{esgotoBrasil ? ` (SNIS, ${esgotoBrasil.referenceYear})` : ''}</span></div>
              <div className="mt-5">
                <ScrollyChart
                  steps={[
                    { id: 'cadastradas', title: 'Quantas obras entraram no radar', text: 'Obras públicas cadastradas no Obrasgov, por ano — cadastrada não é o mesmo que concluída.' },
                    { id: 'empenhado', title: 'Quanto foi empenhado nessas obras', text: 'Valor empenhado é só o 1º de 5 estágios (planejado, contratado, empenhado, liquidado, pago) — nunca despesa já realizada.' },
                    { id: 'concluidas', title: 'Quantas obras foram concluídas de fato', text: 'Ano da data efetiva de término; datas de conclusão no futuro (erro de cadastro na própria fonte) foram excluídas.' },
                  ]}
                  charts={[
                    <CompactTrend key="cadastradas" title="Obras públicas cadastradas, por ano" data={worksRegisteredChartData} coverage={worksRegisteredCoverage} color={INFRA_COLOR} />,
                    <CompactTrend key="empenhado" title="Valor empenhado em obras públicas, por ano (R$)" data={worksCommittedChartData} coverage={worksCommittedCoverage} color={INFRA_COLOR} />,
                    <CompactTrend key="concluidas" title="Obras públicas concluídas, por ano" data={worksCompletedChartData} coverage={worksCompletedCoverage} color={INFRA_COLOR} />,
                  ]}
                />
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">Água, esgoto e resíduos (SNIS/SINISA) têm só 1 período publicado no nível Brasil — por isso a história aqui é das obras públicas (Obrasgov). Obra cadastrada não é obra concluída; valor empenhado é o 1º de 5 estágios (planejado, contratado, empenhado, liquidado, pago) — nunca despesa já realizada. Concluídas: ano da data efetiva de término; datas de conclusão no futuro (erro de cadastro na fonte) foram excluídas.</p>
              <Link href={selectedUf ? `/estados/${selectedUf}#infraestrutura` : '/estados'} className="focus-ring mt-4 inline-flex items-center gap-1 text-sm font-bold" style={{ color: INFRA_COLOR }}>Explorar Infraestrutura →</Link>
            </details>

            <details id="financas" open className="scroll-mt-24 group rounded-3xl border bg-background p-6 sm:p-8" style={{ borderTopColor: FINANCAS_COLOR, borderTopWidth: 4 }}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                <div className="flex items-center gap-2" style={{ color: FINANCAS_COLOR }}><Landmark size={20} aria-hidden /><p className="eyebrow" style={{ color: FINANCAS_COLOR }}>Finanças</p></div>
                <ChevronDown size={18} className="shrink-0 text-muted-foreground transition group-open:rotate-180" aria-hidden />
              </summary>
              <h3 className="mt-1 text-2xl font-black">Como estão as contas públicas do Brasil, ano a ano?</h3>
              <div className="mt-3"><strong className="display-title text-3xl tabular-nums">{finHistLatest?.resultadoPrimario ? <CitedNumber source="APROXIMADO: Receita Primária − Despesa Primária, a partir da DCA do Siconfi (regime de competência/empenhado) — NÃO é o Resultado Primário do Governo Central publicado pelo Tesouro Nacional (RTN), que usa regime de caixa. Os dois números não precisam coincidir." href="/metodologia">{moneyCompact.format(finHistLatest.resultadoPrimario.value)}</CitedNumber> : '—'}</strong><span className="ml-1.5 text-sm text-muted-foreground">resultado primário aproximado{finHistLatest ? ` (${finHistLatest.year})` : ''}</span></div>
              <div className="mt-5">
                <ScrollyChart
                  steps={[
                    { id: 'receita', title: 'Quanto a União arrecadou', text: 'Receita Primária: tudo que entra no caixa da União, exceto Operações de Crédito (um empréstimo novo não é receita, é dívida).' },
                    { id: 'despesa', title: 'Quanto a União gastou', text: 'Despesa Primária: tudo que sai do caixa, exceto Juros e Amortização da Dívida — essas duas saem à parte, no serviço da dívida.' },
                    { id: 'resultado', title: 'O que sobrou (ou faltou)', text: 'Resultado Primário aproximado = Receita Primária − Despesa Primária. Positivo é superávit, negativo é déficit — aproximado porque usa a DCA do Siconfi (regime de competência/empenhado), não o RTN oficial do Tesouro (regime de caixa).' },
                  ]}
                  charts={[
                    <CompactTrend key="receita" title="Receita primária da União, por ano" data={receitaPrimariaChartData} coverage={receitaPrimariaCoverage} color={FINANCAS_COLOR} />,
                    <CompactTrend key="despesa" title="Despesa primária da União, por ano" data={despesaPrimariaChartData} coverage={despesaPrimariaHistCoverage} color={FINANCAS_COLOR} />,
                    <CompactTrend key="resultado" title="Resultado primário aproximado, por ano" data={resultadoPrimarioChartData} coverage={resultadoPrimarioCoverage} color={FINANCAS_COLOR} badge="Base DCA/Siconfi, não é o RTN oficial" />,
                  ]}
                />
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">Resultado primário APROXIMADO (Receita Primária − Despesa Primária), a partir da DCA do Siconfi em regime de competência/empenhado — NÃO é o Resultado Primário do Governo Central publicado mensalmente pelo Tesouro Nacional (RTN), que usa regime de caixa e ajustes próprios; os dois números não precisam coincidir. Receita Primária exclui Operações de Crédito (empréstimo novo); Despesa Primária exclui Juros e Amortização da Dívida. Só dado da União — sem comparação por estado.</p>
              <Link href="/executivo/federal/financas" className="focus-ring mt-4 inline-flex items-center gap-1 text-sm font-bold" style={{ color: FINANCAS_COLOR }}>Explorar Finanças →</Link>
            </details>
          </div>
        </div>
      </section>

      <section className="page-shell py-12">
        <p className="eyebrow">Políticas públicas na prática</p>
        <h2 className="mt-2 text-3xl font-black tracking-tight">A corrida dos estados</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">As 27 UFs disputando posição, edição a edição, em 4 índices nacionais diferentes — escolha um índice (e, no Ideb, a etapa) e veja seu estado subir ou cair no ranking ao longo do tempo.</p>
        <div className="mt-6"><StateRace datasets={RACE_DATASETS} ufs={raceUfs} /></div>
      </section>

      <section className="border-t bg-card py-10">
        <div className="page-shell">
          <h2 className="text-xl font-black">Fontes, cobertura e transparência</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Cada número desta página tem fonte, período e cobertura declarados — nenhum total nacional é calculado sem metodologia verificável.</p>
          <div className="mt-4"><JudiciaryAvailabilityNote availability="AVAILABLE" source="IBGE · IBGE/SIDRA · INEP · DataSUS/CNES · SNIS · Sinesp VDE · PNUD/IPEA/FJP · PNUD/ONU · Banco Central (SGS)" limitations={['População: soma das 27 UFs, ano mais recente publicado por UF, não necessariamente o mesmo ano em todas', 'IDHM (mapa): decenal (1991/2000/2010); não há edição 2021 nesta base — já o IDH em "O Brasil em 5 números" é o IDH Global (PNUD/ONU), anual, metodologia diferente, nunca somado ou comparado diretamente ao IDHM', 'PIB total: preços correntes (IBGE/SIDRA), ano mais recente publicado', 'Dívida pública: Dívida Bruta do Governo Geral (DBGG, % do PIB, Banco Central/SGS série 13762) — soma União, estados e municípios; é diferente da Dívida Líquida do Setor Público (outra série do BC), nunca a mesma métrica', 'Renda domiciliar per capita: média, não mediana — valores de mediana nacional exigiriam microdados que esta leitura não recalcula', 'Segurança: Sinesp VDE é estadual, com partições e cobertura que variam por UF e ano']} /></div>
          <Link href="/metodologia" className="mt-4 inline-block text-sm font-bold text-primary underline">Ver metodologia e fontes completas</Link>
        </div>
      </section>
    </main>
  );
}
