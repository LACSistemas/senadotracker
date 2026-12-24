import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { MunicipalMap, type MapMetric } from '@/components/territory/territory-ui';
import { mapRamps } from '@/lib/scale';
import type { UfGeometry } from '@/lib/exec-territory';

export interface VoteMapData { year: number; uf: string; geometry: UfGeometry; names: Map<number, string>; values: Map<number, number>; missing: string[] }

/** Mapa de calor dos votos municipais do pleito mais recente, pro slot "sources" do hero do perfil —
 * substitui o antigo card de fontes detalhado; o link de metodologia continua presente embaixo. Sem
 * card/fundo próprio: fica solto direto sobre o fundo escuro do hero, por isso os tokens de legenda do
 * `MunicipalMap` (pensados pra cartão claro) são sobrescritos aqui via seletor de descendente. */
export function VoteHeatmapCard({ data, methodologyHref = '/metodologia' }: { data: VoteMapData | null; methodologyHref?: string }) {
  const metric: MapMetric = { key: 'votos', label: 'votos recebidos', unit: 'votos', digits: 0 };
  return <div className="text-white">
    {data && <>
      <p className="flex items-center gap-2 text-sm font-bold text-white/90"><MapPin size={17} />Votos por município — {data.year}</p>
      <div className="mt-3 [&_figcaption]:text-white/70 [&_p]:text-white/60 [&_.map-region]:stroke-white/20 [&_svg]:max-h-64">
        <MunicipalMap geometry={data.geometry} names={data.names} values={data.values} hrefFor={id => `/municipios/${id}`} metric={metric} missing={data.missing} ramp={mapRamps.violet} />
      </div>
    </>}
    <Link href={methodologyHref} className="focus-ring mt-4 inline-block text-xs font-bold text-white underline underline-offset-2">Fontes e metodologia →</Link>
  </div>;
}
