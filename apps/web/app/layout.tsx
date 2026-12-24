import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Script from 'next/script';
import { AppHeader } from '@/components/app-header';
import { AppFooter } from '@/components/app-footer';
import { AnalyticsBeacon } from '@/components/analytics/beacon';
import { ToastProvider } from '@/components/toast';
import { RouteProgress } from '@/components/route-progress';
import { BottomNav } from '@/components/bottom-nav';
import './globals.css';

// As pilhas tipográficas locais são definidas em globals.css para manter o build
// determinístico em ambientes sem acesso à rede.

// Com NEXT_PUBLIC_SITE_URL definido, canonical e Open Graph saem absolutos (o Lighthouse e as redes sociais exigem).
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
export const metadata: Metadata = { ...(siteUrl ? { metadataBase: new URL(siteUrl) } : {}), title:{ default:'Cívica', template:'%s — Cívica' }, description:'Perfis de senadores e deputados federais com dados oficiais, contexto, período e origem verificável.' };
export default function RootLayout({ children }: Readonly<{ children:ReactNode }>) {
  return <html lang="pt-BR" data-scroll-behavior="smooth"><body>
    {/* FIGMA_CAPTURE_TEMP: script temporário para captura via Figma MCP — remover após a sessão de captura. */}
    <script src="https://mcp.figma.com/mcp/html-to-design/capture.js" async></script>
    {/* O widget de tradução (Google Website Translator) reescreve nós de texto direto no DOM; sem isto,
        o React pode tentar remover/inserir um nó que o Google já trocou e lançar NotFoundError. */}
    <Script id="google-translate-dom-guard" strategy="beforeInteractive">{`
      (function(){
        if(typeof Node==='function'&&Node.prototype){
          var rc=Node.prototype.removeChild;
          Node.prototype.removeChild=function(child){ if(child.parentNode!==this){ return child; } return rc.apply(this,arguments); };
          var ib=Node.prototype.insertBefore;
          Node.prototype.insertBefore=function(newNode,refNode){ if(refNode&&refNode.parentNode!==this){ return newNode; } return ib.apply(this,arguments); };
        }
      })();
    `}</Script>
    <a href="#conteudo" className="fixed left-3 top-3 z-50 -translate-y-20 rounded-lg bg-primary px-4 py-3 text-sm font-bold text-primary-foreground focus:translate-y-0">Pular para o conteúdo</a>
    <RouteProgress />
    <ToastProvider>
      <AppHeader />
      {children}
      <AppFooter />
    </ToastProvider>
    <BottomNav />
    <AnalyticsBeacon />
  </body></html>;
}
