import {useCallback, useEffect, useRef, useState} from 'react';
import {GIFEncoder, applyPalette, quantize} from 'gifenc';
import {decompressFrames, parseGIF} from 'gifuct-js';
import {ArrayBufferTarget, Muxer} from 'mp4-muxer';
import {Clapperboard, Download, Film, RotateCcw} from 'lucide-react';
import {DropZone} from './DropZone';
import type {ToastTone, TransferredAsset} from '../types/app';
import {downloadBlob, formatKB, stripExtension} from '../utils/fileHelpers';

type ConvertMode = 'video-to-gif' | 'gif-to-mp4';

interface VideoGifToolProps {
  incomingAsset: TransferredAsset | null;
  onAssetConsumed: (id: string) => void;
  notify: (text: string, tone?: ToastTone) => void;
}

const MAX_VIDEO_BYTES = 150 * 1024 * 1024;
const FPS_OPTIONS = [5, 8, 10, 12, 15, 20, 24];
const WIDTH_OPTIONS = [240, 320, 480, 640, 720];

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec)) return '0,0s';
  return `${sec.toFixed(1).replace('.', ',')}s`;
}

function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error('Falha ao posicionar vídeo.'));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('seeked', onSeeked);
    video.addEventListener('error', onError);
    video.currentTime = time;
  });
}

async function selectSupportedH264Codec(
  width: number,
  height: number,
  bitrate: number,
  fps: number
): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined') return null;

  const candidates = [
    'avc1.42001f',
    'avc1.4d002a',
    'avc1.640028',
    'avc1.42E01E',
  ];

  for (const codec of candidates) {
    try {
      const result = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (result.supported) return codec;
    } catch {
      // continue trying next profile
    }
  }
  return null;
}

