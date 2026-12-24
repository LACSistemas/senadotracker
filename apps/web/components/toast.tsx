'use client';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Info, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

type ToastVariant = 'default' | 'success' | 'error';
interface ToastItem { id: number; message: string; variant: ToastVariant }
interface ToastContextValue { toast: (message: string, variant?: ToastVariant) => void }

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast deve ser usado dentro de <ToastProvider>');
  return ctx;
}

const ICONS: Record<ToastVariant, typeof Info> = { default: Info, success: CheckCircle2, error: TriangleAlert };
const TONE: Record<ToastVariant, string> = { default: '', success: 'text-primary', error: 'text-danger' };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const dismiss = useCallback((id: number) => setItems(list => list.filter(item => item.id !== id)), []);
  const toast = useCallback((message: string, variant: ToastVariant = 'default') => {
    const id = nextId.current++;
    setItems(list => [...list, { id, message, variant }]);
    setTimeout(() => dismiss(id), 2600);
  }, [dismiss]);

  return <ToastContext.Provider value={{ toast }}>
    {children}
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[76px] z-50 flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6 md:bottom-4">
      {items.map(item => {
        const Icon = ICONS[item.variant];
        return <div key={item.id} role="status" className={cn('toast-in pointer-events-auto flex max-w-sm items-center gap-2 rounded-full border bg-card px-4 py-2.5 text-sm font-semibold shadow-xl', TONE[item.variant])}>
          <Icon size={16} aria-hidden="true" className="shrink-0" />{item.message}
        </div>;
      })}
    </div>
  </ToastContext.Provider>;
}
