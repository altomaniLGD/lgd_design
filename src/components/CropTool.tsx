import {useCallback, useEffect, useRef, useState} from 'react';
import {
  ReactCrop,
  centerCrop,
  makeAspectCrop,
  type Crop,
  type PixelCrop,
} from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import {Download, RotateCcw, RotateCw, Scissors} from 'lucide-react';
import {DropZone} from './DropZone';
import {SendToMenu} from './SendToMenu';
import type {EditorToolId, ToastTone, TransferredAsset} from '../types/app';
import {
  downloadBlob,
  formatKB,
  normalizeRotation,
  replaceExtension,
  rotateImageFile,
  validateImageFile,
  type RotationAngle,
} from '../utils/fileHelpers';

interface AspectOption {
  id: string;
  label: string;
  ratio: number | undefined;
}

const ASPECT_OPTIONS: AspectOption[] = [
  {id: 'free', label: 'Livre', ratio: undefined},
  {id: '1:1', label: '1:1', ratio: 1},
  {id: '4:5', label: '4:5', ratio: 4 / 5},
  {id: '16:9', label: '16:9', ratio: 16 / 9},
  {id: '9:16', label: '9:16', ratio: 9 / 16},
];

interface CropPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

const PRESETS: CropPreset[] = [
  {id: 'post', label: 'Post', width: 1080, height: 1080},
  {id: 'retrato', label: 'Retrato', width: 1080, height: 1350},
  {id: 'stories', label: 'Stories', width: 1080, height: 1920},
  {id: 'linkedin', label: 'Capa do LinkedIn', width: 1584, height: 396},
  {id: 'youtube', label: 'YouTube', width: 1280, height: 720},
];

interface CropToolProps {
  incomingAsset: TransferredAsset | null;
  onAssetConsumed: (id: string) => void;
  onSendToTool: (target: EditorToolId, file: File, sourceLabel: string) => void;
  notify: (text: string, tone?: ToastTone) => void;
}

function buildCenteredCrop(
  mediaWidth: number,
  mediaHeight: number,
  aspectRatio: number
): Crop {
  return centerCrop(
    makeAspectCrop(
      {
        unit: '%',
        width: 85,
      },
      aspectRatio,
      mediaWidth,
      mediaHeight
    ),
    mediaWidth,
    mediaHeight
  );
}

