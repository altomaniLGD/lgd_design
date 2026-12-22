import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createWorker, type Worker as TesseractWorker} from 'tesseract.js';
import {Check, Copy, Download, RotateCcw, ScanText} from 'lucide-react';
import {DropZone} from './DropZone';
import {SendToMenu} from './SendToMenu';
import type {EditorToolId, ToastTone, TransferredAsset} from '../types/app';
import {
  downloadBlob,
  formatKB,
  replaceExtension,
  validateImageFile,
} from '../utils/fileHelpers';

interface LangOption {
  code: string;
  label: string;
}

const LANG_OPTIONS: LangOption[] = [
  {code: 'por', label: 'Português'},
  {code: 'eng', label: 'Inglês'},
  {code: 'spa', label: 'Espanhol'},
  {code: 'por+eng', label: 'PT + EN'},
];

function translateStatus(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('loading tesseract core')) return 'Carregando motor OCR local...';
  if (s.includes('initializing tesseract')) return 'Inicializando motor offline...';
  if (s.includes('loading language')) return 'Carregando dicionário local...';
  if (s.includes('initializing api')) return 'Preparando leitura de texto...';
  if (s.includes('recognizing text')) return 'Reconhecendo texto na imagem...';
  if (s.includes('loaded')) return 'Arquivos carregados.';
  return 'Processando localmente...';
}

interface MagicTextToolProps {
  incomingAsset: TransferredAsset | null;
  onAssetConsumed: (id: string) => void;
  onSendToTool: (target: EditorToolId, file: File, sourceLabel: string) => void;
  notify: (text: string, tone?: ToastTone) => void;
}

