import {
  ArrowUpRight,
  Clapperboard,
  Crop,
  Film,
  Layers,
  Minimize2,
  RotateCw,
  ScanText,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {EditorToolId} from '../types/app';

interface HomeViewProps {
  onSelectTool: (tool: EditorToolId) => void;
}

interface MainToolCard {
  id: EditorToolId;
  title: string;
  description: string;
  actionLabel: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  meta: string;
}

const MAIN_TOOLS: MainToolCard[] = [
  {
    id: 'crop',
    title: 'Crop',
    description:
      'Recorte e rotacione imagens em PNG ou JPG com proporções livres, fixas e presets prontos para redes sociais.',
    actionLabel: 'Abrir',
    icon: Crop,
    meta: 'Rotação · Presets · PNG',
  },
  {
    id: 'size',
    title: 'Size',
    description:
      'Comprima várias imagens de uma vez, rotacione, compare antes e depois com slider e baixe tudo em ZIP.',
    actionLabel: 'Abrir',
    icon: Minimize2,
    meta: 'JPG, PNG, WebP · ZIP',
  },
  {
    id: 'adjust',
    title: 'Ajustar imagem',
    description:
      'Ajustes rápidos de brilho, contraste, saturação e levels com histograma em tempo real e Auto Levels.',
    actionLabel: 'Abrir',
    icon: SlidersHorizontal,
    meta: 'Saturação · Brilho · Levels',
  },
  {
    id: 'magic-text',
    title: 'Magic Text',
    description:
      'Extraia texto de imagens em português, inglês ou espanhol com OCR 100% offline no navegador.',
    actionLabel: 'Abrir',
    icon: ScanText,
    meta: 'PT, EN, ES · Offline',
  },
  {
    id: 'gif',
    title: 'GIF Converter',
    description:
      'Junte várias imagens, reordene quadros, ajuste velocidade, largura e loop e exporte seu GIF animado.',
    actionLabel: 'Abrir',
    icon: Film,
    meta: 'Reordenar · Loop · Prévia',
  },
  {
    id: 'video-gif',
    title: 'Vídeo ⇄ GIF',
    description:
      'Transforme vídeos (MP4/WebM/MOV) em GIF animado ou converta qualquer GIF em vídeo MP4 (H.264).',
    actionLabel: 'Abrir',
    icon: Clapperboard,
    meta: 'MP4 · GIF · 100% local',
  },
];

interface FeatureShortcut {
  label: string;
  toolLabel: string;
  target: EditorToolId;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
}

const FEATURE_SHORTCUTS: FeatureShortcut[] = [
  {
    label: 'Rotacionar imagem (-90° / +90° / 180°)',
    toolLabel: 'Crop & Size',
    target: 'crop',
    icon: RotateCw,
  },
  {
    label: 'Presets: Post, Stories, LinkedIn e YouTube',
    toolLabel: 'Crop',
    target: 'crop',
    icon: Crop,
  },
  {
    label: 'Compressão em lote e download em ZIP',
    toolLabel: 'Size',
    target: 'size',
    icon: Layers,
  },
  {
    label: 'Brilho, contraste, saturação e Auto Levels',
    toolLabel: 'Ajustar imagem',
    target: 'adjust',
    icon: Sparkles,
  },
  {
    label: 'OCR offline em português, inglês e espanhol',
    toolLabel: 'Magic Text',
    target: 'magic-text',
    icon: ScanText,
  },
  {
    label: 'Converter vídeo em GIF e GIF em MP4',
    toolLabel: 'Vídeo ⇄ GIF',
    target: 'video-gif',
    icon: Clapperboard,
  },
];

export function HomeView({onSelectTool}: HomeViewProps) {
  return (
    <section aria-label="Ferramentas disponíveis" className="space-y-10">
      {/* Main 6 Tool Launch Buttons (3x2 grid on desktop) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
        {MAIN_TOOLS.map((tool) => {
          const Icon = tool.icon;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => onSelectTool(tool.id)}
              className="group flex h-full flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-[#0051FF] focus-visible:outline-2 focus-visible:outline-[#0051FF] dark:border-zinc-800 dark:bg-[#0c0c0c] dark:hover:border-[var(--legendary-yellow)] dark:focus-visible:outline-[var(--legendary-yellow)]"
            >
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-950 transition-colors duration-150 group-hover:bg-[#0051FF] group-hover:text-white dark:bg-zinc-900 dark:text-[var(--legendary-yellow)] dark:group-hover:bg-[var(--legendary-yellow)] dark:group-hover:text-black">
                    <Icon className="h-5 w-5" aria-hidden={true} />
                  </div>
                  <ArrowUpRight
                    className="h-4 w-4 text-zinc-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#0051FF] dark:text-zinc-600 dark:group-hover:text-[var(--legendary-yellow)]"
                    aria-hidden={true}
                  />
                </div>

                <h2 className="mt-4 text-lg font-bold tracking-tight text-zinc-950 dark:text-white sm:text-xl">
                  {tool.title}
                </h2>
                <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400 sm:text-sm">
                  {tool.description}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-zinc-100 pt-3.5 text-xs dark:border-zinc-800/80">
                <span className="text-zinc-500 dark:text-zinc-400">
                  {tool.meta}
                </span>
                <span className="font-semibold text-[#0051FF] dark:text-[var(--legendary-yellow)]">
                  {tool.actionLabel}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* All Features Quick Buttons */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold tracking-tight text-zinc-950 dark:text-white">
            Todos os recursos
          </h3>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Clique para abrir a ferramenta
          </span>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURE_SHORTCUTS.map((feat) => {
            const Icon = feat.icon;
            return (
              <button
                key={feat.label}
                type="button"
                onClick={() => onSelectTool(feat.target)}
                className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-left transition-colors hover:border-zinc-950 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-[#0c0c0c] dark:hover:border-[var(--legendary-yellow)] dark:hover:bg-zinc-900/60"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-[#0051FF] dark:bg-zinc-900 dark:text-[var(--legendary-yellow)]">
                  <Icon className="h-4 w-4" aria-hidden={true} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                    {feat.label}
                  </span>
                  <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                    {feat.toolLabel}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
