'use client';

import { useEffect, useState } from 'react';
import Script from 'next/script';
import { Languages } from 'lucide-react';

/**
 * Tradução automática da página atual via Google Website Translator — visual próprio (o widget padrão
 * do Google é escondido via CSS em globals.css), persistência pelo cookie `googtrans` que o próprio
 * script do Google lê em toda carga de página, e troca por reload completo (não por navegação SPA):
 * o Google reescreve nós de texto diretamente no DOM, e deixar o React reconciliar essa árvore depois
 * costuma lançar erros de removeChild — um reload garante que cada página é traduzida do zero.
 */
function readLangCookie(): 'pt' | 'en' {
  if (typeof document === 'undefined') return 'pt';
  const match = document.cookie.match(/googtrans=\/[a-z-]+\/([a-z-]+)/);
  return match?.[1] === 'en' ? 'en' : 'pt';
}

function setLangCookie(target: 'pt' | 'en') {
  const host = window.location.hostname;
  if (target === 'en') {
    document.cookie = `googtrans=/pt/en; path=/`;
    document.cookie = `googtrans=/pt/en; path=/; domain=${host}`;
  } else {
    document.cookie = `googtrans=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
    document.cookie = `googtrans=; path=/; domain=${host}; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
}

export function TranslateToggle() {
  const [lang, setLang] = useState<'pt' | 'en'>('pt');
  useEffect(() => { setLang(readLangCookie()); }, []);

  return <>
    <div id="google_translate_element" className="hidden" aria-hidden="true" />
    <Script id="google-translate-init" strategy="afterInteractive">{`
      function googleTranslateElementInit(){
        if(window.google && window.google.translate){
          new google.translate.TranslateElement({pageLanguage:'pt',includedLanguages:'en',autoDisplay:false},'google_translate_element');
        }
      }
    `}</Script>
    <Script src="https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit" strategy="afterInteractive" />
    <button type="button" onClick={() => { const next = lang === 'en' ? 'pt' : 'en'; setLangCookie(next); window.location.reload(); }}
      className="focus-ring flex items-center gap-1.5 rounded-full border px-3 py-2 text-sm font-bold text-muted-foreground transition hover:border-primary hover:text-primary"
      aria-label={lang === 'en' ? 'Mostrar esta página em português' : 'Translate this page to English'} title={lang === 'en' ? 'Português' : 'English'}>
      <Languages size={15} aria-hidden />
      <span className="hidden sm:inline">{lang === 'en' ? 'PT' : 'EN'}</span>
    </button>
  </>;
}
