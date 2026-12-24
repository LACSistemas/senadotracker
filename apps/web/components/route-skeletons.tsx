// Peças reaproveitáveis pra `loading.tsx` de rotas pesadas (`force-dynamic` sem Suspense granular) —
// mesma silhueta visual da página real, mesma convenção do `ProfileSkeleton` (bloco `.skeleton` com
// o shimmer já definido em globals.css, `aria-hidden` nos blocos decorativos, status `sr-only` pra
// quem usa leitor de tela). `RouteSkeletonShell` fecha o `aria-busy`/anúncio uma única vez por rota.

export function RouteSkeletonShell({ label, children }: { label: string; children: React.ReactNode }) {
  return <main id="conteudo" tabIndex={-1} aria-busy="true">
    <span className="sr-only" role="status">{label}</span>
    {children}
  </main>;
}

export function HeroSkeleton() {
  return <div aria-hidden="true" className="border-b bg-primary/90"><div className="page-shell space-y-3 py-8">
    <div className="skeleton h-4 w-32 rounded-full bg-white/15" />
    <div className="skeleton h-9 w-2/3 max-w-xl rounded-lg bg-white/15" />
    <div className="skeleton h-5 w-1/2 max-w-md rounded-full bg-white/10" />
  </div></div>;
}

export function CardGridSkeleton({ count = 6 }: { count?: number }) {
  return <ul aria-hidden="true" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
    {Array.from({ length: count }, (_, i) => <li key={i} className="skeleton h-28 rounded-2xl border bg-muted/60" style={{ animationDelay: `${i * 60}ms` }} />)}
  </ul>;
}

export function TableSkeleton({ rows = 8, cols = 6 }: { rows?: number; cols?: number }) {
  return <div aria-hidden="true" className="overflow-hidden rounded-2xl border bg-card">
    <div className="flex gap-4 border-b bg-muted/40 p-3">{Array.from({ length: cols }, (_, i) => <div key={i} className="skeleton h-3 flex-1 rounded-full bg-muted-foreground/20" />)}</div>
    {Array.from({ length: rows }, (_, r) => <div key={r} className="flex gap-4 border-b p-3 last:border-0">
      {Array.from({ length: cols }, (_, c) => <div key={c} className="skeleton h-4 flex-1 rounded-full bg-muted/60" style={{ animationDelay: `${r * 40}ms` }} />)}
    </div>)}
  </div>;
}
