import {AlertTriangle, CheckCircle2, Info, X, XCircle} from 'lucide-react';
import type {ToastMessage} from '../types/app';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({toasts, onDismiss}: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-relevant="additions"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => {
        const styles =
          toast.tone === 'success'
            ? 'border-emerald-600/35 bg-white text-zinc-950 dark:border-emerald-500/40 dark:bg-[#111511] dark:text-emerald-50'
            : toast.tone === 'error'
              ? 'border-red-600/40 bg-white text-zinc-950 dark:border-red-500/45 dark:bg-[#170f0f] dark:text-red-50'
              : toast.tone === 'warning'
                ? 'border-amber-600/40 bg-white text-zinc-950 dark:border-amber-500/45 dark:bg-[#16130b] dark:text-amber-50'
                : 'border-zinc-300 bg-white text-zinc-950 dark:border-zinc-700 dark:bg-[#121212] dark:text-zinc-100';

        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'error'
              ? XCircle
              : toast.tone === 'warning'
                ? AlertTriangle
                : Info;

        const iconColor =
          toast.tone === 'success'
            ? 'text-emerald-600 dark:text-emerald-400'
            : toast.tone === 'error'
              ? 'text-red-600 dark:text-red-400'
              : toast.tone === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-[#0051FF] dark:text-[var(--legendary-yellow)]';

        return (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm shadow-lg ${styles}`}
          >
            <Icon
              className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`}
              aria-hidden="true"
            />
            <span className="flex-1 leading-snug">{toast.text}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Fechar aviso"
              className="shrink-0 rounded p-0.5 text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