export function CropTool({
  incomingAsset,
  onAssetConsumed,
  onSendToTool,
  notify,
}: CropToolProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [imgSrc, setImgSrc] = useState<string>('');
  const [naturalSize, setNaturalSize] = useState<{w: number; h: number} | null>(
    null
  );
  const [crop, setCrop] = useState<Crop>();
  const [completedCrop, setCompletedCrop] = useState<PixelCrop>();
  const [aspect, setAspect] = useState<number | undefined>(undefined);
  const [activeAspectId, setActiveAspectId] = useState<string>('free');
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [outputWidth, setOutputWidth] = useState<number>(1080);
  const [outputHeight, setOutputHeight] = useState<number>(1080);
  const [rotation, setRotation] = useState<RotationAngle>(0);
  const [isRotating, setIsRotating] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const loadFile = useCallback(
    (file: File, fromLabel?: string) => {
      const check = validateImageFile(file, [
        'image/png',
        'image/jpeg',
        'image/webp',
      ]);
      if (!check.valid) {
        notify(check.error ?? 'Arquivo inválido.', 'error');
        return;
      }
      if (check.warning) {
        notify(check.warning, 'warning');
      }

      setImgSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setSourceFile(file);
      setRotation(0);
      setActivePresetId(null);
      setCrop(undefined);
      setCompletedCrop(undefined);
      setNaturalSize(null);

      if (fromLabel) {
        notify(`Imagem recebida de ${fromLabel}.`, 'success');
      }
    },
    [notify]
  );

  useEffect(() => {
    if (incomingAsset && incomingAsset.target === 'crop') {
      loadFile(incomingAsset.file, incomingAsset.sourceLabel);
      onAssetConsumed(incomingAsset.id);
    }
  }, [incomingAsset, loadFile, onAssetConsumed]);

  useEffect(() => {
    return () => {
      if (imgSrc) URL.revokeObjectURL(imgSrc);
    };
  }, [imgSrc]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    setNaturalSize({w: natW, h: natH});

    const initialAspect = aspect ?? natW / natH;
    const nextCrop = aspect
      ? buildCenteredCrop(img.width, img.height, initialAspect)
      : {
          unit: '%' as const,
          x: 5,
          y: 5,
          width: 90,
          height: 90,
        };
    setCrop(nextCrop);

    const pxCrop: PixelCrop = {
      unit: 'px',
      x: Math.round((nextCrop.x / 100) * img.width),
      y: Math.round((nextCrop.y / 100) * img.height),
      width: Math.round((nextCrop.width / 100) * img.width),
      height: Math.round((nextCrop.height / 100) * img.height),
    };
    setCompletedCrop(pxCrop);

    if (!activePresetId) {
      const scaleX = natW / img.width;
      const scaleY = natH / img.height;
      setOutputWidth(Math.max(1, Math.round(pxCrop.width * scaleX)));
      setOutputHeight(Math.max(1, Math.round(pxCrop.height * scaleY)));
    }
  };

  const syncDimensionsFromCrop = (pxCrop: PixelCrop) => {
    const img = imgRef.current;
    if (!img || !pxCrop.width || !pxCrop.height) return;
    if (activePresetId) return;
    const scaleX = img.naturalWidth / img.width;
    const scaleY = img.naturalHeight / img.height;
    setOutputWidth(Math.max(1, Math.round(pxCrop.width * scaleX)));
    setOutputHeight(Math.max(1, Math.round(pxCrop.height * scaleY)));
  };

  const selectAspect = (opt: AspectOption) => {
    setActiveAspectId(opt.id);
    setActivePresetId(null);
    setAspect(opt.ratio);

    const img = imgRef.current;
    if (!img) return;

    if (opt.ratio) {
      const nextCrop = buildCenteredCrop(img.width, img.height, opt.ratio);
      setCrop(nextCrop);
      const pxCrop: PixelCrop = {
        unit: 'px',
        x: Math.round((nextCrop.x / 100) * img.width),
        y: Math.round((nextCrop.y / 100) * img.height),
        width: Math.round((nextCrop.width / 100) * img.width),
        height: Math.round((nextCrop.height / 100) * img.height),
      };
      setCompletedCrop(pxCrop);
      const scaleX = img.naturalWidth / img.width;
      const realW = Math.max(1, Math.round(pxCrop.width * scaleX));
      setOutputWidth(realW);
      setOutputHeight(Math.max(1, Math.round(realW / opt.ratio)));
    }
  };

  const selectPreset = (preset: CropPreset) => {
    const ratio = preset.width / preset.height;
    setActivePresetId(preset.id);
    setAspect(ratio);
    setOutputWidth(preset.width);
    setOutputHeight(preset.height);

    const matchedAspect = ASPECT_OPTIONS.find(
      (opt) => opt.ratio && Math.abs(opt.ratio - ratio) < 0.005
    );
    setActiveAspectId(matchedAspect ? matchedAspect.id : 'preset');

    const img = imgRef.current;
    if (!img) return;
    const nextCrop = buildCenteredCrop(img.width, img.height, ratio);
    setCrop(nextCrop);
    setCompletedCrop({
      unit: 'px',
      x: Math.round((nextCrop.x / 100) * img.width),
      y: Math.round((nextCrop.y / 100) * img.height),
      width: Math.round((nextCrop.width / 100) * img.width),
      height: Math.round((nextCrop.height / 100) * img.height),
    });
  };

  const handleWidthChange = (raw: string) => {
    const val = Math.max(1, Math.min(8000, parseInt(raw, 10) || 1));
    setOutputWidth(val);
    if (aspect) {
      setOutputHeight(Math.max(1, Math.round(val / aspect)));
    }
  };

  const handleHeightChange = (raw: string) => {
    const val = Math.max(1, Math.min(8000, parseInt(raw, 10) || 1));
    setOutputHeight(val);
    if (aspect) {
      setOutputWidth(Math.max(1, Math.round(val * aspect)));
    }
  };

  const renderCroppedBlob = async (): Promise<Blob | null> => {
    const img = imgRef.current;
    if (!img || !completedCrop || !completedCrop.width || !completedCrop.height) {
      return null;
    }

    const scaleX = img.naturalWidth / img.width;
    const scaleY = img.naturalHeight / img.height;

    const srcX = completedCrop.x * scaleX;
    const srcY = completedCrop.y * scaleY;
    const srcW = completedCrop.width * scaleX;
    const srcH = completedCrop.height * scaleY;

    const canvas = document.createElement('canvas');
    const targetW = Math.max(1, Math.round(outputWidth));
    const targetH = Math.max(1, Math.round(outputHeight));
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, targetW, targetH);

    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
  };

  const handleExportPNG = async () => {
    if (!sourceFile) return;
    setIsExporting(true);
    try {
      const blob = await renderCroppedBlob();
      if (!blob) {
        notify('Selecione uma área válida para recortar.', 'warning');
        return;
      }
      const presetSuffix = activePresetId ? `-${activePresetId}` : '';
      const filename = replaceExtension(
        `${sourceFile.name.replace(/\.[^.]+$/, '')}-crop${presetSuffix}`,
        'png'
      );
      downloadBlob(blob, filename);
      notify(
        `PNG exportado (${outputWidth}×${outputHeight} px · ${formatKB(blob.size)}).`,
        'success'
      );
    } catch {
      notify('Não foi possível gerar o recorte. Tente novamente.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleRotate = async (delta: number) => {
    if (!sourceFile || isRotating) return;
    const nextAngle = normalizeRotation(rotation + delta);
    setIsRotating(true);
    try {
      const rotated = await rotateImageFile(sourceFile, nextAngle);
      setImgSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(rotated);
      });
      setRotation(nextAngle);
      setCrop(undefined);
      setCompletedCrop(undefined);
      setNaturalSize(null);
      notify(`Imagem rotacionada para ${nextAngle}°.`, 'info');
    } catch {
      notify('Não foi possível rotacionar a imagem.', 'error');
    } finally {
      setIsRotating(false);
    }
  };

  const handleSendTo = async (target: EditorToolId) => {
    if (!sourceFile) return;
    setIsExporting(true);
    try {
      const blob = await renderCroppedBlob();
      if (!blob) {
        notify('Selecione uma área válida antes de enviar.', 'warning');
        return;
      }
      const filename = replaceExtension(
        `${sourceFile.name.replace(/\.[^.]+$/, '')}-crop`,
        'png'
      );
      const file = new File([blob], filename, {type: 'image/png'});
      onSendToTool(target, file, 'Crop');
    } catch {
      notify('Falha ao preparar a imagem recortada.', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleReset = () => {
    if (imgSrc) URL.revokeObjectURL(imgSrc);
    setImgSrc('');
    setSourceFile(null);
    setRotation(0);
    setNaturalSize(null);
    setCrop(undefined);
    setCompletedCrop(undefined);
    setActivePresetId(null);
    setActiveAspectId('free');
    setAspect(undefined);
  };

  return (
    <section aria-labelledby="crop-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="crop-heading"
            className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white sm:text-3xl"
          >
            Crop
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Recorte em PNG ou JPG com proporção livre, fixa ou presets prontos e exportação em PNG.
          </p>
        </div>

        {sourceFile && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-zinc-400 dark:hover:bg-zinc-900"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Limpar e começar de novo</span>
          </button>
        )}
      </div>

      {!imgSrc ? (
        <DropZone
          id="crop-file-input"
          accept="image/png,image/jpeg,image/webp"
          onFiles={(files) => files[0] && loadFile(files[0])}
          title="Envie uma imagem para recortar"
          subtitle="PNG ou JPG (arquivos locais, sem upload para servidores)"
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          {/* Canvas Area */}
          <div className="space-y-3">
            <div className="checkerboard-bg flex min-h-[320px] items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800 sm:min-h-[440px]">
              <ReactCrop
                crop={crop}
                onChange={(_, percentCrop) => setCrop(percentCrop)}
                onComplete={(pxCrop) => {
                  setCompletedCrop(pxCrop);
                  syncDimensionsFromCrop(pxCrop);
                }}
                aspect={aspect}
                keepSelection
                className="max-h-[65vh]"
              >
                <img
                  ref={imgRef}
                  src={imgSrc}
                  alt={sourceFile?.name ?? 'Imagem para recorte'}
                  onLoad={handleImageLoad}
                  className="max-h-[62vh] w-auto max-w-full object-contain"
                />
              </ReactCrop>
            </div>

            {sourceFile && naturalSize && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <span className="truncate font-medium text-zinc-900 dark:text-zinc-200">
                  {sourceFile.name}
                </span>
                <span className="font-mono tabular-nums">
                  Original: {naturalSize.w}×{naturalSize.h} px · {formatKB(sourceFile.size)}
                </span>
              </div>
            )}
          </div>

          {/* Control Panel */}
          <div className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#0c0c0c]">
            {/* Rotation */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Rotação
                </span>
                <span className="font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                  {rotation}°
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={isRotating}
                  onClick={() => handleRotate(-90)}
                  aria-label="Girar 90 graus para a esquerda"
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>-90°</span>
                </button>
                <button
                  type="button"
                  disabled={isRotating}
                  onClick={() => handleRotate(90)}
                  aria-label="Girar 90 graus para a direita"
                  className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>+90°</span>
                </button>
                <button
                  type="button"
                  disabled={isRotating}
                  onClick={() => handleRotate(180)}
                  aria-label="Girar 180 graus"
                  className="inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
                >
                  180°
                </button>
              </div>
            </div>

            {/* Aspect Ratio */}
            <div className="space-y-2.5">
              <label className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Proporção
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {ASPECT_OPTIONS.map((opt) => {
                  const active = activeAspectId === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => selectAspect(opt)}
                      aria-pressed={active}
                      className={`whitespace-nowrap rounded-lg border px-1.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#0051FF] bg-[#0051FF] text-white dark:border-[var(--legendary-yellow)] dark:bg-[var(--legendary-yellow)] dark:text-black'
                          : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-600'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Output dimensions */}
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Saída em pixels
              </span>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    Largura (px)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={8000}
                    value={outputWidth}
                    onChange={(e) => handleWidthChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-sm tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                    Altura (px)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={8000}
                    value={outputHeight}
                    onChange={(e) => handleHeightChange(e.target.value)}
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-sm tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
              </div>
            </div>

            {/* Presets */}
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Presets rápidos
              </span>
              <div className="flex flex-col gap-1.5">
                {PRESETS.map((preset) => {
                  const active = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => selectPreset(preset)}
                      aria-pressed={active}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'border-[#0051FF] bg-[#0051FF]/8 font-semibold text-[#0051FF] dark:border-[var(--legendary-yellow)] dark:bg-[var(--legendary-yellow)]/10 dark:text-[var(--legendary-yellow)]'
                          : 'border-zinc-200 bg-transparent text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50 dark:border-zinc-800 dark:text-zinc-200 dark:hover:border-zinc-600 dark:hover:bg-zinc-900'
                      }`}
                    >
                      <span>{preset.label}</span>
                      <span className="font-mono tabular-nums text-[11px] opacity-80">
                        {preset.width}×{preset.height}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Primary CTA */}
            <button
              type="button"
              onClick={handleExportPNG}
              disabled={isExporting || !completedCrop?.width}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
            >
              {isExporting ? (
                <span>Gerando PNG...</span>
              ) : (
                <>
                  <Scissors className="h-4 w-4" aria-hidden="true" />
                  <span>Exportar PNG</span>
                  <Download className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                </>
              )}
            </button>

            <SendToMenu
              currentTool="crop"
              onSend={handleSendTo}
              disabled={isExporting || !completedCrop?.width}
            />
          </div>
        </div>
      )}
    </section>
  );
}
