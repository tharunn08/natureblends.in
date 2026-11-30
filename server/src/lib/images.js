import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Every product image is stored as a set of WebP renditions that share one storage key:
 *   <UPLOAD_DIR>/<key>-1400.webp   full aspect, zoom / large gallery
 *   <UPLOAD_DIR>/<key>-800.webp    full aspect, gallery
 *   <UPLOAD_DIR>/<key>-sq600.webp  square crop, product cards
 *   <UPLOAD_DIR>/<key>-sq300.webp  square crop, thumbnails / cart
 * The frontend builds URLs from the key (see web/src/lib/format.js → imageUrl).
 */
export const RENDITIONS = [
  { suffix: '1400', width: 1400, height: 1400, fit: 'inside', quality: 82 },
  { suffix: '800', width: 800, height: 800, fit: 'inside', quality: 80 },
  { suffix: 'sq600', width: 600, height: 600, fit: 'cover', quality: 78 },
  { suffix: 'sq300', width: 300, height: 300, fit: 'cover', quality: 75 },
];

export const ALLOWED_UPLOAD_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/** Storage keys are generated server-side only; this guards every filesystem path built from one. */
export function assertSafeKey(key) {
  if (typeof key !== 'string' || !/^[a-z0-9][a-z0-9/_-]{1,150}$/.test(key) || key.includes('..') || key.includes('//')) {
    throw new Error(`Unsafe image storage key: ${key}`);
  }
  return key;
}

export function renditionPaths(uploadDir, key) {
  assertSafeKey(key);
  return RENDITIONS.map((r) => path.join(uploadDir, `${key}-${r.suffix}.webp`));
}

/**
 * Validate (by decoding, not by trusting the extension or MIME header), normalise orientation,
 * strip metadata and write all renditions. Returns the original dimensions.
 */
export async function processImage(input, uploadDir, key) {
  assertSafeKey(key);
  const { default: sharp } = await import('sharp');
  const base = sharp(input, { failOn: 'error', limitInputPixels: 40_000_000 }).rotate();
  const meta = await base.metadata();
  if (!meta.width || !meta.height || !['jpeg', 'png', 'webp', 'avif', 'heif'].includes(meta.format)) {
    throw Object.assign(new Error('Unsupported or corrupt image'), { status: 400, expose: true });
  }
  await fs.mkdir(path.dirname(path.join(uploadDir, key)), { recursive: true });
  for (const r of RENDITIONS) {
    await base
      .clone()
      .resize({ width: r.width, height: r.height, fit: r.fit, position: 'attention', withoutEnlargement: r.fit === 'inside' })
      .flatten({ background: '#f6efe6' })
      .webp({ quality: r.quality, effort: 4 })
      .toFile(path.join(uploadDir, `${key}-${r.suffix}.webp`));
  }
  return { width: meta.width, height: meta.height };
}

export async function renditionsExist(uploadDir, key) {
  try {
    await Promise.all(renditionPaths(uploadDir, key).map((p) => fs.access(p)));
    return true;
  } catch {
    return false;
  }
}

export async function deleteRenditions(uploadDir, key) {
  await Promise.all(renditionPaths(uploadDir, key).map((p) => fs.rm(p, { force: true })));
}
