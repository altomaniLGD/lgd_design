import React, {useCallback, useEffect, useRef, useState} from 'react';
import {GIFEncoder, applyPalette, quantize} from 'gifenc';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Film,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {DropZone} from './DropZone';
import type {ToastTone, TransferredAsset} from '../types/app';
import {
  createId,
  downloadBlob,
  formatKB,
  loadImageElement,
  validateImageFile,
} from '../utils/fileHelpers';

interface GifFrameItem {
  id: string;
  file: File;
  url: string;
  width: number;
  height: number;
}

type FitMode = 'contain' | 'cover';

interface GifConverterToolProps {
  incomingAsset: TransferredAsset | null;
  onAssetConsumed: (id: string) => void;
  notify: (text: string, tone?: ToastTone) => void;
}

const WIDTH_OPTIONS = [320, 480, 640, 800, 1080];

export function GifConverterTool({
  incomingAsset,
  onAssetConsumed,
  notify,
}: GifConverterToolProps) {
  const [frames, setFrames] = useState<GifFrameItem[]>([]);
  const [delayMs, setDelayMs] = useState<number>(400);
  const [outputWidth, setOutputWidth] = useState<number>(640);
  const [loop, setLoop] = useState<boolean>(true);
  const [fitMode, setFitMode] = useState<FitMode>('contain');
  const [bgColor, setBgColor] = useState<'#000000' | '#FFFFFF'>('#000000');

  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [previewIdx, setPreviewIdx] = useState<number>(0);

  const [isEncoding, setIsEncoding] = useState<boolean>(false);
  const [encodeProgress, setEncodeProgress] = useState<number>(0);
  const [gifUrl, setGifUrl] = useState<string>('');
  const [gifBlob, setGifBlob] = useState<Blob | null>(null);
  const [gifSizeInfo, setGifSizeInfo] = useState<{
    w: number;
    h: number;
    kb: number;
  } | null>(null);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const framesRef = useRef<GifFrameItem[]>([]);
  framesRef.current = frames;

  const invalidateGif = useCallback(() => {
    setGifUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setGifBlob(null);
    setGifSizeInfo(null);
  }, []);

  const addFiles = useCallback(
    async (files: File[], fromLabel?: string) => {
      const nextFrames: GifFrameItem[] = [];
      for (const file of files) {
        const check = validateImageFile(file, [
          'image/png',
          'image/jpeg',
          'image/webp',
        ]);
        if (!check.valid) {
          notify(check.error ?? 'Arquivo inválido.', 'error');
          continue;
        }
        if (check.warning) notify(check.warning, 'warning');

        const url = URL.createObjectURL(file);
        try {
          const img = await loadImageElement(url);
          nextFrames.push({
            id: createId('frame'),
            file,
            url,
            width: img.naturalWidth,
            height: img.naturalHeight,
          });
        } catch {
          URL.revokeObjectURL(url);
          notify(`Não foi possível ler "${file.name}".`, 'error');
        }
      }

      if (nextFrames.length === 0) return;

      invalidateGif();
      setFrames((prev) => [...prev, ...nextFrames]);
      if (fromLabel) {
        notify(`Quadro adicionado a partir de ${fromLabel}.`, 'success');
      }
    },
    [invalidateGif, notify]
  );

  useEffect(() => {
    if (incomingAsset && incomingAsset.target === 'gif') {
      addFiles([incomingAsset.file], incomingAsset.sourceLabel);
      onAssetConsumed(incomingAsset.id);
    }
  }, [incomingAsset, addFiles, onAssetConsumed]);

  useEffect(() => {
    return () => {
      framesRef.current.forEach((f) => URL.revokeObjectURL(f.url));
    };
  }, []);

  useEffect(() => {
    return () => {
      if (gifUrl) URL.revokeObjectURL(gifUrl);
    };
  }, [gifUrl]);

  // Animated frame preview loop before GIF is generated
  useEffect(() => {
    if (frames.length <= 1 || !isPlaying || gifUrl) return;
    const timer = setInterval(() => {
      setPreviewIdx((prev) => {
        const next = prev + 1;
        if (next >= frames.length) {
          if (!loop) {
            setIsPlaying(false);
            return frames.length - 1;
          }
          return 0;
        }
        return next;
      });
    }, Math.max(50, delayMs));
    return () => clearInterval(timer);
  }, [frames.length, isPlaying, delayMs, loop, gifUrl]);

  useEffect(() => {
    if (previewIdx >= frames.length) {
      setPreviewIdx(Math.max(0, frames.length - 1));
    }
  }, [frames.length, previewIdx]);

  const moveFrame = (from: number, to: number) => {
    if (to < 0 || to >= frames.length || from === to) return;
    invalidateGif();
    setFrames((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(from, 1);
      copy.splice(to, 0, item);
      return copy;
    });
  };

  const removeFrame = (id: string) => {
    invalidateGif();
    setFrames((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleClearAll = () => {
    invalidateGif();
    frames.forEach((f) => URL.revokeObjectURL(f.url));
    setFrames([]);
    setPreviewIdx(0);
    setEncodeProgress(0);
  };

  const handleEncodeGif = async () => {
    if (frames.length === 0) return;

    const first = frames[0];
    const ratio = first.height / first.width;
    const targetW = Math.max(64, Math.min(1440, Math.round(outputWidth)));
    const targetH = Math.max(64, Math.min(1440, Math.round(targetW * ratio)));

    setIsEncoding(true);
    setEncodeProgress(5);
    invalidateGif();

    try {
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d', {willReadFrequently: true});
      if (!ctx) throw new Error('Contexto canvas indisponível.');

      const gif = GIFEncoder();

      for (let i = 0; i < frames.length; i++) {
        const frame = frames[i];
        const img = await loadImageElement(frame.url);

        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, targetW, targetH);

        const imgRatio = img.naturalWidth / img.naturalHeight;
        const boxRatio = targetW / targetH;
        let drawW = targetW;
        let drawH = targetH;
        let drawX = 0;
        let drawY = 0;

        if (fitMode === 'cover') {
          if (imgRatio > boxRatio) {
            drawH = targetH;
            drawW = targetH * imgRatio;
            drawX = (targetW - drawW) / 2;
          } else {
            drawW = targetW;
            drawH = targetW / imgRatio;
            drawY = (targetH - drawH) / 2;
          }
        } else {
          if (imgRatio > boxRatio) {
            drawW = targetW;
            drawH = targetW / imgRatio;
            drawY = (targetH - drawH) / 2;
          } else {
            drawH = targetH;
            drawW = targetH * imgRatio;
            drawX = (targetW - drawW) / 2;
          }
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, drawX, drawY, drawW, drawH);

        const imageData = ctx.getImageData(0, 0, targetW, targetH);
        const palette = quantize(imageData.data, 256);
        const index = applyPalette(imageData.data, palette);

        gif.writeFrame(index, targetW, targetH, {
          palette,
          delay: Math.max(20, delayMs),
          repeat: loop ? 0 : -1,
        });

        setEncodeProgress(Math.round(((i + 1) / frames.length) * 95));
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      gif.finish();
      const bytes = gif.bytes();
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
        type: 'image/gif',
      });
      const url = URL.createObjectURL(blob);

      setGifBlob(blob);
      setGifUrl(url);
      setGifSizeInfo({w: targetW, h: targetH, kb: blob.size});
      setEncodeProgress(100);
      notify(
        `GIF criado (${frames.length} quadros · ${targetW}×${targetH} px · ${formatKB(blob.size)}).`,
        'success'
      );
    } catch (err) {
      console.error(err);
      notify('Não foi possível gerar o GIF. Tente reduzir a largura ou o número de quadros.', 'error');
    } finally {
      setIsEncoding(false);
    }
  };

  const handleDownloadGif = () => {
    if (!gifBlob) return;
    downloadBlob(gifBlob, `legendary-animacao-${frames.length}q.gif`);
    notify('GIF baixado com sucesso.', 'success');
  };

  const activeFrame = frames[previewIdx] ?? frames[0] ?? null;
  const computedHeight = frames[0]
    ? Math.max(64, Math.round(outputWidth * (frames[0].height / frames[0].width)))
    : 0;

  return (
    <section aria-labelledby="gif-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="gif-heading"
            className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white sm:text-3xl"
          >
            GIF Converter
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Junte várias imagens, reordene quadros, ajuste velocidade e loop e exporte em GIF.
          </p>
        </div>

        {frames.length > 0 && (
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)] dark:hover:bg-zinc-900">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar quadros</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="sr-only"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    addFiles(Array.from(e.target.files));
                    e.target.value = '';
                  }
                }}
              />
            </label>
            <button
              type="button"
              onClick={handleClearAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-zinc-400 dark:hover:bg-zinc-900"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpar</span>
            </button>
          </div>
        )}
      </div>

      {frames.length === 0 ? (
        <DropZone
          id="gif-file-input"
          accept="image/png,image/jpeg,image/webp"
          multiple
          onFiles={(files) => addFiles(files)}
          title="Envie as imagens para montar seu GIF"
          subtitle="Selecione 2 ou mais imagens (PNG, JPG ou WebP) para criar a animação"
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <div className="space-y-5">
            {/* Animated Preview */}
            <div className="space-y-3">
              <div className="checkerboard-bg relative flex min-h-[300px] items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800 sm:min-h-[380px]">
                {gifUrl ? (
                  <img
                    src={gifUrl}
                    alt="Prévia final do GIF gerado"
                    className="max-h-[54vh] w-auto max-w-full rounded object-contain shadow-sm"
                  />
                ) : activeFrame ? (
                  <div
                    className="flex max-h-[52vh] items-center justify-center overflow-hidden rounded"
                    style={{
                      backgroundColor: bgColor,
                      aspectRatio: frames[0]
                        ? `${frames[0].width} / ${frames[0].height}`
                        : undefined,
                      width: '100%',
                      maxWidth: '560px',
                    }}
                  >
                    <img
                      src={activeFrame.url}
                      alt={`Quadro ${previewIdx + 1}`}
                      className={`h-full w-full ${
                        fitMode === 'cover' ? 'object-cover' : 'object-contain'
                      }`}
                    />
                  </div>
                ) : null}

                <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/75 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                  {gifUrl ? (
                    <>
                      GIF pronto ·{' '}
                      <span className="font-mono tabular-nums">
                        {gifSizeInfo ? formatKB(gifSizeInfo.kb) : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      Prévia ·{' '}
                      <span className="font-mono tabular-nums">
                        {previewIdx + 1}/{frames.length}
                      </span>
                    </>
                  )}
                </span>
              </div>

              {!gifUrl && frames.length > 1 && (
                <div className="flex items-center justify-between gap-4 text-xs text-zinc-600 dark:text-zinc-400">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPlaying && previewIdx >= frames.length - 1) {
                        setPreviewIdx(0);
                      }
                      setIsPlaying((p) => !p);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium text-zinc-900 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-900"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pausar prévia</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reproduzir prévia</span>
                      </>
                    )}
                  </button>
                  <span className="font-mono tabular-nums">
                    Saída estimada: {outputWidth}×{computedHeight} px · {delayMs} ms/quadro
                  </span>
                </div>
              )}
            </div>

            {/* Frame Sequence List (Drag & Drop + Keyboard Reorder) */}
            <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#0c0c0c]">
              <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 text-xs dark:border-zinc-800">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Quadros ({frames.length})
                </span>
                <span className="text-zinc-500 dark:text-zinc-400">
                  Arraste ou use as setas para reordenar
                </span>
              </div>

              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {frames.map((frame, index) => (
                  <li
                    key={frame.id}
                    draggable
                    onDragStart={() => setDragIndex(index)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (dragIndex !== null && dragIndex !== index) {
                        moveFrame(dragIndex, index);
                      }
                      setDragIndex(null);
                    }}
                    onDragEnd={() => setDragIndex(null)}
                    className={`flex items-center gap-3 px-4 py-2.5 transition-colors ${
                      dragIndex === index
                        ? 'opacity-50'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                    }`}
                  >
                    <span className="w-6 shrink-0 font-mono text-xs font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <img
                      src={frame.url}
                      alt={frame.file.name}
                      className="h-11 w-11 shrink-0 rounded-lg border border-zinc-200 object-cover dark:border-zinc-700"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-zinc-950 dark:text-zinc-100">
                        {frame.file.name}
                      </p>
                      <p className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                        {frame.width}×{frame.height} px · {formatKB(frame.file.size)}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveFrame(index, index - 1)}
                        aria-label={`Mover quadro ${index + 1} para cima`}
                        className="rounded-lg p-1.5 text-zinc-600 transition-colors hover:bg-zinc-200 hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={index === frames.length - 1}
                        onClick={() => moveFrame(index, index + 1)}
                        aria-label={`Mover quadro ${index + 1} para baixo`}
                        className="rounded-lg p-1.5 text-zinc-600 transition-colors hover:bg-zinc-200 hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                      >
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFrame(frame.id)}
                        aria-label={`Remover quadro ${index + 1}`}
                        className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Controls */}
          <div className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#0c0c0c]">
            {/* Duration */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="gif-delay"
                  className="font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Duração por quadro
                </label>
                <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-[var(--legendary-yellow)]">
                  {delayMs} ms
                </span>
              </div>
              <input
                id="gif-delay"
                type="range"
                min={50}
                max={2000}
                step={50}
                value={delayMs}
                onChange={(e) => {
                  setDelayMs(Number(e.target.value));
                  invalidateGif();
                }}
                className="lgd-range w-full"
              />
            </div>

            {/* Output Width */}
            <div className="space-y-2">
              <label
                htmlFor="gif-width"
                className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Largura do GIF
              </label>
              <select
                id="gif-width"
                value={outputWidth}
                onChange={(e) => {
                  setOutputWidth(Number(e.target.value));
                  invalidateGif();
                }}
                className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-sm tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
              >
                {WIDTH_OPTIONS.map((w) => (
                  <option key={w} value={w}>
                    {w} px
                  </option>
                ))}
              </select>
            </div>

            {/* Fit Mode */}
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Enquadramento
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setFitMode('contain');
                    invalidateGif();
                  }}
                  aria-pressed={fitMode === 'contain'}
                  className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                    fitMode === 'contain'
                      ? 'border-[#0051FF] bg-[#0051FF] text-white dark:border-[var(--legendary-yellow)] dark:bg-[var(--legendary-yellow)] dark:text-black'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
                  }`}
                >
                  Conter inteiro
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFitMode('cover');
                    invalidateGif();
                  }}
                  aria-pressed={fitMode === 'cover'}
                  className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                    fitMode === 'cover'
                      ? 'border-[#0051FF] bg-[#0051FF] text-white dark:border-[var(--legendary-yellow)] dark:bg-[var(--legendary-yellow)] dark:text-black'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
                  }`}
                >
                  Preencher
                </button>
              </div>
            </div>

            {/* Background color for contain */}
            {fitMode === 'contain' && (
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Cor de fundo
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setBgColor('#000000');
                      invalidateGif();
                    }}
                    aria-pressed={bgColor === '#000000'}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                      bgColor === '#000000'
                        ? 'border-[#0051FF] bg-zinc-950 text-white dark:border-[var(--legendary-yellow)]'
                        : 'border-zinc-200 bg-transparent text-zinc-700 dark:border-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    Preto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBgColor('#FFFFFF');
                      invalidateGif();
                    }}
                    aria-pressed={bgColor === '#FFFFFF'}
                    className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors ${
                      bgColor === '#FFFFFF'
                        ? 'border-[#0051FF] bg-white text-black dark:border-[var(--legendary-yellow)]'
                        : 'border-zinc-200 bg-transparent text-zinc-700 dark:border-zinc-800 dark:text-zinc-300'
                    }`}
                  >
                    Branco
                  </button>
                </div>
              </div>
            )}

            {/* Loop toggle */}
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3.5 py-2.5 text-xs dark:border-zinc-800">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                Loop infinito
              </span>
              <input
                type="checkbox"
                checked={loop}
                onChange={(e) => {
                  setLoop(e.target.checked);
                  invalidateGif();
                }}
                className="h-4 w-4 accent-[#0051FF] dark:accent-[var(--legendary-yellow)]"
              />
            </label>

            {/* Encoding progress */}
            {isEncoding && (
              <div className="space-y-2" role="status" aria-live="polite">
                <div className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300">
                  <span>Codificando GIF...</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {encodeProgress}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-[#0051FF] transition-all duration-150 dark:bg-[var(--legendary-yellow)]"
                    style={{width: `${encodeProgress}%`}}
                  />
                </div>
              </div>
            )}

            {/* CTAs */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={handleEncodeGif}
                disabled={isEncoding || frames.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
              >
                <Film className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isEncoding
                    ? 'Gerando GIF...'
                    : gifUrl
                      ? 'Gerar GIF novamente'
                      : 'Gerar GIF'}
                </span>
              </button>

              {gifBlob && (
                <button
                  type="button"
                  onClick={handleDownloadGif}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-transparent px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:border-[#0051FF] hover:text-[#0051FF] dark:border-zinc-700 dark:text-white dark:hover:border-[var(--legendary-yellow)] dark:hover:text-[var(--legendary-yellow)]"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Exportar GIF ({formatKB(gifBlob.size)})</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
