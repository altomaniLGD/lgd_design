import {ArrowRight} from 'lucide-react';
import type {EditorToolId} from '../types/app';

const IMAGE_TARGET_IDS: EditorToolId[] = [
  'crop',
  'size',
  'adjust',
  'magic-text',
  'gif',
];

const TOOL_LABELS: Record<EditorToolId, string> = {
  crop: 'Crop',
  size: 'Size',
  adjust: 'Ajustar',
  'magic-text': 'Magic Text',
  gif: 'GIF Converter',
  'video-gif': 'Vídeo ⇄ GIF',
};

interface SendToMenuProps {
  currentTool: EditorToolId;
  onSend: (target: EditorToolId) => void;
  disabled?: boolean;
  label?: string;
}

export function SendToMenu({
  currentTool,
  onSend,
  disabled = false,
  label = 'Enviar resultado para',
}: SendToMenuProps) {
  const targets = IMAGE_TARGET_IDS.filter((id) => id !== currentTool);

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400">
        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        {label}:
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {targets.map((target) => (
          <button
            key={target}
            type="button"
            disabled={disabled}
            onClick={() => onSend(target)}
            className="whitespace-nowrap rounded-lg border border-zinc-300 bg-transparent px-2.5 py-1.5 text-xs font-medium text-zinc-900 transition-colors hover:border-[#0051FF] hover:text-[#0051FF] disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)] dark:hover:text-[var(--legendary-yellow)]"
          >
            {TOOL_LABELS[target]}
          </button>
        ))}
      </div>
    </div>
  );
}
