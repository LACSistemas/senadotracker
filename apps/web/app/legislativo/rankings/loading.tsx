import { RouteSkeletonShell, HeroSkeleton, CardGridSkeleton, TableSkeleton } from '@/components/route-skeletons';

export default function Loading() {
  return <RouteSkeletonShell label="Carregando os rankings…">
    <HeroSkeleton />
    <div className="page-shell space-y-6 py-8">
      <CardGridSkeleton count={5} />
      <TableSkeleton rows={10} cols={8} />
    </div>
  </RouteSkeletonShell>;
}
