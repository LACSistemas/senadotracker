import { RouteSkeletonShell, HeroSkeleton, TableSkeleton } from '@/components/route-skeletons';

export default function Loading() {
  return <RouteSkeletonShell label="Carregando o explorador de tribunais…">
    <HeroSkeleton />
    <div className="page-shell py-8">
      <TableSkeleton rows={12} cols={6} />
    </div>
  </RouteSkeletonShell>;
}
