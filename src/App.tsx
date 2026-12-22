import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Clapperboard,
  Crop as CropIcon,
  Film,
  Home,
  Lock,
  Minimize2,
  Moon,
  ScanText,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import {HomeView} from './components/HomeView';
import {CropTool} from './components/CropTool';
import {SizeTool} from './components/SizeTool';
import {AdjustTool} from './components/AdjustTool';
import {MagicTextTool} from './components/MagicTextTool';
import {GifConverterTool} from './components/GifConverterTool';
import {VideoGifTool} from './components/VideoGifTool';
import {ToastContainer} from './components/ToastContainer';
import {PWAInstallButton} from './components/PWAInstallButton';
import {OfflineIndicator} from './components/OfflineIndicator';
import type {
  EditorToolId,
  ToastMessage,
  ToastTone,
  ToolId,
  TransferredAsset,
} from './types/app';
import {createId} from './utils/fileHelpers';

interface TabDefinition {
  id: ToolId;
  label: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
}

const TABS: TabDefinition[] = [
  {id: 'home', label: 'Início', icon: Home},
  {id: 'crop', label: 'Crop', icon: CropIcon},
  {id: 'size', label: 'Size', icon: Minimize2},
  {id: 'adjust', label: 'Ajustar', icon: SlidersHorizontal},
  {id: 'magic-text', label: 'Magic Text', icon: ScanText},
  {id: 'gif', label: 'GIF Converter', icon: Film},
  {id: 'video-gif', label: 'Vídeo ⇄ GIF', icon: Clapperboard},
];

type Theme = 'dark' | 'light';

