import { db, type MediaKind } from '../db/schema';

const MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10MB cap (design.md §14.4)
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']);

const TARGET_MAX_EDGE: Record<MediaKind, number> = {
  avatar: 512,
  'playlist-cover': 640,
  banner: 1920,
  background: 1920,
  'companion-sprite': 512,
};

export interface ProcessedImageResult {
  id: string;
  width: number;
  height: number;
  size: number;
  mime: string;
}

/**
 * Image upload pipeline (design.md §14.4):
 * - Rejects SVG (script risk)
 * - Caps input at 10MB
 * - Decodes & resizes via createImageBitmap
 * - Strips EXIF/GPS by re-encoding to WebP
 * - Stores Blob in Dexie `media` table (never localStorage)
 */
export async function processAndStoreImage(
  file: File,
  kind: MediaKind,
): Promise<ProcessedImageResult> {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
    throw new Error('SVG files are not allowed for security reasons. Please upload a PNG, JPEG, or WebP.');
  }
  if (!ALLOWED_MIME.has(file.type)) {
    throw new Error('Unsupported file type. Please choose a JPEG, PNG, WebP, AVIF, or GIF image.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Image is larger than 10 MB. Please choose a smaller file.');
  }

  const bitmap = await createImageBitmap(file);
  const maxEdge = TARGET_MAX_EDGE[kind];
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas unavailable to process image.');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode WebP image.'))),
      'image/webp',
      0.85,
    );
  });

  const id = `${kind}-${Date.now()}`;
  await db.media.put({
    id,
    kind,
    blob,
    mime: blob.type || 'image/webp',
    width,
    height,
    createdAt: Date.now(),
  });

  return { id, width, height, size: blob.size, mime: blob.type || 'image/webp' };
}
