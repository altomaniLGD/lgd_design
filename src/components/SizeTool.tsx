import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import imageCompression from 'browser-image-compression';
import JSZip from 'jszip';
import {
  Download,
  FolderArchive,
  MoveHorizontal,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import {DropZone} from './DropZone';
import {SendToMenu} from './SendToMenu';
import type {EditorToolId, ToastTone, TransferredAsset} from '../types/app';
import {
  createId,
  downloadBlob,
  formatKB,
  mimeToExtension,
  normalizeRotation,
  replaceExtension,
  rotateImageFile,
  validateImageFile,
  type RotationAngle,
} from '../utils/fileHelpers';

type OutputFormat = 'image/jpeg' | 'image/png' | 'image/webp';

interface SizeItem {
  id: string;
  originalFile: File;
  originalUrl: string;
  rotatedOriginalFile: File;
  rotatedOriginalUrl: string;
  rotation: RotationAngle;
  compressedFile: File | null;
  compressedUrl: string | null;
  width: number;
  height: number;
  status: 'pending' | 'processing' | 'done' | 'error';
  errorMessage?: string;
}

interface SizeToolProps {
  incomingAsset: TransferredAsset | null;
  onAssetConsumed: (id: string) => void;
  onSendToTool: (target: EditorToolId, file: File, sourceLabel: string) => void;
  notify: (text: string, tone?: ToastTone) => void;
}

const FORMAT_OPTIONS: {value: OutputFormat; label: string}[] = [
  {value: 'image/webp', label: 'WebP'},
  {value: 'image/jpeg', label: 'JPG'},
  {value: 'image/png', label: 'PNG'},
];

const WIDTH_PRESETS = [
  {label: 'Original', value: 0},
  {label: '2560 px', value: 2560},
  {label: '1920 px', value: 1920},
  {label: '1280 px', value: 1280},
  {label: '1080 px', value: 1080},
  {label: '800 px', value: 800},
];

export function SizeTool({
  incomingAsset,
  onAssetConsumed,
  onSendToTool,
  notify,
}: SizeToolProps) {
  const [items, setItems] = useState<SizeItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [quality, setQuality] = useState<number>(78);
  const [maxWidth, setMaxWidth] = useState<number>(1920);
  const [format, setFormat] = useState<OutputFormat>('image/webp');
  const [splitPos, setSplitPos] = useState<number>(50);
  const [isZipping, setIsZipping] = useState(false);
  const itemsRef = useRef<SizeItem[]>([]);
  const runCounterRef = useRef(0);
  const compareRef = useRef<HTMLDivElement>(null);
  const isDraggingSplit = useRef(false);

  itemsRef.current = items;

  const compressOne = useCallback(
    async (
      file: File,
      q: number,
      maxW: number,
      outFmt: OutputFormat
    ): Promise<{file: File; width: number; height: number}> => {
      const options: Parameters<typeof imageCompression>[1] = {
        useWebWorker: false,
        initialQuality: Math.max(0.1, Math.min(1, q / 100)),
        fileType: outFmt,
        alwaysKeepResolution: true,
        maxSizeMB: 100,
        maxIteration: 6,
      };

      if (maxW > 0) {
        options.maxWidthOrHeight = maxW;
      }

      let resultBlob: Blob = await imageCompression(file, options);

      // Re-encode if user chose JPEG/WebP and quality is low to ensure noticeable compression
      if (outFmt === 'image/jpeg' || outFmt === 'image/webp') {
        const bitmap = await createImageBitmap(resultBlob);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (outFmt === 'image/jpeg') {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          ctx.drawImage(bitmap, 0, 0);
          const encoded = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, outFmt, Math.max(0.1, Math.min(1, q / 100)))
          );
          if (encoded) resultBlob = encoded;
        }
        const ext = mimeToExtension(outFmt);
        const outName = replaceExtension(file.name, ext);
        const finalFile = new File([resultBlob], outName, {type: outFmt});
        const w = bitmap.width;
        const h = bitmap.height;
        bitmap.close();
        return {file: finalFile, width: w, height: h};
      }

      const ext = mimeToExtension(outFmt);
      const outName = replaceExtension(file.name, ext);
      const finalFile = new File([resultBlob], outName, {type: outFmt});
      const bmp = await createImageBitmap(finalFile);
      const w = bmp.width;
      const h = bmp.height;
      bmp.close();
      return {file: finalFile, width: w, height: h};
    },
    []
  );

  const runBatchCompression = useCallback(
    async (
      targetIds: string[],
      q: number,
      maxW: number,
      outFmt: OutputFormat,
      announceDone = false
    ) => {
      const runId = ++runCounterRef.current;

      setItems((prev) =>
        prev.map((it) =>
          targetIds.includes(it.id)
            ? {...it, status: 'processing', errorMessage: undefined}
            : it
        )
      );

      let successCount = 0;
      for (const id of targetIds) {
        if (runCounterRef.current !== runId) return;
        const current = itemsRef.current.find((i) => i.id === id);
        if (!current) continue;

        try {
          const {file, width, height} = await compressOne(
            current.rotatedOriginalFile,
            q,
            maxW,
            outFmt
          );
          if (runCounterRef.current !== runId) return;
          const nextUrl = URL.createObjectURL(file);

          setItems((prev) =>
            prev.map((it) => {
              if (it.id !== id) return it;
              if (it.compressedUrl) URL.revokeObjectURL(it.compressedUrl);
              return {
                ...it,
                compressedFile: file,
                compressedUrl: nextUrl,
                width,
                height,
                status: 'done',
              };
            })
          );
          successCount++;
        } catch {
          if (runCounterRef.current !== runId) return;
          setItems((prev) =>
            prev.map((it) =>
              it.id === id
                ? {
                    ...it,
                    status: 'error',
                    errorMessage: 'Erro ao comprimir esta imagem.',
                  }
                : it
            )
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      if (announceDone && successCount > 0 && runCounterRef.current === runId) {
        notify(
          successCount === 1
            ? 'Imagem comprimida com sucesso.'
            : `${successCount} imagens comprimidas com sucesso.`,
          'success'
        );
      }
    },
    [compressOne, notify]
  );

  const addFiles = useCallback(
    (files: File[], fromLabel?: string) => {
      const accepted: SizeItem[] = [];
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
        const origUrl = URL.createObjectURL(file);
        accepted.push({
          id: createId('size'),
          originalFile: file,
          originalUrl: origUrl,
          rotatedOriginalFile: file,
          rotatedOriginalUrl: origUrl,
          rotation: 0,
          compressedFile: null,
          compressedUrl: null,
          width: 0,
          height: 0,
          status: 'pending',
        });
      }

      if (accepted.length === 0) return;

      setItems((prev) => [...prev, ...accepted]);
      setSelectedId((prev) => prev ?? accepted[0].id);
      if (fromLabel) {
        notify(`Imagem recebida de ${fromLabel}.`, 'success');
      }

      setTimeout(() => {
        runBatchCompression(
          accepted.map((a) => a.id),
          quality,
          maxWidth,
          format,
          accepted.length > 1
        );
      }, 20);
    },
    [format, maxWidth, notify, quality, runBatchCompression]
  );

  useEffect(() => {
    if (incomingAsset && incomingAsset.target === 'size') {
      addFiles([incomingAsset.file], incomingAsset.sourceLabel);
      onAssetConsumed(incomingAsset.id);
    }
  }, [incomingAsset, addFiles, onAssetConsumed]);

  // Debounced re-compression when controls change
  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (itemsRef.current.length === 0) return;
    const timer = setTimeout(() => {
      runBatchCompression(
        itemsRef.current.map((i) => i.id),
        quality,
        maxWidth,
        format,
        false
      );
    }, 260);
    return () => clearTimeout(timer);
  }, [quality, maxWidth, format, runBatchCompression]);

  useEffect(() => {
    return () => {
      itemsRef.current.forEach((it) => {
        URL.revokeObjectURL(it.originalUrl);
        if (it.rotatedOriginalUrl !== it.originalUrl) {
          URL.revokeObjectURL(it.rotatedOriginalUrl);
        }
        if (it.compressedUrl) URL.revokeObjectURL(it.compressedUrl);
      });
    };
  }, []);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) ?? items[0] ?? null,
    [items, selectedId]
  );

  const totals = useMemo(() => {
    const done = items.filter((i) => i.compressedFile);
    const origBytes = done.reduce((sum, i) => sum + i.originalFile.size, 0);
    const compBytes = done.reduce(
      (sum, i) => sum + (i.compressedFile?.size ?? 0),
      0
    );
    const savedPct =
      origBytes > 0 ? Math.round(((origBytes - compBytes) / origBytes) * 100) : 0;
    return {count: done.length, origBytes, compBytes, savedPct};
  }, [items]);

  const rotateItem = async (id: string, delta: number) => {
    const target = itemsRef.current.find((i) => i.id === id);
    if (!target) return;
    const nextAngle = normalizeRotation(target.rotation + delta);

    setItems((prev) =>
      prev.map((it) => (it.id === id ? {...it, status: 'processing'} : it))
    );

    try {
      const nextRotatedFile = await rotateImageFile(
        target.originalFile,
        nextAngle
      );
      const nextRotatedUrl =
        nextAngle === 0
          ? target.originalUrl
          : URL.createObjectURL(nextRotatedFile);

      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== id) return it;
          if (
            it.rotatedOriginalUrl !== it.originalUrl &&
            it.rotatedOriginalUrl !== nextRotatedUrl
          ) {
            URL.revokeObjectURL(it.rotatedOriginalUrl);
          }
          return {
            ...it,
            rotation: nextAngle,
            rotatedOriginalFile: nextRotatedFile,
            rotatedOriginalUrl: nextRotatedUrl,
          };
        })
      );

      setTimeout(() => {
        runBatchCompression([id], quality, maxWidth, format, false);
      }, 15);
    } catch {
      notify('Não foi possível rotacionar esta imagem.', 'error');
      setItems((prev) =>
        prev.map((it) =>
          it.id === id ? {...it, status: 'error', errorMessage: 'Erro ao rotacionar.'} : it
        )
      );
    }
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        URL.revokeObjectURL(target.originalUrl);
        if (target.rotatedOriginalUrl !== target.originalUrl) {
          URL.revokeObjectURL(target.rotatedOriginalUrl);
        }
        if (target.compressedUrl) URL.revokeObjectURL(target.compressedUrl);
      }
      const next = prev.filter((i) => i.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleClearAll = () => {
    runCounterRef.current++;
    items.forEach((it) => {
      URL.revokeObjectURL(it.originalUrl);
      if (it.rotatedOriginalUrl !== it.originalUrl) {
        URL.revokeObjectURL(it.rotatedOriginalUrl);
      }
      if (it.compressedUrl) URL.revokeObjectURL(it.compressedUrl);
    });
    setItems([]);
    setSelectedId(null);
  };

  const handleDownloadZip = async () => {
    const ready = items.filter((i) => i.compressedFile);
    if (ready.length === 0) return;

    setIsZipping(true);
    try {
      const zip = new JSZip();
      const usedNames = new Map<string, number>();

      for (const item of ready) {
        if (!item.compressedFile) continue;
        let name = item.compressedFile.name;
        const count = usedNames.get(name) ?? 0;
        if (count > 0) {
          const ext = mimeToExtension(item.compressedFile.type);
          name = replaceExtension(`${name.replace(/\.[^.]+$/, '')}-${count + 1}`, ext);
        }
        usedNames.set(item.compressedFile.name, count + 1);
        zip.file(name, item.compressedFile);
      }

      const blob = await zip.generateAsync({type: 'blob'});
      downloadBlob(blob, `legendary-size-${ready.length}-imagens.zip`);
      notify(
        `ZIP baixado com ${ready.length} ${ready.length === 1 ? 'imagem' : 'imagens'}.`,
        'success'
      );
    } catch {
      notify('Não foi possível criar o arquivo ZIP.', 'error');
    } finally {
      setIsZipping(false);
    }
  };

  const updateSplitFromClientX = (clientX: number) => {
    const rect = compareRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPos(Math.max(0, Math.min(100, pct)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    isDraggingSplit.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingSplit.current) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = () => {
    isDraggingSplit.current = false;
  };

  const isAnyProcessing = items.some(
    (i) => i.status === 'processing' || i.status === 'pending'
  );

  return (
    <section aria-labelledby="size-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="size-heading"
            className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white sm:text-3xl"
          >
            Size
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Comprima várias imagens de uma vez, compare antes e depois e baixe tudo em ZIP.
          </p>
        </div>

        {items.length > 0 && (
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)] dark:hover:bg-zinc-900">
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Adicionar mais</span>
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

      {items.length === 0 ? (
        <DropZone
          id="size-file-input"
          accept="image/png,image/jpeg,image/webp"
          multiple
          onFiles={(files) => addFiles(files)}
          title="Envie uma ou várias imagens para comprimir"
          subtitle="PNG, JPG ou WebP — processamento em lote direto no navegador"
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <div className="space-y-5">
            {/* Before / After Slider Comparator */}
            {selectedItem && (
              <div className="space-y-3">
                <div
                  ref={compareRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="checkerboard-bg relative flex h-[320px] cursor-ew-resize select-none items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 touch-none dark:border-zinc-800 sm:h-[400px]"
                >
                  {/* Compressed (After - full background) */}
                  <img
                    src={
                      selectedItem.compressedUrl ??
                      selectedItem.rotatedOriginalUrl
                    }
                    alt={`Depois: ${selectedItem.originalFile.name}`}
                    draggable={false}
                    className="pointer-events-none h-full w-full object-contain"
                  />

                  {/* Original (Before - clipped) */}
                  <div
                    className="pointer-events-none absolute inset-0 overflow-hidden"
                    style={{clipPath: `inset(0 ${100 - splitPos}% 0 0)`}}
                  >
                    <img
                      src={selectedItem.rotatedOriginalUrl}
                      alt={`Antes: ${selectedItem.originalFile.name}`}
                      draggable={false}
                      className="h-full w-full object-contain"
                    />
                  </div>

                  {/* Labels */}
                  <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-black/75 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                    Antes · <span className="font-mono tabular-nums">{formatKB(selectedItem.originalFile.size)}</span>
                  </span>
                  <span className="pointer-events-none absolute right-3 top-3 rounded-md bg-black/75 px-2 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                    Depois ·{' '}
                    <span className="font-mono tabular-nums">
                      {selectedItem.compressedFile
                        ? formatKB(selectedItem.compressedFile.size)
                        : '...'}
                    </span>
                  </span>

                  {/* Divider Line + Handle */}
                  <div
                    className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#0051FF] dark:bg-[var(--legendary-yellow)]"
                    style={{left: `${splitPos}%`}}
                  >
                    <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#0051FF] text-white shadow-md dark:bg-[var(--legendary-yellow)] dark:text-black">
                      <MoveHorizontal className="h-4 w-4" aria-hidden="true" />
                    </div>
                  </div>
                </div>

                {/* Accessible keyboard control for split */}
                <div className="flex items-center justify-between gap-4 text-xs text-zinc-600 dark:text-zinc-400">
                  <label className="flex flex-1 items-center gap-3">
                    <span className="whitespace-nowrap">Comparador</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(splitPos)}
                      onChange={(e) => setSplitPos(Number(e.target.value))}
                      aria-label="Posição do comparador antes e depois"
                      className="lgd-range w-full max-w-xs"
                    />
                  </label>
                  {selectedItem.compressedFile && (
                    <span className="font-mono tabular-nums">
                      {selectedItem.width}×{selectedItem.height} px
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Queue list */}
            <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#0c0c0c]">
              <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 text-xs dark:border-zinc-800">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  Fila ({items.length})
                </span>
                {totals.count > 0 && (
                  <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                    {formatKB(totals.origBytes)} → {formatKB(totals.compBytes)}{' '}
                    <strong
                      className={
                        totals.savedPct >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }
                    >
                      ({totals.savedPct >= 0 ? `-${totals.savedPct}%` : `+${Math.abs(totals.savedPct)}%`})
                    </strong>
                  </span>
                )}
              </div>

              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {items.map((item) => {
                  const isSelected = selectedItem?.id === item.id;
                  const saved =
                    item.compressedFile && item.originalFile.size > 0
                      ? Math.round(
                          ((item.originalFile.size - item.compressedFile.size) /
                            item.originalFile.size) *
                            100
                        )
                      : null;

                  return (
                    <li
                      key={item.id}
                      className={`flex items-center gap-3 px-4 py-2.5 transition-colors ${
                        isSelected
                          ? 'bg-zinc-100/90 dark:bg-zinc-900/80'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <img
                          src={item.compressedUrl ?? item.originalUrl}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded-lg border border-zinc-200 object-cover dark:border-zinc-700"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-zinc-950 dark:text-zinc-100">
                            {item.originalFile.name}
                          </p>
                          <p className="font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                            {item.status === 'processing' && 'Comprimindo...'}
                            {item.status === 'pending' && 'Aguardando...'}
                            {item.status === 'error' &&
                              (item.errorMessage ?? 'Erro')}
                            {item.status === 'done' && item.compressedFile && (
                              <>
                                {formatKB(item.originalFile.size)} →{' '}
                                {formatKB(item.compressedFile.size)}
                                {saved !== null && (
                                  <span
                                    className={`ml-1.5 font-semibold ${
                                      saved >= 0
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                    }`}
                                  >
                                    {saved >= 0 ? `-${saved}%` : `+${Math.abs(saved)}%`}
                                  </span>
                                )}
                              </>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => rotateItem(item.id, 90)}
                          aria-label={`Girar ${item.originalFile.name} 90 graus para a direita`}
                          title="Girar +90°"
                          className="rounded-lg p-2 text-zinc-600 transition-colors hover:bg-zinc-200 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                        >
                          <RotateCw className="h-4 w-4" aria-hidden="true" />
                        </button>
                        {item.compressedFile && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadBlob(
                                item.compressedFile!,
                                item.compressedFile!.name
                              )
                            }
                            aria-label={`Baixar ${item.compressedFile.name}`}
                            className="rounded-lg p-2 text-zinc-600 transition-colors hover:bg-zinc-200 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          aria-label={`Remover ${item.originalFile.name}`}
                          className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {/* Control Panel */}
          <div className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#0c0c0c]">
            {/* Rotation for selected image */}
            {selectedItem && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Rotacionar selecionada
                  </span>
                  <span className="font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                    {selectedItem.rotation}°
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={isAnyProcessing}
                    onClick={() => rotateItem(selectedItem.id, -90)}
                    aria-label="Girar imagem selecionada 90 graus para a esquerda"
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>-90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isAnyProcessing}
                    onClick={() => rotateItem(selectedItem.id, 90)}
                    aria-label="Girar imagem selecionada 90 graus para a direita"
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
                  >
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>+90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={isAnyProcessing}
                    onClick={() => rotateItem(selectedItem.id, 180)}
                    aria-label="Girar imagem selecionada 180 graus"
                    className="inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-400 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-[var(--legendary-yellow)]"
                  >
                    180°
                  </button>
                </div>
              </div>
            )}

            {/* Format */}
            <div className="space-y-2.5">
              <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Formato de saída
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {FORMAT_OPTIONS.map((opt) => {
                  const active = format === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFormat(opt.value)}
                      aria-pressed={active}
                      className={`rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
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
              {format === 'image/png' && (
                <p className="text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                  PNG é sem perda. Para reduzir ainda mais o tamanho, prefira WebP ou JPG.
                </p>
              )}
            </div>

            {/* Quality */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="size-quality"
                  className="font-semibold text-zinc-900 dark:text-zinc-100"
                >
                  Qualidade
                </label>
                <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-[var(--legendary-yellow)]">
                  {quality}%
                </span>
              </div>
              <input
                id="size-quality"
                type="range"
                min={10}
                max={100}
                step={2}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="lgd-range w-full"
              />
            </div>

            {/* Max Width */}
            <div className="space-y-2">
              <label
                htmlFor="size-maxwidth"
                className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100"
              >
                Largura máxima
              </label>
              <select
                id="size-maxwidth"
                value={maxWidth}
                onChange={(e) => setMaxWidth(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
              >
                {WIDTH_PRESETS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Download CTAs */}
            <div className="space-y-2 pt-1">
              {selectedItem?.compressedFile && (
                <button
                  type="button"
                  onClick={() =>
                    downloadBlob(
                      selectedItem.compressedFile!,
                      selectedItem.compressedFile!.name
                    )
                  }
                  disabled={isAnyProcessing}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Baixar selecionada</span>
                </button>
              )}

              {items.length > 1 && (
                <button
                  type="button"
                  onClick={handleDownloadZip}
                  disabled={isZipping || isAnyProcessing || totals.count === 0}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-transparent px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:border-[#0051FF] hover:text-[#0051FF] disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-700 dark:text-white dark:hover:border-[var(--legendary-yellow)] dark:hover:text-[var(--legendary-yellow)]"
                >
                  <FolderArchive className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isZipping
                      ? 'Gerando ZIP...'
                      : `Baixar tudo em ZIP (${totals.count})`}
                  </span>
                </button>
              )}
            </div>

            <SendToMenu
              currentTool="size"
              onSend={(target) => {
                if (selectedItem?.compressedFile) {
                  onSendToTool(target, selectedItem.compressedFile, 'Size');
                }
              }}
              disabled={!selectedItem?.compressedFile || isAnyProcessing}
              label="Enviar selecionada para"
            />
          </div>
        </div>
      )}
    </section>
  );
}
