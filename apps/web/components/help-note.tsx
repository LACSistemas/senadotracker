import { CircleHelp } from 'lucide-react';

/** Ícone de ajuda com popover: hover (mouse) ou toque/clique (foco no botão) revela o texto — sem
 * JS/estado, só CSS (`group-hover`/`group-focus-within`), pro componente continuar renderizável no
 * servidor. Pra texto longo demais pra ficar sempre visível no card (ex. ressalvas metodológicas). */
export function HelpNote({ text, label = 'Ver metodologia e ressalvas' }: { text: string; label?: string }) {
  return <span className="group relative inline-flex shrink-0">
    <button type="button" className="focus-ring inline-grid size-6 place-items-center rounded-full text-muted-foreground hover:text-primary">
      <CircleHelp size={15} aria-hidden="true" /><span className="sr-only">{label}</span>
    </button>
    <span role="note" className="invisible absolute right-0 top-full z-10 mt-2 w-80 max-w-[min(20rem,calc(100vw-2rem))] rounded-xl border bg-card p-3 text-xs font-normal leading-5 text-foreground opacity-0 shadow-xl transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">{text}</span>
  </span>;
}