export default function App() {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('lgd-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  const [activeTab, setActiveTab] = useState<ToolId>('home');
  const [incomingAsset, setIncomingAsset] = useState<TransferredAsset | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const workspaceRef = useRef<HTMLDivElement>(null);

  // Sync theme with <html> class, colorScheme, localStorage, and theme-color meta
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
    try {
      localStorage.setItem('lgd-theme', theme);
    } catch {
      // ignore
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#000000' : '#fafafa');
    }
  }, [theme]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (text: string, tone: ToastTone = 'info') => {
      const id = createId('toast');
      setToasts((prev) => [...prev.slice(-3), {id, tone, text}]);
      const delay = tone === 'error' ? 5200 : 3400;
      setTimeout(() => {
        dismissToast(id);
      }, delay);
    },
    [dismissToast]
  );

  const handleSendToTool = useCallback(
    (target: EditorToolId, file: File, sourceLabel: string) => {
      setIncomingAsset({
        id: createId('asset'),
        target,
        file,
        sourceLabel,
      });
      setActiveTab(target);
      requestAnimationFrame(() => {
        workspaceRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
      });
    },
    []
  );

  const handleAssetConsumed = useCallback((id: string) => {
    setIncomingAsset((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  // Global Ctrl+V / Cmd+V image paste handler targeting the active tool
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = item.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
            const named =
              blob.name && blob.name !== 'image.png'
                ? blob
                : new File([blob], `colada-${Date.now()}.${ext}`, {
                    type: item.type,
                  });
            imageFiles.push(named);
          }
        }
      }

      if (imageFiles.length === 0) return;

      const activeTag = document.activeElement?.tagName.toLowerCase();
      if (activeTag === 'input' || activeTag === 'textarea') {
        e.preventDefault();
      } else {
        e.preventDefault();
      }

      const pasteTarget: EditorToolId =
        activeTab === 'home' ? 'crop' : activeTab;

      if (activeTab === 'home') {
        setActiveTab('crop');
      }

      setIncomingAsset({
        id: createId('paste'),
        target: pasteTarget,
        file: imageFiles[0],
        sourceLabel: 'Área de transferência (Ctrl+V)',
      });
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [activeTab]);

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex = -1;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = TABS.length - 1;

    if (nextIndex >= 0) {
      e.preventDefault();
      const targetTab = TABS[nextIndex];
      setActiveTab(targetTab.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--surface-canvas)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('home');
                window.scrollTo({top: 0, behavior: 'smooth'});
              }}
              className="flex shrink-0 items-center gap-3"
              aria-label="Legendary Design Express — início"
            >
              <img
                src={theme === 'dark' ? '/lgd-logo-dark.png' : '/lgd-logo-light.png'}
                alt="Legendary"
                className="h-5 w-auto object-contain sm:h-6"
              />
              <span
                className="h-4 w-px bg-zinc-300 dark:bg-zinc-700"
                aria-hidden="true"
              />
              <span className="whitespace-nowrap text-sm font-bold tracking-tight text-zinc-950 dark:text-white sm:text-base">
                Design Express
              </span>
            </a>

            <span className="hidden items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-300 px-2 py-0.5 text-[11px] font-medium text-zinc-700 md:inline-flex dark:border-zinc-800 dark:text-zinc-300">
              <Lock className="h-3 w-3 text-[#0051FF] dark:text-[var(--legendary-yellow)]" aria-hidden="true" />
              <span>Editor 100% no navegador</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'
              }
              title={
                theme === 'dark' ? 'Ativar modo claro' : 'Ativar modo escuro'
              }
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-300 bg-transparent text-zinc-900 transition-colors hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:border-[var(--legendary-yellow)] dark:hover:bg-zinc-900"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Signature Legendary architectural stripe */}
      <div className="tracos-bg h-8 w-full opacity-25 dark:opacity-35" aria-hidden="true" />

      <main id="top" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-8 sm:px-6 sm:pt-12 lg:px-8">
        {/* Hero */}
        <section className="max-w-3xl pb-8 sm:pb-10">
          <p className="mb-3 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 md:hidden dark:text-zinc-400">
            <Lock className="h-3 w-3 text-[#0051FF] dark:text-[var(--legendary-yellow)]" aria-hidden="true" />
            <span>Editor 100% no navegador</span>
          </p>

          <h1
            className="text-balance font-bold tracking-tight text-zinc-950 dark:text-white"
            style={{
              fontSize: 'clamp(2.25rem, 5.2vw, 3.85rem)',
              lineHeight: 1.05,
            }}
          >
            LGD DESIGN{' '}
            <span className="underline decoration-[#0051FF] decoration-[4px] underline-offset-[6px] dark:decoration-[var(--legendary-yellow)]">
              EXPRESS
            </span>
          </h1>

          <p className="mt-5 max-w-2xl text-base leading-relaxed text-zinc-600 dark:text-zinc-400 sm:text-lg">
            Recortar, comprimir, ajustar cor, ler texto e converter vídeos ou GIFs: ferramentas rápidas que rodam por completo no seu navegador. Nada é enviado para nenhum servidor.
          </p>
        </section>

        {/* Tool Tab Bar */}
        <div
          ref={workspaceRef}
          className="scroll-mt-20 border-b border-[var(--border-subtle)]"
        >
          <div
            role="tablist"
            aria-label="Ferramentas de edição de imagem"
            className="-mb-px flex gap-1 overflow-x-auto pb-0 sm:gap-2"
          >
            {TABS.map((tab, index) => {
              const isActive = activeTab === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  ref={(el) => {
                    tabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`panel-${tab.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, index)}
                  className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${
                    isActive
                      ? 'border-[#0051FF] text-zinc-950 dark:border-[var(--legendary-yellow)] dark:text-[var(--legendary-yellow)]'
                      : 'border-transparent text-zinc-600 hover:border-zinc-300 hover:text-zinc-950 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Keep all panels mounted so switching tabs never loses work */}
        <div className="pt-8">
          <div
            id="panel-home"
            role="tabpanel"
            aria-labelledby="tab-home"
            hidden={activeTab !== 'home'}
          >
            <HomeView
              onSelectTool={(tool) => {
                setActiveTab(tool);
                requestAnimationFrame(() => {
                  workspaceRef.current?.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start',
                  });
                });
              }}
            />
          </div>

          <div
            id="panel-crop"
            role="tabpanel"
            aria-labelledby="tab-crop"
            hidden={activeTab !== 'crop'}
          >
            <CropTool
              incomingAsset={incomingAsset}
              onAssetConsumed={handleAssetConsumed}
              onSendToTool={handleSendToTool}
              notify={notify}
            />
          </div>

          <div
            id="panel-size"
            role="tabpanel"
            aria-labelledby="tab-size"
            hidden={activeTab !== 'size'}
          >
            <SizeTool
              incomingAsset={incomingAsset}
              onAssetConsumed={handleAssetConsumed}
              onSendToTool={handleSendToTool}
              notify={notify}
            />
          </div>

          <div
            id="panel-adjust"
            role="tabpanel"
            aria-labelledby="tab-adjust"
            hidden={activeTab !== 'adjust'}
          >
            <AdjustTool
              incomingAsset={incomingAsset}
              onAssetConsumed={handleAssetConsumed}
              onSendToTool={handleSendToTool}
              notify={notify}
            />
          </div>

          <div
            id="panel-magic-text"
            role="tabpanel"
            aria-labelledby="tab-magic-text"
            hidden={activeTab !== 'magic-text'}
          >
            <MagicTextTool
              incomingAsset={incomingAsset}
              onAssetConsumed={handleAssetConsumed}
              onSendToTool={handleSendToTool}
              notify={notify}
            />
          </div>

          <div
            id="panel-gif"
            role="tabpanel"
            aria-labelledby="tab-gif"
            hidden={activeTab !== 'gif'}
          >
            <GifConverterTool
              incomingAsset={incomingAsset}
              onAssetConsumed={handleAssetConsumed}
              notify={notify}
            />
          </div>

          <div
            id="panel-video-gif"
            role="tabpanel"
            aria-labelledby="tab-video-gif"
            hidden={activeTab !== 'video-gif'}
          >
            <VideoGifTool
              incomingAsset={incomingAsset}
              onAssetConsumed={handleAssetConsumed}
              notify={notify}
            />
          </div>
        </div>
      </main>

      {/* Signature stripe above footer */}
      <div className="tracos-bg h-6 w-full opacity-15 dark:opacity-25" aria-hidden="true" />

      {/* Footer */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--surface-canvas)]">
        <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-6 text-center text-xs font-medium tracking-wide text-zinc-600 dark:text-zinc-400 sm:px-6 lg:px-8">
          <p>LGD LAB by Legendary</p>
        </div>
      </footer>

      <OfflineIndicator />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
