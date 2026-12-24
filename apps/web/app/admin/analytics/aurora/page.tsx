import { auroraPool } from '@/lib/aurora/db';
import { getAuroraKpis, getAuroraUsageByUser } from '@/lib/aurora/usage-data';

const int = new Intl.NumberFormat('pt-BR');
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 });

export default async function AdminAnalyticsAuroraPage() {
  const [today, last7, last30, byUser] = await Promise.all([
    getAuroraKpis(auroraPool, 1),
    getAuroraKpis(auroraPool, 7),
    getAuroraKpis(auroraPool, 30),
    getAuroraUsageByUser(auroraPool, 30),
  ]);
  const periods = [{ label: 'Hoje', k: today }, { label: 'Últimos 7 dias', k: last7 }, { label: 'Últimos 30 dias', k: last30 }];

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        {periods.map(({ label, k }) => (
          <div key={label} className="rounded-2xl border bg-card p-5">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className="mt-1 text-3xl font-black tabular-nums">{usd.format(k.costUsd)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {int.format(k.requests)} requisições · {int.format(k.promptTokens + k.completionTokens)} tokens
              {k.unpriced > 0 && <> · {int.format(k.unpriced)} sem preço cadastrado</>}
            </p>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border bg-card p-5">
        <h2 className="text-lg font-black">Por admin (últimos 30 dias)</h2>
        <p className="mt-1 text-xs text-muted-foreground">Custo calculado contra a tabela de preços em <code>lib/aurora/pricing.ts</code> — atualize lá quando o modelo ou o preço da OpenAI mudar.</p>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs font-bold uppercase text-muted-foreground">
              <th className="py-2">Admin</th>
              <th className="py-2 text-right">Requisições</th>
              <th className="py-2 text-right">Tokens</th>
              <th className="py-2 text-right">Custo</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {byUser.map((row) => (
              <tr key={row.adminEmail}>
                <td className="py-2">{row.adminEmail}</td>
                <td className="py-2 text-right tabular-nums">{int.format(row.requests)}</td>
                <td className="py-2 text-right tabular-nums">{int.format(row.promptTokens + row.completionTokens)}</td>
                <td className="py-2 text-right tabular-nums">{usd.format(row.costUsd)}</td>
              </tr>
            ))}
            {!byUser.length && (
              <tr><td colSpan={4} className="py-4 text-center text-muted-foreground">Sem uso registrado nos últimos 30 dias.</td></tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