export function VideoGifTool({
  incomingAsset,
  onAssetConsumed,
  notify,
}: VideoGifToolProps) {
  const [mode, setMode] = useState<ConvertMode>('video-to-gif');

  // Shared conversion status
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');

  // Video -> GIF state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoSize, setVideoSize] = useState<{w: number; h: number} | null>(null);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(5);
  const [fps, setFps] = useState(10);
  const [gifWidth, setGifWidth] = useState(480);
  const [gifLoop, setGifLoop] = useState(true);
  const [outGifUrl, setOutGifUrl] = useState('');
  const [outGifBlob, setOutGifBlob] = useState<Blob | null>(null);

  // GIF -> MP4 state
  const [gifFile, setGifFile] = useState<File | null>(null);
  const [gifUrl, setGifUrl] = useState('');
  const [gifLoops, setGifLoops] = useState(2);
  const [mp4Bitrate, setMp4Bitrate] = useState(2_500_000);
  const [mp4Bg, setMp4Bg] = useState<'#000000' | '#FFFFFF'>('#000000');
  const [outMp4Url, setOutMp4Url] = useState('');
  const [outMp4Blob, setOutMp4Blob] = useState<Blob | null>(null);
  const [outMp4Info, setOutMp4Info] = useState<{
    w: number;
    h: number;
    frames: number;
    durationSec: number;
  } | null>(null);

  const previewVideoRef = useRef<HTMLVideoElement>(null);

  const clearOutGif = useCallback(() => {
    setOutGifUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setOutGifBlob(null);
  }, []);

  const clearOutMp4 = useCallback(() => {
    setOutMp4Url((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
    setOutMp4Blob(null);
    setOutMp4Info(null);
  }, []);

  const loadVideoFile = useCallback(
    (file: File) => {
      const lower = file.name.toLowerCase();
      const valid =
        file.type.startsWith('video/') ||
        lower.endsWith('.mp4') ||
        lower.endsWith('.webm') ||
        lower.endsWith('.mov');
      if (!valid) {
        notify('Envie um vídeo válido (MP4, WebM ou MOV).', 'error');
        return;
      }
      if (file.size > MAX_VIDEO_BYTES) {
        notify(
          `Vídeo muito grande (${formatKB(file.size)}). Limite de 150 MB no navegador.`,
          'error'
        );
        return;
      }

      clearOutGif();
      setVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setVideoFile(file);
      setVideoDuration(0);
      setVideoSize(null);
      setStartSec(0);
      setEndSec(5);
    },
    [clearOutGif, notify]
  );

  const loadGifFile = useCallback(
    (file: File) => {
      const lower = file.name.toLowerCase();
      if (file.type !== 'image/gif' && !lower.endsWith('.gif')) {
        notify('Envie um arquivo GIF animado válido (.gif).', 'error');
        return;
      }
      if (file.size > 60 * 1024 * 1024) {
        notify('O arquivo GIF excede 60 MB.', 'error');
        return;
      }

      clearOutMp4();
      setGifUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
      setGifFile(file);
    },
    [clearOutMp4, notify]
  );

  useEffect(() => {
    if (incomingAsset && incomingAsset.target === 'video-gif') {
      if (incomingAsset.file.type === 'image/gif') {
        setMode('gif-to-mp4');
        loadGifFile(incomingAsset.file);
      } else if (incomingAsset.file.type.startsWith('video/')) {
        setMode('video-to-gif');
        loadVideoFile(incomingAsset.file);
      } else {
        notify('Envie um vídeo (MP4/WebM/MOV) ou um arquivo GIF.', 'warning');
      }
      onAssetConsumed(incomingAsset.id);
    }
  }, [incomingAsset, loadGifFile, loadVideoFile, notify, onAssetConsumed]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (gifUrl) URL.revokeObjectURL(gifUrl);
      if (outGifUrl) URL.revokeObjectURL(outGifUrl);
      if (outMp4Url) URL.revokeObjectURL(outMp4Url);
    };
  }, [gifUrl, outGifUrl, outMp4Url, videoUrl]);

  const handleVideoMetadata = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const v = e.currentTarget;
    const dur = Number.isFinite(v.duration) ? v.duration : 0;
    setVideoDuration(dur);
    setVideoSize({w: v.videoWidth, h: v.videoHeight});
    setStartSec(0);
    setEndSec(Math.min(dur, 10));
  };

  const handleConvertVideoToGif = async () => {
    if (!videoUrl || !videoFile || !videoSize) return;
    const clipStart = Math.max(0, startSec);
    const clipEnd = Math.min(videoDuration, Math.max(clipStart + 0.2, endSec));
    const duration = clipEnd - clipStart;

    if (duration <= 0) {
      notify('Defina um trecho de vídeo válido.', 'warning');
      return;
    }

    const totalFrames = Math.max(2, Math.min(360, Math.floor(duration * fps)));
    const delayMs = Math.max(20, Math.round(1000 / fps));
    const aspect = videoSize.h / videoSize.w;
    const targetW = Math.max(64, Math.min(gifWidth, videoSize.w));
    const targetH = Math.max(64, Math.round(targetW * aspect));

    setIsProcessing(true);
    setProgress(4);
    setStatusText('Preparando vídeo localmente...');
    clearOutGif();

    const tempVideo = document.createElement('video');
    tempVideo.muted = true;
    tempVideo.playsInline = true;
    tempVideo.preload = 'auto';
    tempVideo.src = videoUrl;

    try {
      await new Promise<void>((resolve, reject) => {
        tempVideo.onloadeddata = () => resolve();
        tempVideo.onerror = () => reject(new Error('Erro ao abrir vídeo.'));
      });

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d', {willReadFrequently: true});
      if (!ctx) throw new Error('Canvas indisponível.');

      const gif = GIFEncoder();

      for (let i = 0; i < totalFrames; i++) {
        const t = clipStart + (i / totalFrames) * duration;
        await seekVideo(tempVideo, Math.min(videoDuration - 0.01, t));

        ctx.drawImage(tempVideo, 0, 0, targetW, targetH);
        const imageData = ctx.getImageData(0, 0, targetW, targetH);
        const palette = quantize(imageData.data, 256);
        const indexed = applyPalette(imageData.data, palette);

        gif.writeFrame(indexed, targetW, targetH, {
          palette,
          delay: delayMs,
          repeat: gifLoop ? 0 : -1,
        });

        setProgress(Math.round(((i + 1) / totalFrames) * 96));
        setStatusText(`Codificando quadro ${i + 1} de ${totalFrames}...`);
        await new Promise((r) => setTimeout(r, 0));
      }

      gif.finish();
      const bytes = gif.bytes();
      const blob = new Blob(
        [
          bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
          ) as ArrayBuffer,
        ],
        {type: 'image/gif'}
      );
      setOutGifBlob(blob);
      setOutGifUrl(URL.createObjectURL(blob));
      setProgress(100);
      setStatusText('Concluído.');
      notify(
        `GIF criado com sucesso (${totalFrames} quadros · ${formatKB(blob.size)}).`,
        'success'
      );
    } catch (err) {
      console.error(err);
      notify(
        'Não foi possível converter este vídeo em GIF. Tente outro formato ou trecho mais curto.',
        'error'
      );
    } finally {
      tempVideo.src = '';
      setIsProcessing(false);
    }
  };

  const handleConvertGifToMp4 = async () => {
    if (!gifFile) return;

    setIsProcessing(true);
    setProgress(4);
    setStatusText('Decodificando quadros do GIF...');
    clearOutMp4();

    try {
      const arrayBuffer = await gifFile.arrayBuffer();
      const parsed = parseGIF(arrayBuffer);
      const rawFrames = decompressFrames(parsed, true);

      if (!rawFrames || rawFrames.length === 0) {
        throw new Error('GIF sem quadros decodificáveis.');
      }

      // H.264 requires even width and height
      const logicalW = parsed.lsd.width || rawFrames[0].dims.width;
      const logicalH = parsed.lsd.height || rawFrames[0].dims.height;
      const encW = Math.max(2, logicalW % 2 === 0 ? logicalW : logicalW + 1);
      const encH = Math.max(2, logicalH % 2 === 0 ? logicalH : logicalH + 1);

      // Composite all frames cleanly respecting GIF disposal rules
      const compCanvas = document.createElement('canvas');
      compCanvas.width = encW;
      compCanvas.height = encH;
      const compCtx = compCanvas.getContext('2d', {willReadFrequently: true});
      if (!compCtx) throw new Error('Canvas indisponível.');

      const patchCanvas = document.createElement('canvas');
      const patchCtx = patchCanvas.getContext('2d');
      if (!patchCtx) throw new Error('Canvas auxiliar indisponível.');

      compCtx.fillStyle = mp4Bg;
      compCtx.fillRect(0, 0, encW, encH);

      interface CompositedFrame {
        bitmap: ImageBitmap;
        delayMs: number;
      }

      const composited: CompositedFrame[] = [];
      let prevImageData: ImageData | null = null;

      for (let i = 0; i < rawFrames.length; i++) {
        const frame = rawFrames[i];
        const dims = frame.dims;

        if (frame.disposalType === 3) {
          prevImageData = compCtx.getImageData(0, 0, encW, encH);
        }

        patchCanvas.width = dims.width;
        patchCanvas.height = dims.height;
        const patchData = patchCtx.createImageData(dims.width, dims.height);
        patchData.data.set(frame.patch);
        patchCtx.putImageData(patchData, 0, 0);

        compCtx.drawImage(patchCanvas, dims.left, dims.top);

        // Copy onto a clean background-filled frame for H.264
        const frameCanvas = document.createElement('canvas');
        frameCanvas.width = encW;
        frameCanvas.height = encH;
        const fCtx = frameCanvas.getContext('2d')!;
        fCtx.fillStyle = mp4Bg;
        fCtx.fillRect(0, 0, encW, encH);
        fCtx.drawImage(compCanvas, 0, 0);

        const bitmap = await createImageBitmap(frameCanvas);
        const rawDelay = Number(frame.delay) || 100;
        const delayMs = rawDelay < 20 ? 100 : rawDelay;
        composited.push({bitmap, delayMs});

        if (frame.disposalType === 2) {
          compCtx.clearRect(dims.left, dims.top, dims.width, dims.height);
        } else if (frame.disposalType === 3 && prevImageData) {
          compCtx.putImageData(prevImageData, 0, 0);
        }

        if (i % 6 === 0) {
          setProgress(Math.round(5 + ((i + 1) / rawFrames.length) * 35));
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      const avgDelayMs =
        composited.reduce((s, f) => s + f.delayMs, 0) / composited.length;
      const approxFps = Math.max(1, Math.min(60, Math.round(1000 / avgDelayMs)));
      const totalEncodedFrames = composited.length * gifLoops;
      const totalDurationMs =
        composited.reduce((s, f) => s + f.delayMs, 0) * gifLoops;

      // 1st choice: WebCodecs VideoEncoder + mp4-muxer (produces real H.264 MP4)
      const h264Codec = await selectSupportedH264Codec(
        encW,
        encH,
        mp4Bitrate,
        approxFps
      );

      if (h264Codec && typeof VideoFrame !== 'undefined') {
        setStatusText('Codificando vídeo MP4 (H.264)...');
        const target = new ArrayBufferTarget();
        const muxer = new Muxer({
          target,
          video: {
            codec: 'avc',
            width: encW,
            height: encH,
          },
          fastStart: 'in-memory',
        });

        let encodeError: Error | null = null;
        const encoder = new VideoEncoder({
          output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
          error: (e) => {
            encodeError = e;
          },
        });

        encoder.configure({
          codec: h264Codec,
          width: encW,
          height: encH,
          bitrate: mp4Bitrate,
          framerate: approxFps,
        });

        let timestampUs = 0;
        let frameIndex = 0;

        for (let loopIdx = 0; loopIdx < gifLoops; loopIdx++) {
          for (let i = 0; i < composited.length; i++) {
            if (encodeError) throw encodeError;
            const {bitmap, delayMs} = composited[i];
            const durationUs = Math.max(1000, Math.round(delayMs * 1000));

            const vf = new VideoFrame(bitmap, {
              timestamp: timestampUs,
              duration: durationUs,
            });
            const isKeyFrame = frameIndex === 0 || frameIndex % (approxFps * 2) === 0;
            encoder.encode(vf, {keyFrame: isKeyFrame});
            vf.close();

            timestampUs += durationUs;
            frameIndex++;

            setProgress(
              Math.min(96, Math.round(42 + (frameIndex / totalEncodedFrames) * 54))
            );
            setStatusText(
              `Gerando MP4: quadro ${frameIndex} de ${totalEncodedFrames}...`
            );

            if (encoder.encodeQueueSize > 8) {
              await new Promise((r) => setTimeout(r, 8));
            }
          }
        }

        await encoder.flush();
        encoder.close();
        muxer.finalize();

        composited.forEach((f) => f.bitmap.close());

        const mp4Blob = new Blob([target.buffer], {type: 'video/mp4'});
        setOutMp4Blob(mp4Blob);
        setOutMp4Url(URL.createObjectURL(mp4Blob));
        setOutMp4Info({
          w: encW,
          h: encH,
          frames: totalEncodedFrames,
          durationSec: totalDurationMs / 1000,
        });
        setProgress(100);
        setStatusText('Concluído.');
        notify(
          `MP4 criado com sucesso (${encW}×${encH} px · ${formatKB(mp4Blob.size)}).`,
          'success'
        );
        return;
      }

      // 2nd choice: MediaRecorder native video/mp4 (e.g., Safari)
      if (
        typeof MediaRecorder !== 'undefined' &&
        MediaRecorder.isTypeSupported('video/mp4')
      ) {
        setStatusText('Gravando MP4 nativo do navegador...');
        const stream = compCanvas.captureStream(approxFps);
        const recorder = new MediaRecorder(stream, {
          mimeType: 'video/mp4',
          videoBitsPerSecond: mp4Bitrate,
        });
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunks.push(ev.data);
        };

        const stopped = new Promise<void>((resolve) => {
          recorder.onstop = () => resolve();
        });

        recorder.start();
        let frameIndex = 0;
        for (let loopIdx = 0; loopIdx < gifLoops; loopIdx++) {
          for (let i = 0; i < composited.length; i++) {
            const {bitmap, delayMs} = composited[i];
            compCtx.fillStyle = mp4Bg;
            compCtx.fillRect(0, 0, encW, encH);
            compCtx.drawImage(bitmap, 0, 0);
            frameIndex++;
            setProgress(
              Math.min(96, Math.round(42 + (frameIndex / totalEncodedFrames) * 54))
            );
            await new Promise((r) => setTimeout(r, delayMs));
          }
        }
        recorder.stop();
        await stopped;
        composited.forEach((f) => f.bitmap.close());

        const mp4Blob = new Blob(chunks, {type: 'video/mp4'});
        setOutMp4Blob(mp4Blob);
        setOutMp4Url(URL.createObjectURL(mp4Blob));
        setOutMp4Info({
          w: encW,
          h: encH,
          frames: totalEncodedFrames,
          durationSec: totalDurationMs / 1000,
        });
        setProgress(100);
        setStatusText('Concluído.');
        notify(`MP4 criado com sucesso (${formatKB(mp4Blob.size)}).`, 'success');
        return;
      }

      composited.forEach((f) => f.bitmap.close());
      throw new Error(
        'Seu navegador não suporta codificação MP4 (H.264) local. Use Chrome, Edge ou Safari atualizado.'
      );
    } catch (err) {
      console.error(err);
      const message =
        err instanceof Error
          ? err.message
          : 'Não foi possível converter o GIF em MP4.';
      notify(message, 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const resetVideoMode = () => {
    clearOutGif();
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoUrl('');
    setVideoFile(null);
    setVideoDuration(0);
    setVideoSize(null);
    setProgress(0);
    setStatusText('');
  };

  const resetGifMode = () => {
    clearOutMp4();
    if (gifUrl) URL.revokeObjectURL(gifUrl);
    setGifUrl('');
    setGifFile(null);
    setProgress(0);
    setStatusText('');
  };

  return (
    <section aria-labelledby="videogif-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="videogif-heading"
            className="text-2xl font-bold tracking-tight text-zinc-950 dark:text-white sm:text-3xl"
          >
            Vídeo ⇄ GIF
          </h2>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Converta vídeo em GIF animado ou transforme GIF em vídeo MP4 (H.264) direto no navegador.
          </p>
        </div>

        {(mode === 'video-to-gif' ? videoFile : gifFile) && (
          <button
            type="button"
            disabled={isProcessing}
            onClick={mode === 'video-to-gif' ? resetVideoMode : resetGifMode}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-950 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-zinc-400 dark:hover:bg-zinc-900"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Limpar</span>
          </button>
        )}
      </div>

      {/* Mode Switch */}
      <div className="inline-flex rounded-xl border border-zinc-200 bg-zinc-100 p-1 dark:border-zinc-800 dark:bg-zinc-900">
        <button
          type="button"
          onClick={() => setMode('video-to-gif')}
          aria-pressed={mode === 'video-to-gif'}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            mode === 'video-to-gif'
              ? 'bg-white text-zinc-950 shadow-xs dark:bg-[var(--legendary-yellow)] dark:text-black'
              : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'
          }`}
        >
          <Film className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Vídeo → GIF</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('gif-to-mp4')}
          aria-pressed={mode === 'gif-to-mp4'}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
            mode === 'gif-to-mp4'
              ? 'bg-white text-zinc-950 shadow-xs dark:bg-[var(--legendary-yellow)] dark:text-black'
              : 'text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'
          }`}
        >
          <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
          <span>GIF → Vídeo (MP4)</span>
        </button>
      </div>

      {/* VIDEO -> GIF */}
      {mode === 'video-to-gif' && (
        <>
          {!videoUrl ? (
            <DropZone
              id="videogif-video-input"
              accept="video/mp4,video/webm,video/quicktime"
              onFiles={(files) => files[0] && loadVideoFile(files[0])}
              title="Envie um vídeo para transformar em GIF"
              subtitle="MP4, WebM ou MOV (até 150 MB — processamento 100% local)"
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
              <div className="space-y-4">
                <div className="checkerboard-bg flex min-h-[280px] items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
                  {outGifUrl ? (
                    <img
                      src={outGifUrl}
                      alt="GIF gerado a partir do vídeo"
                      className="max-h-[55vh] w-auto max-w-full rounded object-contain"
                    />
                  ) : (
                    <video
                      ref={previewVideoRef}
                      src={videoUrl}
                      controls
                      muted
                      playsInline
                      onLoadedMetadata={handleVideoMetadata}
                      className="max-h-[55vh] w-full rounded bg-black object-contain"
                    />
                  )}
                </div>

                {videoFile && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                    <span className="truncate font-medium text-zinc-900 dark:text-zinc-200">
                      {videoFile.name}
                    </span>
                    <span className="font-mono tabular-nums">
                      {videoSize ? `${videoSize.w}×${videoSize.h} px · ` : ''}
                      {formatSeconds(videoDuration)} · {formatKB(videoFile.size)}
                    </span>
                  </div>
                )}

                {outGifUrl && (
                  <button
                    type="button"
                    onClick={clearOutGif}
                    className="text-xs font-medium text-[#0051FF] hover:underline dark:text-[var(--legendary-yellow)]"
                  >
                    Voltar para prévia do vídeo
                  </button>
                )}
              </div>

              <div className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#0c0c0c]">
                {/* Trim */}
                <div className="space-y-2.5">
                  <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Trecho do vídeo ({formatSeconds(Math.max(0, endSec - startSec))})
                  </span>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        Início (s)
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, videoDuration - 0.2)}
                        step={0.1}
                        value={Number(startSec.toFixed(1))}
                        onChange={(e) => {
                          const v = Math.max(
                            0,
                            Math.min(videoDuration - 0.2, Number(e.target.value) || 0)
                          );
                          setStartSec(v);
                          if (endSec <= v + 0.2) {
                            setEndSec(Math.min(videoDuration, v + 0.5));
                          }
                          clearOutGif();
                        }}
                        className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 py-2 font-mono text-xs tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        Fim (s)
                      </span>
                      <input
                        type="number"
                        min={Math.min(videoDuration, startSec + 0.2)}
                        max={videoDuration}
                        step={0.1}
                        value={Number(endSec.toFixed(1))}
                        onChange={(e) => {
                          const v = Math.max(
                            startSec + 0.2,
                            Math.min(videoDuration, Number(e.target.value) || videoDuration)
                          );
                          setEndSec(v);
                          clearOutGif();
                        }}
                        className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-2.5 py-2 font-mono text-xs tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                      />
                    </label>
                  </div>
                </div>

                {/* FPS */}
                <label className="block space-y-2">
                  <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Quadros por segundo (FPS)
                  </span>
                  <select
                    value={fps}
                    onChange={(e) => {
                      setFps(Number(e.target.value));
                      clearOutGif();
                    }}
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-sm tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  >
                    {FPS_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f} FPS
                      </option>
                    ))}
                  </select>
                </label>

                {/* Width */}
                <label className="block space-y-2">
                  <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Largura do GIF
                  </span>
                  <select
                    value={gifWidth}
                    onChange={(e) => {
                      setGifWidth(Number(e.target.value));
                      clearOutGif();
                    }}
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 font-mono text-sm tabular-nums text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  >
                    {WIDTH_OPTIONS.map((w) => (
                      <option key={w} value={w}>
                        {w} px
                      </option>
                    ))}
                  </select>
                </label>

                {/* Loop */}
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-zinc-200 px-3.5 py-2.5 text-xs dark:border-zinc-800">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Loop infinito
                  </span>
                  <input
                    type="checkbox"
                    checked={gifLoop}
                    onChange={(e) => {
                      setGifLoop(e.target.checked);
                      clearOutGif();
                    }}
                    className="h-4 w-4 accent-[#0051FF] dark:accent-[var(--legendary-yellow)]"
                  />
                </label>

                {isProcessing && (
                  <div className="space-y-2" role="status" aria-live="polite">
                    <div className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300">
                      <span>{statusText}</span>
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

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={isProcessing || !videoSize}
                    onClick={handleConvertVideoToGif}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
                  >
                    <Film className="h-4 w-4" aria-hidden="true" />
                    <span>{isProcessing ? 'Convertendo...' : 'Converter em GIF'}</span>
                  </button>

                  {outGifBlob && videoFile && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadBlob(
                          outGifBlob,
                          `${stripExtension(videoFile.name)}.gif`
                        )
                      }
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-transparent px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:border-[#0051FF] hover:text-[#0051FF] dark:border-zinc-700 dark:text-white dark:hover:border-[var(--legendary-yellow)] dark:hover:text-[var(--legendary-yellow)]"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>Baixar GIF ({formatKB(outGifBlob.size)})</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* GIF -> MP4 */}
      {mode === 'gif-to-mp4' && (
        <>
          {!gifUrl ? (
            <DropZone
              id="videogif-gif-input"
              accept="image/gif"
              onFiles={(files) => files[0] && loadGifFile(files[0])}
              title="Envie um GIF animado para converter em MP4"
              subtitle="Gera vídeo MP4 (H.264) compatível com WhatsApp, Instagram e celular"
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
              <div className="space-y-4">
                <div className="checkerboard-bg flex min-h-[280px] items-center justify-center overflow-hidden rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
                  {outMp4Url ? (
                    <video
                      src={outMp4Url}
                      controls
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="max-h-[55vh] w-full rounded bg-black object-contain"
                    />
                  ) : (
                    <img
                      src={gifUrl}
                      alt="GIF original para conversão"
                      className="max-h-[55vh] w-auto max-w-full rounded object-contain"
                    />
                  )}
                </div>

                {gifFile && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                    <span className="truncate font-medium text-zinc-900 dark:text-zinc-200">
                      {gifFile.name}
                    </span>
                    <span className="font-mono tabular-nums">
                      {outMp4Info
                        ? `${outMp4Info.w}×${outMp4Info.h} px · ${outMp4Info.frames} quadros · ${formatSeconds(outMp4Info.durationSec)}`
                        : `Original: ${formatKB(gifFile.size)}`}
                    </span>
                  </div>
                )}

                {outMp4Url && (
                  <button
                    type="button"
                    onClick={clearOutMp4}
                    className="text-xs font-medium text-[#0051FF] hover:underline dark:text-[var(--legendary-yellow)]"
                  >
                    Voltar para GIF original
                  </button>
                )}
              </div>

              <div className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-[#0c0c0c]">
                {/* Loops */}
                <div className="space-y-2.5">
                  <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Repetições no vídeo
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((count) => (
                      <button
                        key={count}
                        type="button"
                        onClick={() => {
                          setGifLoops(count);
                          clearOutMp4();
                        }}
                        aria-pressed={gifLoops === count}
                        className={`rounded-lg border px-2 py-2 font-mono text-xs font-semibold tabular-nums transition-colors ${
                          gifLoops === count
                            ? 'border-[#0051FF] bg-[#0051FF] text-white dark:border-[var(--legendary-yellow)] dark:bg-[var(--legendary-yellow)] dark:text-black'
                            : 'border-zinc-200 bg-zinc-50 text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
                        }`}
                      >
                        {count}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* Quality / Bitrate */}
                <label className="block space-y-2">
                  <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Qualidade do MP4
                  </span>
                  <select
                    value={mp4Bitrate}
                    onChange={(e) => {
                      setMp4Bitrate(Number(e.target.value));
                      clearOutMp4();
                    }}
                    className="w-full rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-sm text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                  >
                    <option value={1_000_000}>Leve (1 Mbps)</option>
                    <option value={2_500_000}>Equilibrada (2,5 Mbps)</option>
                    <option value={5_000_000}>Alta (5 Mbps)</option>
                  </select>
                </label>

                {/* Background for transparent GIFs */}
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Fundo (se transparente)
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMp4Bg('#000000');
                        clearOutMp4();
                      }}
                      aria-pressed={mp4Bg === '#000000'}
                      className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                        mp4Bg === '#000000'
                          ? 'border-[#0051FF] bg-zinc-950 text-white dark:border-[var(--legendary-yellow)]'
                          : 'border-zinc-200 bg-transparent text-zinc-700 dark:border-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      Preto
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMp4Bg('#FFFFFF');
                        clearOutMp4();
                      }}
                      aria-pressed={mp4Bg === '#FFFFFF'}
                      className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                        mp4Bg === '#FFFFFF'
                          ? 'border-[#0051FF] bg-white text-black dark:border-[var(--legendary-yellow)]'
                          : 'border-zinc-200 bg-transparent text-zinc-700 dark:border-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      Branco
                    </button>
                  </div>
                </div>

                {isProcessing && (
                  <div className="space-y-2" role="status" aria-live="polite">
                    <div className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300">
                      <span>{statusText}</span>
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

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={handleConvertGifToMp4}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-950 px-4 py-3 text-sm font-semibold text-white transition-all hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-[var(--legendary-yellow)] dark:text-black dark:hover:brightness-95"
                  >
                    <Clapperboard className="h-4 w-4" aria-hidden="true" />
                    <span>{isProcessing ? 'Gerando MP4...' : 'Converter em MP4'}</span>
                  </button>

                  {outMp4Blob && gifFile && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadBlob(
                          outMp4Blob,
                          `${stripExtension(gifFile.name)}.mp4`
                        )
                      }
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-transparent px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:border-[#0051FF] hover:text-[#0051FF] dark:border-zinc-700 dark:text-white dark:hover:border-[var(--legendary-yellow)] dark:hover:text-[var(--legendary-yellow)]"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>Baixar MP4 ({formatKB(outMp4Blob.size)})</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
