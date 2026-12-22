import {useCallback, useEffect, useRef, useState} from 'react';
import {Download, Eye, RotateCcw, SlidersHorizontal, Sparkles} from 'lucide-react';
import {DropZone} from './DropZone';
import {SendToMenu} from './SendToMenu';
import type {EditorToolId, ToastTone, TransferredAsset} from '../types/app';
import {
  downloadBlob,
  formatKB,
  loadImageElement,
  mimeToExtension,
  replaceExtension,
  validateImageFile,
} from '../utils/fileHelpers';

interface AdjustParams {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  levelBlack: number; // 0 to 254
  levelGamma: number; // 0.2 to 3.0
  levelWhite: number; // 1 to 255
}

const DEFAULT_PARAMS: AdjustParams = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  levelBlack: 0,
  levelGamma: 1,
  levelWhite: 255,
};

type OutputFormat = 'image/png' | 'image/jpeg' | 'image/webp';

interface AdjustToolProps {
  incomingAsset: TransferredAsset | null;
  onAssetConsumed: (id: string) => void;
  onSendToTool: (target: EditorToolId, file: File, sourceLabel: string) => void;
  notify: (text: string, tone?: ToastTone) => void;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function buildLevelsLUT(
  black: number,
  gamma: number,
  white: number
): Uint8Array {
  const lut = new Uint8Array(256);
  const safeBlack = Math.max(0, Math.min(254, black));
  const safeWhite = Math.max(safeBlack + 1, Math.min(255, white));
  const range = safeWhite - safeBlack;
  const invGamma = 1 / Math.max(0.2, Math.min(3.0, gamma));

  for (let i = 0; i < 256; i++) {
    let norm = (i - safeBlack) / range;
    if (norm < 0) norm = 0;
    else if (norm > 1) norm = 1;
    lut[i] = clampByte(Math.pow(norm, invGamma) * 255);
  }
  return lut;
}

function applyAdjustmentsToImageData(
  source: ImageData,
  target: ImageData,
  params: AdjustParams
): Uint32Array {
  const src = source.data;
  const dst = target.data;
  const levelsLut = buildLevelsLUT(
    params.levelBlack,
    params.levelGamma,
    params.levelWhite
  );

  // Brightness offset (-100..100 mapped cleanly)
  const brightnessOffset = (params.brightness / 100) * 128;

  // Contrast factor
  const cVal = (params.contrast / 100) * 128;
  const contrastFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));

  // Saturation factor (0 = grayscale, 1 = normal, 2 = vivid)
  const satFactor = 1 + params.saturation / 100;

  const histogram = new Uint32Array(256);

  for (let i = 0; i < src.length; i += 4) {
    // 1. Apply Levels LUT per channel
    let r = levelsLut[src[i]];
    let g = levelsLut[src[i + 1]];
    let b = levelsLut[src[i + 2]];

    // 2. Apply Brightness
    r += brightnessOffset;
    g += brightnessOffset;
    b += brightnessOffset;

    // 3. Apply Contrast
    r = contrastFactor * (r - 128) + 128;
    g = contrastFactor * (g - 128) + 128;
    b = contrastFactor * (b - 128) + 128;

    // 4. Apply Saturation (Rec. 709 luminance)
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    r = lum + (r - lum) * satFactor;
    g = lum + (g - lum) * satFactor;
    b = lum + (b - lum) * satFactor;

    const rr = clampByte(r);
    const gg = clampByte(g);
    const bb = clampByte(b);

    dst[i] = rr;
    dst[i + 1] = gg;
    dst[i + 2] = bb;
    dst[i + 3] = src[i + 3];

    const outLum = clampByte(0.2126 * rr + 0.7152 * gg + 0.0722 * bb);
    histogram[outLum]++;
  }

  return histogram;
}

