import { RouteSkeletonShell, HeroSkeleton, CardGridSkeleton } from '@/components/route-skeletons';

export default function Loading() {
  return <RouteSkeletonShell label="Carregando o município…">
    <HeroSkeleton />
    <div className="page-shell space-y-6 py-8">
      <div aria-hidden="true" className="skeleton h-72 rounded-3xl border bg-muted/60" />
      <CardGridSkeleton count={6} />
    </div>
  </RouteSkeletonShell>;
}
