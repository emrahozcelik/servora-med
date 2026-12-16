import { stripAvatarMetadata } from './avatar-metadata';

export const AVATAR_SIZE = 256;
export const AVATAR_MAX_SOURCE_BYTES = 15 * 1024 * 1024;
export const AVATAR_MAX_OUTPUT_BYTES = 204_800;
export const AVATAR_QUALITY_STEPS = [0.9, 0.82, 0.74, 0.65, 0.55, 0.45, 0.35] as const;

export type AvatarBitmapLike = {
  width: number;
  height: number;
  close?: () => void;
};

export type AvatarCanvasContextLike = {
  fillStyle?: string | CanvasGradient | CanvasPattern;
  fillRect?: (x: number, y: number, w: number, h: number) => void;
  drawImage: (
    image: AvatarBitmapLike,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ) => void;
};

export type AvatarCanvasLike = {
  width: number;
  height: number;
  getContext: (contextId: '2d') => AvatarCanvasContextLike | null;
  toBlob: (callback: BlobCallback, type?: string, quality?: number) => void;
};

export type AvatarCrop = { zoom: number; x: number; y: number };
export const centeredCrop: AvatarCrop = { zoom: 100, x: 50, y: 50 };

export function avatarSourceRect(width: number, height: number, crop: AvatarCrop) {
  const zoom = Math.max(100, Math.min(300, crop.zoom));
  const size = Math.max(1, Math.round(Math.min(width, height) * 100 / zoom));
  const start = (length: number, percent: number) =>
    Math.floor((length - size) * Math.max(0, Math.min(100, percent)) / 100);
  return { sx: start(width, crop.x), sy: start(height, crop.y), size };
}

export type AvatarImageDeps = {
  onDimensions?: (width: number, height: number) => void;
  createBitmap?: (file: Blob) => Promise<AvatarBitmapLike>;
  createCanvas?: (width: number, height: number) => AvatarCanvasLike;
  stripMetadata?: (bytes: Uint8Array, type: 'image/webp' | 'image/jpeg') => Uint8Array;
};

function defaultCreateBitmap(file: Blob): Promise<AvatarBitmapLike> {
  if (typeof createImageBitmap !== 'function') {
    return Promise.reject(new Error('Tarayıcı görsel çözümlemeyi desteklemiyor.'));
  }
  return createImageBitmap(file);
}

function defaultCreateCanvas(width: number, height: number): AvatarCanvasLike {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas as unknown as AvatarCanvasLike;
}

function encodeCanvas(
  canvas: AvatarCanvasLike,
  mimeType: 'image/webp' | 'image/jpeg',
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function withoutMetadata(
  blob: Blob,
  type: 'image/webp' | 'image/jpeg',
  strip: NonNullable<AvatarImageDeps['stripMetadata']>,
): Promise<Blob> {
  const bytes = strip(new Uint8Array(await blob.arrayBuffer()), type);
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type });
}

/**
 * Validates, crops to a square, resizes to 256x256, and encodes as
 * WebP (falling back to JPEG when WebP encoding is unavailable) within 200 KB.
 */
export async function prepareAvatarBlob(
  file: File,
  deps: AvatarImageDeps = {},
  crop: AvatarCrop = centeredCrop,
): Promise<Blob> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Lütfen geçerli bir görsel dosyası seçin (JPEG, PNG veya WebP).');
  }
  if (file.size === 0) {
    throw new Error('Seçilen dosya boş. Geçerli bir görsel seçin.');
  }
  if (file.size > AVATAR_MAX_SOURCE_BYTES) {
    throw new Error('Görsel dosyası 15 MB sınırını aşıyor. Daha küçük bir dosya seçin.');
  }

  const createBitmap = deps.createBitmap ?? defaultCreateBitmap;
  const createCanvas = deps.createCanvas ?? defaultCreateCanvas;
  const strip = deps.stripMetadata ?? stripAvatarMetadata;

  let bitmap: AvatarBitmapLike;
  try {
    bitmap = await createBitmap(file);
  } catch {
    throw new Error('Seçilen görsel okunamadı. JPEG, PNG veya WebP formatında geçerli bir dosya seçin.');
  }

  try {
    if (bitmap.width <= 0 || bitmap.height <= 0) {
      throw new Error('Seçilen görselin boyutları geçersiz.');
    }

    deps.onDimensions?.(bitmap.width, bitmap.height);
    const { sx, sy, size: cropSize } = avatarSourceRect(bitmap.width, bitmap.height, crop);

    const canvas = createCanvas(AVATAR_SIZE, AVATAR_SIZE);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Tarayıcı görsel işleme bağlamı başlatılamadı.');
    }

    // An opaque background keeps transparent PNGs from turning black when the
    // browser can only encode JPEG (for example Safari without WebP encoding).
    if (ctx.fillRect) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    }
    ctx.drawImage(
      bitmap,
      sx,
      sy,
      cropSize,
      cropSize,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );

    // Encoders add colour profiles or EXIF that PEOPLE-001 D2 rejects, so the
    // size limit applies to the stripped bytes that are actually uploaded.
    const firstWebp = await encodeCanvas(canvas, 'image/webp', AVATAR_QUALITY_STEPS[0]);
    if (firstWebp && firstWebp.type === 'image/webp') {
      for (const [index, quality] of AVATAR_QUALITY_STEPS.entries()) {
        const encoded = index === 0 ? firstWebp : await encodeCanvas(canvas, 'image/webp', quality);
        if (!encoded || encoded.type !== 'image/webp') continue;
        const candidate = await withoutMetadata(encoded, 'image/webp', strip);
        if (candidate.size <= AVATAR_MAX_OUTPUT_BYTES) return candidate;
      }
      throw new Error('Görsel 200 KB sınırının altına sıkıştırılamadı. Lütfen daha küçük veya sade bir görsel seçin.');
    }

    for (const quality of AVATAR_QUALITY_STEPS) {
      const encoded = await encodeCanvas(canvas, 'image/jpeg', quality);
      if (!encoded || encoded.type !== 'image/jpeg') continue;
      const candidate = await withoutMetadata(encoded, 'image/jpeg', strip);
      if (candidate.size <= AVATAR_MAX_OUTPUT_BYTES) return candidate;
    }
    throw new Error('Görsel 200 KB sınırının altına sıkıştırılamadı. Lütfen daha küçük veya sade bir görsel seçin.');
  } finally {
    bitmap.close?.();
  }
}