export function AdjustTool({
  incomingAsset,
  onAssetConsumed,
  onSendToTool,
  notify,
}: AdjustToolProps) {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [imgSrc, setImgSrc] = useState<string>('');
  const [naturalSize, setNaturalSize] = useState<{w: number; h: number} | null>(
    null
  );
  const [params, setParams] = useState<AdjustParams>(DEFAULT_PARAMS);
  const [showOriginal, setShowOriginal] = useState(false);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('image/png');
  const [isExporting, setIsExporting] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const histogramCanvasRef = useRef<HTMLCanvasElement>(null);
  const originalPreviewDataRef = useRef<ImageData | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);

  const loadFile = useCallback(
    async (file: File, fromLabel?: string) => {
      const check = validateImageFile(file, [
        'image/png',
        'image/jpeg',
        'image/webp',
      ]);
      if (!check.valid) {
        notify(check.error ?? 'Arquivo inválido.', 'error');
        return;
      }
      if (check.warning) notify(check.warning, 'warning');

      const url = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(url);
        loadedImageRef.current = img;
        setNaturalSize({w: img.naturalWidth, h: img.naturalHeight});

        // Build downscaled preview ImageData for instant 60fps slider response
        const maxDim = 1100;
        const scale = Math.min(
          1,
          maxDim / Math.max(img.naturalWidth, img.naturalHeight)
        );
        const pw = Math.max(1, Math.round(img.naturalWidth * scale));
        const ph = Math.max(1, Math.round(img.naturalHeight * scale));

        const off = document.createElement('canvas');
        off.width = pw;
        off.height = ph;
        const offCtx = off.getContext('2d', {willReadFrequently: true});
        if (offCtx) {
          offCtx.drawImage(img, 0, 0, pw, ph);
          originalPreviewDataRef.current = offCtx.getImageData(0, 0, pw, ph);
        }

        setImgSrc((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setSourceFile(file);
        setParams(DEFAULT_PARAMS);
        setShowOriginal(false);

        if (fromLabel) {
          notify(`Imagem recebida de ${fromLabel}.`, 'success');
        }
      } catch {
        URL.revokeObjectURL(url);
        notify('Não foi possível carregar a imagem.', 'error');
      }
    },
    [notify]
  );

  useEffect(() => {
    if (incomingAsset && incomingAsset.target === 'adjust') {
      loadFile(incomingAsset.file, incomingAsset.sourceLabel);
      onAssetConsumed(incomingAsset.id);
    }
  }, [incomingAsset, loadFile, onAssetConsumed]);

  useEffect(() => {
    return () => {
      if (imgSrc) URL.revokeObjectURL(imgSrc);
    };
  }, [imgSrc]);

  // Draw live preview canvas & histogram whenever params or showOriginal changes
  useEffect(() => {
    const srcData = originalPreviewDataRef.current;
    const canvas = previewCanvasRef.current;
    if (!srcData || !canvas) return;

    canvas.width = srcData.width;
    canvas.height = srcData.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let histogram: Uint32Array;
    if (showOriginal) {
      ctx.putImageData(srcData, 0, 0);
      histogram = new Uint32Array(256);
      const d = srcData.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = clampByte(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
        histogram[lum]++;
      }
    } else {
      const outData = ctx.createImageData(srcData.width, srcData.height);
      histogram = applyAdjustmentsToImageData(srcData, outData, params);
      ctx.putImageData(outData, 0, 0);
    }

    // Draw histogram
    const hCanvas = histogramCanvasRef.current;
    if (!hCanvas) return;
    const hCtx = hCanvas.getContext('2d');
    if (!hCtx) return;

    const hw = hCanvas.width;
    const hh = hCanvas.height;
    hCtx.clearRect(0, 0, hw, hh);

    let maxVal = 1;
    for (let i = 0; i < 256; i++) {
      if (histogram[i] > maxVal) maxVal = histogram[i];
    }

    const isDark = document.documentElement.classList.contains('dark');
    hCtx.fillStyle = isDark ? 'rgba(242, 247, 41, 0.72)' : 'rgba(0, 81, 255, 0.72)';

    const barW = hw / 256;
    for (let i = 0; i < 256; i++) {
      const norm = histogram[i] / maxVal;
      const barH = Math.max(0, Math.sqrt(norm) * (hh - 4));
      hCtx.fillRect(i * barW, hh - barH, Math.ceil(barW), barH);
    }

    // Draw black/white level markers
    const blackX = (params.levelBlack / 255) * hw;
    const whiteX = (params.levelWhite / 255) * hw;
    hCtx.fillStyle = isDark ? '#ffffff' : '#0a0a0a';
    hCtx.fillRect(blackX, 0, 1.5, hh);
    hCtx.fillRect(Math.max(0, whiteX - 1.5), 0, 1.5, hh);
  }, [params, showOriginal, imgSrc]);

  const updateParam = <K extends keyof AdjustParams>(
    key: K,
    value: AdjustParams[K]
  ) => {
    setParams((prev) => {
      const next = {...prev, [key]: value};
      if (key === 'levelBlack' && next.levelBlack >= next.levelWhite) {
        next.levelWhite = Math.min(255, next.levelBlack + 1);
      }
      if (key === 'levelWhite' && next.levelWhite <= next.levelBlack) {
        next.levelBlack = Math.max(0, next.levelWhite - 1);
      }
      return next;
    });
  };

  const applyAutoLevels = () => {
    const srcData = originalPreviewDataRef.current;
    if (!srcData) return;

    const hist = new Uint32Array(256);
    const d = srcData.data;
    const totalPixels = srcData.width * srcData.height;
    for (let i = 0; i < d.length; i += 4) {
      const lum = clampByte(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
      hist[lum]++;
    }

    const lowTarget = totalPixels * 0.01;
    const highTarget = totalPixels * 0.99;
    let sum = 0;
    let black = 0;
    let white = 255;

    for (let i = 0; i < 256; i++) {
      sum += hist[i];
      if (sum >= lowTarget) {
        black = i;
        break;
      }
    }
    sum = 0;
    for (let i = 0; i < 256; i++) {
      sum += hist[i];
      if (sum >= highTarget) {
        white = i;
        break;
      }
    }

    if (white <= black + 10) {
      black = 0;
      white = 255;
    }

    setParams((prev) => ({
      ...prev,
      levelBlack: Math.min(240, black),
      levelWhite: Math.max(Math.min(240, black) + 10, white),
      levelGamma: 1,
    }));
    notify(`Auto Levels aplicado (${black} – ${white}).`, 'success');
  };

  const renderFullResolutionBlob = async (
    format: OutputFormat
  ): Promise<Blob | null> => {
    const img = loadedImageRef.current;
    if (!img) return null;

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    if (!ctx) return null;

    if (format === 'image/jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0);

    const srcData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const outData = ctx.createImageData(canvas.width, canvas.height);
    applyAdjustmentsToImageData(srcData, outData, params);
    ctx.putImageData(outData, 0, 0);

    const quality = format === 'image/png' ? undefined : 0.92;
    return new Promise((resolve) => canvas.toBlob(resolve, format, quality));
  };

  const handleExport = async () => {
    if (!sourceFile) return;
    setIsExporting(true);
    try {
      const blob = await renderFullResolutionBlob(outputFormat);
      if (!blob) throw new Error('Falha ao renderizar');
      const ext = mimeToExtension(outputFormat);
      const filename = replaceExtension(
        `${sourceFile.name.replace(/\.[^.]+$/, '')}-ajustada`,
        ext
      );
      downloadBlob(blob, filename);
      notify(`Imagem ajustada exportada (${formatKB(blob.size)}).`, 'success');
    } catch {
      notify('Não foi possível exportar a imagem ajustada.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleSendTo = async (target: EditorToolId) => {
    if (!sourceFile) return;
    setIsExporting(true);
    try {
      const blob = await renderFullResolutionBlob('image/png');
      if (!blob) return;
      const file = new File(
        [blob],
        replaceExtension(`${sourceFile.name.replace(/\.[^.]+$/, '')}-ajustada`, 'png'),
        {type: 'image/png'}
      );
      onSendToTool(target, file, 'Ajustar');
    } catch {
      notify('Falha ao preparar imagem ajustada.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleClear = () => {
    if (imgSrc) URL.revokeObjectURL(imgSrc);
    setImgSrc('');
    setSourceFile(null);
    setNaturalSize(null);
    originalPreviewDataRef.current = null;
    loadedImageRef.current = null;
    setParams(DEFAULT_PARAMS);
    setShowOriginal(false);
  };

  const isModified =
    params.brightness !== 0 ||
    params.contrast !== 0 ||
    params.saturation !== 0 ||
    params.levelBlack !== 0 ||
    params.levelGamma !== 1 ||
    params.levelWhite !== 255;

  return (
    <section aria-labelledby="adjust-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="adjust-heading"
            className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white sm:text-3xl"
          >
            Ajustar imagem
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Inputs rápidos para saturação, brilho, contraste e levels com histograma em tempo real.
          </p>
        </div>

        {sourceFile && (
          <div className="flex items-center gap-2">
            {isModified && (
              <button
                type="button"
                onClick={() => setParams(DEFAULT_PARAMS)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)] dark:hover:bg-zinc-900"
              >
                <span>Zerar ajustes</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-zinc-400 dark:hover:bg-zinc-900"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpar</span>
            </button>
          </div>
        )}
      </div>

      {!imgSrc ? (
        <DropZone
          id="adjust-file-input"
          accept="image/png,image/jpeg,image/webp"
          onFiles={(files) => files[0] && loadFile(files[0])}
          title="Envie uma imagem para ajustar"
          subtitle="Ajuste brilho, contraste, saturação e levels localmente, sem enviar nada"
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_350px] lg:items-start">
          {/* Preview Canvas */}
          <div className="space-y-3">
            <div className="checkerboard-bg relative flex min-h-[320px] items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800 sm:min-h-[440px]">
              <canvas
                ref={previewCanvasRef}
                aria-label="Prévia da imagem ajustada"
                className="max-h-[62vh] w-auto max-w-full rounded object-contain"
              />

              <button
                type="button"
                onClick={() => setShowOriginal((v) => !v)}
                aria-pressed={showOriginal}
                className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-black/75 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-xs transition-colors hover:bg-black"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showOriginal ? 'Vendo original' : 'Ver original'}</span>
              </button>
            </div>

            {sourceFile && naturalSize && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <span className="truncate font-medium text-zinc-900 dark:text-zinc-200">
                  {sourceFile.name}
                </span>
                <span className="font-mono tabular-nums">
                  {naturalSize.w}×{naturalSize.h} px · {formatKB(sourceFile.size)}
                </span>
              </div>
            )}

            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Atalhos:
              </span>
              <button
                type="button"
                onClick={() => setParams(DEFAULT_PARAMS)}
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 dark:border-zinc-800 dark:bg-[#0c0c0c] dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
              >
                Original
              </button>
              <button
                type="button"
                onClick={applyAutoLevels}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#0051FF] transition-colors hover:border-[#0051FF] dark:border-zinc-800 dark:bg-[#0c0c0c] dark:text-[var(--legendary-yellow)] dark:hover:border-[var(--legendary-yellow)]"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>Auto Levels</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setParams({
                    ...DEFAULT_PARAMS,
                    contrast: 15,
                    saturation: 35,
                    brightness: 6,
                  })
                }
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 dark:border-zinc-800 dark:bg-[#0c0c0c] dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
              >
                Vibrante
              </button>
              <button
                type="button"
                onClick={() =>
                  setParams({
                    ...DEFAULT_PARAMS,
                    contrast: 35,
                    levelBlack: 14,
                    levelWhite: 242,
                  })
                }
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 dark:border-zinc-800 dark:bg-[#0c0c0c] dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
              >
                Alto contraste
              </button>
              <button
                type="button"
                onClick={() =>
                  setParams({
                    ...DEFAULT_PARAMS,
                    saturation: -100,
                    contrast: 20,
                  })
                }
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 dark:border-zinc-800 dark:bg-[#0c0c0c] dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
              >
                Preto e branco
              </button>
            </div>
          </div>

          {/* Controls Panel */}
          <div className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#0c0c0c]">
            {/* Brightness */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label
                  htmlFor="adj-brightness"
                  className="font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Brilho
                </label>
                <div className="flex items-center gap-1">
                  {[-25, 0, 25].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => updateParam('brightness', v)}
                      className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-600 hover:border-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
                    >
                      {v > 0 ? `+${v}` : v}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={-100}
                    max={100}
                    value={params.brightness}
                    onChange={(e) =>
                      updateParam(
                        'brightness',
                        Math.max(-100, Math.min(100, Number(e.target.value) || 0))
                      )
                    }
                    aria-label="Valor numérico de brilho"
                    className="ml-1 w-14 rounded border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 text-right font-mono text-xs tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </div>
              </div>
              <input
                id="adj-brightness"
                type="range"
                min={-100}
                max={100}
                value={params.brightness}
                onChange={(e) => updateParam('brightness', Number(e.target.value))}
                className="lgd-range w-full"
              />
            </div>

            {/* Contrast */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label
                  htmlFor="adj-contrast"
                  className="font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Contraste
                </label>
                <div className="flex items-center gap-1">
                  {[-25, 0, 25].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => updateParam('contrast', v)}
                      className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-600 hover:border-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
                    >
                      {v > 0 ? `+${v}` : v}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={-100}
                    max={100}
                    value={params.contrast}
                    onChange={(e) =>
                      updateParam(
                        'contrast',
                        Math.max(-100, Math.min(100, Number(e.target.value) || 0))
                      )
                    }
                    aria-label="Valor numérico de contraste"
                    className="ml-1 w-14 rounded border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 text-right font-mono text-xs tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </div>
              </div>
              <input
                id="adj-contrast"
                type="range"
                min={-100}
                max={100}
                value={params.contrast}
                onChange={(e) => updateParam('contrast', Number(e.target.value))}
                className="lgd-range w-full"
              />
            </div>

            {/* Saturation */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label
                  htmlFor="adj-saturation"
                  className="font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Saturação
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateParam('saturation', -100)}
                    className="rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] text-zinc-600 hover:border-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
                  >
                    P&amp;B
                  </button>
                  <button
                    type="button"
                    onClick={() => updateParam('saturation', 0)}
                    className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-600 hover:border-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={() => updateParam('saturation', 35)}
                    className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-600 hover:border-zinc-500 dark:border-zinc-800 dark:text-zinc-400"
                  >
                    +35
                  </button>
                  <input
                    type="number"
                    min={-100}
                    max={100}
                    value={params.saturation}
                    onChange={(e) =>
                      updateParam(
                        'saturation',
                        Math.max(-100, Math.min(100, Number(e.target.value) || 0))
                      )
                    }
                    aria-label="Valor numérico de saturação"
                    className="ml-1 w-14 rounded border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 text-right font-mono text-xs tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </div>
              </div>
              <input
                id="adj-saturation"
                type="range"
                min={-100}
                max={100}
                value={params.saturation}
                onChange={(e) => updateParam('saturation', Number(e.target.value))}
                className="lgd-range w-full"
              />
            </div>

            {/* Levels + Histogram */}
            <div className="space-y-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Levels (Níveis)</span>
                </span>
                <button
                  type="button"
                  onClick={applyAutoLevels}
                  className="text-[11px] font-semibold text-[#0051FF] hover:underline dark:text-[var(--legendary-yellow)]"
                >
                  Auto
                </button>
              </div>

              <div className="overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100 p-1.5 dark:border-zinc-800 dark:bg-zinc-950">
                <canvas
                  ref={histogramCanvasRef}
                  width={256}
                  height={64}
                  aria-hidden="true"
                  className="h-14 w-full"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    Preto
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={254}
                    value={params.levelBlack}
                    onChange={(e) =>
                      updateParam(
                        'levelBlack',
                        Math.max(0, Math.min(254, Number(e.target.value) || 0))
                      )
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2 py-1.5 font-mono text-xs tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    Gamma
                  </span>
                  <input
                    type="number"
                    min={0.2}
                    max={3}
                    step={0.05}
                    value={params.levelGamma}
                    onChange={(e) =>
                      updateParam(
                        'levelGamma',
                        Math.max(0.2, Math.min(3, Number(e.target.value) || 1))
                      )
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2 py-1.5 font-mono text-xs tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    Branco
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={255}
                    value={params.levelWhite}
                    onChange={(e) =>
                      updateParam(
                        'levelWhite',
                        Math.max(1, Math.min(255, Number(e.target.value) || 255))
                      )
                    }
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2 py-1.5 font-mono text-xs tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <input
                  type="range"
                  aria-label="Ponto de preto"
                  min={0}
                  max={254}
                  value={params.levelBlack}
                  onChange={(e) => updateParam('levelBlack', Number(e.target.value))}
                  className="lgd-range w-full"
                />
                <input
                  type="range"
                  aria-label="Meio-tom gamma"
                  min={0.2}
                  max={3}
                  step={0.05}
                  value={params.levelGamma}
                  onChange={(e) => updateParam('levelGamma', Number(e.target.value))}
                  className="lgd-range w-full"
                />
                <input
                  type="range"
                  aria-label="Ponto de branco"
                  min={1}
                  max={255}
                  value={params.levelWhite}
                  onChange={(e) => updateParam('levelWhite', Number(e.target.value))}
                  className="lgd-range w-full"
                />
              </div>
            </div>

            {/* Export format */}
            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {(
                [
                  {value: 'image/png', label: 'PNG'},
                  {value: 'image/jpeg', label: 'JPG'},
                  {value: 'image/webp', label: 'WebP'},
                ] as {value: OutputFormat; label: string}[]
              ).map((fmt) => (
                <button
                  key={fmt.value}
                  type="button"
                  onClick={() => setOutputFormat(fmt.value)}
                  aria-pressed={outputFormat === fmt.value}
                  className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                    outputFormat === fmt.value
                      ? 'border-[#0051FF] bg-[#0051FF] text-white dark:border-[var(--legendary-yellow)] dark:bg-[var(--legendary-yellow)] dark:text-black'
                      : 'border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExport}
              disabled={isExporting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>
                {isExporting
                  ? 'Exportando...'
                  : `Exportar ${mimeToExtension(outputFormat).toUpperCase()}`}
              </span>
            </button>

            <SendToMenu
              currentTool="adjust"
              onSend={handleSendTo}
              disabled={isExporting}
            />
          </div>
        </div>
      )}
    </section>
  );
}
