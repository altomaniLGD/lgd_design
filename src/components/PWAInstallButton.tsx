import {useState} from 'react';
import {Download, Share, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-300 bg-transparent px-3 text-xs font-medium text-zinc-900 transition-colors hover:border-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:border-[var(--legendary-yellow)] dark:hover:bg-zinc-900"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Instalar app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-zinc-300 bg-transparent px-3 text-xs font-medium text-zinc-900 transition-colors hover:border-zinc-900 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:border-[var(--legendary-yellow)] dark:hover:bg-zinc-900"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Instalar</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-[#0e0e0e]">
              <div className="flex items-start justify-between gap-4">
                <h3
                  id="ios-install-title"
                  className="text-lg font-bold text-zinc-950 dark:text-white"
                >
                  Instalar no iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar instruções"
                  className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-zinc-700 dark:text-zinc-300">
                <li className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#0051FF] dark:text-[var(--legendary-yellow)]">
                    1.
                  </span>
                  <span>
                    Toque em <strong className="font-semibold">Compartilhar</strong>{' '}
                    <Share className="inline h-3.5 w-3.5 align-text-bottom" aria-hidden="true" />{' '}
                    no Safari.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#0051FF] dark:text-[var(--legendary-yellow)]">
                    2.
                  </span>
                  <span>
                    Role e escolha{' '}
                    <strong className="font-semibold">Adicionar à Tela de Início</strong>.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full rounded-xl bg-zinc-950 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
