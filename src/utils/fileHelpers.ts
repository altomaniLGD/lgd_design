export const MAX_RECOMMENDED_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_HARD_BYTES = 60 * 1024 * 1024; // 60 MB

export function formatKB(bytes: number): string {
  const kb = bytes / 1024;
  if (kb >= 1024) {
    return `${(kb / 1024).toFixed(2).replace('.', ',')} MB`;
  }
  return `${Math.max(0.1, kb).toFixed(kb < 10 ? 1 : 0).replace('.', ',')} KB`;
}

export function formatKBExact(bytes: number): string {
  const kb = bytes / 1024;
  return `${kb.toFixed(1).replace('.', ',')} KB`;
}

export function stripExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx > 0 ? filename.slice(0, idx) : filename;
}

export function replaceExtension(filename: string, ext: string): string {
  const cleanExt = ext.startsWith('.') ? ext : `.${ext}`;
  return `${stripExtension(filename)}${cleanExt}`;
}

export function mimeToExtension(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/png':
      return 'png';
    case 'image/gif':
      return 'gif';
    default:
      return 'png';
  }
}

export interface ValidationResult {
  valid: boolean;
  warning?: string;
  error?: string;
}

export function validateImageFile(
  file: File,
  allowedTypes: string[] = ['image/png', 'image/jpeg', 'image/webp']
): ValidationResult {
  if (!file || !file.type) {
    const ext = file?.name?.toLowerCase() ?? '';
    const looksValid =
      ext.endsWith('.png') ||
      ext.endsWith('.jpg') ||
      ext.endsWith('.jpeg') ||
      ext.endsWith('.webp') ||
      ext.endsWith('.gif');
    if (!looksValid) {
      return {
        valid: false,
        error: `Arquivo inválido: "${file?.name || 'desconhecido'}". Envie uma imagem suportada.`,
      };
    }
  } else if (!allowedTypes.includes(file.type)) {
    const allowedLabels = allowedTypes
      .map((t) => mimeToExtension(t).toUpperCase())
      .join(', ');
    return {
      valid: false,
      error: `Formato não suportado (${file.type.replace('image/', '').toUpperCase()}). Use ${allowedLabels}.`,
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: `O arquivo "${file.name}" está vazio.`,
    };
  }

  if (file.size > MAX_HARD_BYTES) {
    return {
      valid: false,
      error: `O arquivo "${file.name}" (${formatKB(file.size)}) excede o limite de 60 MB para edição no navegador.`,
    };
  }

  if (file.size > MAX_RECOMMENDED_BYTES) {
    return {
      valid: true,
      warning: `"${file.name}" é grande (${formatKB(file.size)}). O processamento pode levar alguns segundos.`,
    };
  }

  return {valid: true};
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, 200);
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem.'));
    img.src = src;
  });
}

export function createId(prefix = 'id'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export type RotationAngle = 0 | 90 | 180 | 270;

export function normalizeRotation(deg: number): RotationAngle {
  const mod = ((deg % 360) + 360) % 360;
  if (mod === 90) return 90;
  if (mod === 180) return 180;
  if (mod === 270) return 270;
  return 0;
}

export async function rotateImageFile(
  file: File,
  degrees: RotationAngle
): Promise<File> {
  if (degrees === 0) return file;

  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url);
    const swap = degrees === 90 || degrees === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? img.naturalHeight : img.naturalWidth;
    canvas.height = swap ? img.naturalWidth : img.naturalHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((degrees * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

    const outType =
      file.type === 'image/jpeg' || file.type === 'image/webp'
        ? file.type
        : 'image/png';
    const quality = outType === 'image/png' ? undefined : 0.96;

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outType, quality)
    );
    if (!blob) return file;
    return new File([blob], file.name, {
      type: outType,
      lastModified: file.lastModified,
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