export function MagicTextTool({
  incomingAsset,
  onAssetConsumed,
  onSendToTool,
  notify,
}: MagicTextToolProps) {
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [imgSrc, setImgSrc] = useState<string>('');
  const [lang, setLang] = useState<string>('por');
  const [text, setText] = useState<string>('');
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusLabel, setStatusLabel] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [hasExtracted, setHasExtracted] = useState(false);
  const workerRef = useRef<TesseractWorker | null>(null);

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
      if (check.warning) notify(check.warning, 'warning');

      setImgSrc((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setSourceFile(file);
      setHasExtracted(false);
      setProgress(0);
      setStatusLabel('');
      if (fromLabel) {
        notify(`Imagem recebida de ${fromLabel}.`, 'success');
      }
    },
    [notify]
  );

  useEffect(() => {
    if (incomingAsset && incomingAsset.target === 'magic-text') {
      loadFile(incomingAsset.file, incomingAsset.sourceLabel);
      onAssetConsumed(incomingAsset.id);
    }
  }, [incomingAsset, loadFile, onAssetConsumed]);

  useEffect(() => {
    return () => {
      if (imgSrc) URL.revokeObjectURL(imgSrc);
    };
  }, [imgSrc]);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate().catch(() => {});
        workerRef.current = null;
      }
    };
  }, []);

  const handleExtract = async () => {
    if (!sourceFile || !imgSrc) return;

    setIsRunning(true);
    setProgress(4);
    setStatusLabel('Preparando motor OCR local...');

    try {
      const origin = window.location.origin;
      const worker = await createWorker(lang, 1, {
        workerPath: `${origin}/tesseract/worker.min.js`,
        corePath: `${origin}/tesseract/core`,
        langPath: `${origin}/tesseract/lang`,
        workerBlobURL: false,
        gzip: true,
        logger: (m) => {
          if (m.status) {
            setStatusLabel(translateStatus(m.status));
          }
          if (typeof m.progress === 'number') {
            setProgress(Math.max(4, Math.min(99, Math.round(m.progress * 100))));
          }
        },
      });
      workerRef.current = worker;

      const {data} = await worker.recognize(sourceFile);
      const extracted = (data.text ?? '').trim();
      setText(extracted);
      setHasExtracted(true);
      setProgress(100);
      setStatusLabel('Concluído.');

      await worker.terminate();
      workerRef.current = null;

      if (extracted.length > 0) {
        notify('Texto extraído com sucesso.', 'success');
      } else {
        notify(
          'Nenhum texto legível foi encontrado. Tente outra imagem ou idioma.',
          'warning'
        );
      }
    } catch (err) {
      console.error(err);
      if (workerRef.current) {
        workerRef.current.terminate().catch(() => {});
        workerRef.current = null;
      }
      setProgress(0);
      setStatusLabel('');
      notify(
        'Não foi possível executar o OCR local. Verifique a imagem e tente novamente.',
        'error'
      );
    } finally {
      setIsRunning(false);
    }
  };

  const handleCopy = async () => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      notify('Texto copiado para a área de transferência.', 'success');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      notify('Não foi possível copiar automaticamente. Selecione e copie manualmente.', 'warning');
    }
  };

  const handleDownloadTxt = () => {
    if (!text) return;
    const blob = new Blob([text], {type: 'text/plain;charset=utf-8'});
    const filename = sourceFile
      ? replaceExtension(`${sourceFile.name.replace(/\.[^.]+$/, '')}-texto`, 'txt')
      : 'legendary-magic-text.txt';
    downloadBlob(blob, filename);
    notify('Arquivo .txt baixado com sucesso.', 'success');
  };

  const handleReset = () => {
    if (workerRef.current) {
      workerRef.current.terminate().catch(() => {});
      workerRef.current = null;
    }
    if (imgSrc) URL.revokeObjectURL(imgSrc);
    setImgSrc('');
    setSourceFile(null);
    setText('');
    setHasExtracted(false);
    setIsRunning(false);
    setProgress(0);
    setStatusLabel('');
  };

  const stats = useMemo(() => {
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    return {words, chars: text.length};
  }, [text]);

  return (
    <section aria-labelledby="ocr-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="ocr-heading"
            className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white sm:text-3xl"
          >
            Magic Text
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Extraia texto de imagens em português, inglês ou espanhol com OCR 100% offline no navegador.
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
          id="ocr-file-input"
          accept="image/png,image/jpeg,image/webp"
          onFiles={(files) => files[0] && loadFile(files[0])}
          title="Envie uma imagem para extrair o texto"
          subtitle="Arquivos de idioma e motor OCR ficam hospedados localmente — funciona sem internet"
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          {/* Left: Image preview + Controls */}
          <div className="space-y-4">
            <div className="checkerboard-bg flex min-h-[260px] items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800 sm:min-h-[340px]">
              <img
                src={imgSrc}
                alt={sourceFile?.name ?? 'Imagem para leitura OCR'}
                className="max-h-[48vh] w-auto max-w-full rounded object-contain"
              />
            </div>

            {sourceFile && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                <span className="truncate font-medium text-zinc-900 dark:text-zinc-200">
                  {sourceFile.name}
                </span>
                <span className="font-mono tabular-nums">
                  {formatKB(sourceFile.size)}
                </span>
              </div>
            )}

            <div className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#0c0c0c]">
              <div className="space-y-2.5">
                <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Idioma do texto
                </span>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {LANG_OPTIONS.map((opt) => {
                    const active = lang === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        disabled={isRunning}
                        onClick={() => setLang(opt.code)}
                        aria-pressed={active}
                        className={`whitespace-nowrap rounded-lg border px-2 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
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

              <button
                type="button"
                onClick={handleExtract}
                disabled={isRunning}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
              >
                <ScanText className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isRunning ? 'Extraindo texto...' : hasExtracted ? 'Ler novamente' : 'Extrair texto'}
                </span>
              </button>

              {isRunning && (
                <div className="space-y-2" role="status" aria-live="polite">
                  <div className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300">
                    <span>{statusLabel || 'Processando...'}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {progress}%
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-[#0051FF] transition-all duration-150 dark:bg-[var(--legendary-yellow)]"
                      style={{width: `${progress}%`}}
                    />
                  </div>
                </div>
              )}

              <SendToMenu
                currentTool="magic-text"
                onSend={(target) => {
                  if (sourceFile) onSendToTool(target, sourceFile, 'Magic Text');
                }}
                disabled={isRunning || !sourceFile}
                label="Enviar imagem para"
              />
            </div>
          </div>

          {/* Right: Editable OCR Output */}
          <div className="flex h-full flex-col rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#0c0c0c]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="ocr-output"
                className="text-sm font-semibold text-zinc-950 dark:text-white"
              >
                Texto extraído
              </label>
              <span className="font-mono text-xs tabular-nums text-zinc-600 dark:text-zinc-400">
                {stats.words} {stats.words === 1 ? 'palavra' : 'palavras'} ·{' '}
                {stats.chars} caracteres
              </span>
            </div>

            <textarea
              id="ocr-output"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                isRunning
                  ? 'Aguarde enquanto o Tesseract lê a imagem...'
                  : 'Clique em "Extrair texto" para reconhecer o conteúdo da imagem. Depois você pode editar livremente aqui.'
              }
              rows={14}
              className="min-h-[300px] w-full flex-1 resize-y rounded-xl border border-zinc-300 bg-zinc-50 p-4 text-sm leading-relaxed text-zinc-950 placeholder:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500"
            />

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!text}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-transparent px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:border-zinc-950 hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-white dark:hover:border-[var(--legendary-yellow)] dark:hover:text-[var(--legendary-yellow)]"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>Copiar texto</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadTxt}
                disabled={!text}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Baixar .txt</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
