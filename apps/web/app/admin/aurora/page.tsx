import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { verifySessionToken, SESSION_COOKIE } from '@/lib/auth/session';
import { AuroraChat } from '@/components/admin/aurora-chat';

export const metadata = { title: 'Aurora' };

export default async function AdminAuroraPage() {
  const cookieStore = await cookies();
  const session = await verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session) redirect('/admin/login');

  return (
    <div className="space-y-4">
      <div>
        <h1 className="display-title text-2xl font-black">Aurora</h1>
        <p className="text-sm text-muted-foreground">A IA do Cívica, só pra admin por enquanto. Sem histórico entre sessões — a conversa some ao recarregar.</p>
      </div>
      <AuroraChat />
    </div>
  );
}
