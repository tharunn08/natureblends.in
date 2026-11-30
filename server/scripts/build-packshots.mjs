#!/usr/bin/env node
/**
 * One-off asset tool: builds the second gallery image ("packshot") for each product from the transparent product
 * photos embedded in the brand catalogue PDF, and appends their mapping to docs/IMAGE_MAPPING.md.
 *
 *   node server/scripts/build-packshots.mjs <NatureBlends_Catalogue.pdf>
 *
 * Needs poppler's `pdfimages` on PATH (dev machines only — the output WebP files are committed).
 * Every catalogue image index below was matched to its product by reading the label on the pack.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { products } from '../db/seed-data/catalog.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../seed-assets/products');
const reportPath = path.resolve(here, '../../docs/IMAGE_MAPPING.md');
const CANVAS = 1000;
const BACKGROUND = '#f7f3ec';

/** pdfimages `-p` name (page-index of the colour image; the next index is its soft mask) → packshot key. */
export const CATALOGUE_PACKSHOTS = {
  'img-002-003': 'nandini-sacred-dhoop',
  'img-002-005': 'divya-oud-sacred-dhoop',
  'img-002-007': 'anagha-sacred-dhoop',
  'img-002-009': 'shubha-sacred-dhoop',
  'img-002-011': 'nanda-sacred-dhoop',
  'img-002-013': 'surabhi-sacred-dhoop',
  'img-002-015': 'gomaya-sambrani-dhoop-batti',
  'img-002-017': 'shuddhi-neem-dhoop-batti',
  'img-003-019': 'datta-panchgavya-dhoop-cups',
  'img-003-021': 'jayaguru-dhoop-cups',
  'img-003-023': 'gomaya-sambrani-dhoop-cups',
  'img-003-025': 'shuddhi-neem-dhoop-cups',
  'img-004-029': 'hanging-car-diffuser-chandan',
  'img-004-031': 'hanging-car-diffuser-night-queen',
  'img-004-033': 'hanging-car-diffuser-petals',
  'img-004-035': 'hanging-car-diffuser-mystic',
  'img-004-037': 'hanging-car-diffuser-citrus-rush',
  'img-004-039': 'hanging-car-diffuser-golden-leaf',
  'img-004-041': 'hanging-car-diffuser-hues',
  'img-004-043': 'fragrance-card-golden-leaf',
  'img-004-045': 'car-perfume-spray-golden-leaf',
  'img-004-047': 'fragrance-card-citrus-rush',
  'img-004-049': 'car-perfume-spray-citrus-rush',
  'img-004-051': 'fragrance-card-petals',
  'img-004-053': 'car-perfume-spray-petals',
  'img-004-055': 'fragrance-card-royale',
  'img-004-057': 'car-perfume-spray-royale',
  'img-004-059': 'fragrance-card-zen',
  'img-004-061': 'car-perfume-spray-zen',
  'img-004-063': 'fragrance-card-night-queen',
  'img-004-065': 'car-perfume-spray-night-queen',
  'img-004-067': 'fragrance-card-hues',
  'img-004-069': 'car-perfume-spray-hues',
};

async function cutout(rawDir, id) {
  const maskId = id.replace(/(\d+)$/, (n) => String(Number(n) + 1).padStart(3, '0'));
  const rgb = await sharp(path.join(rawDir, `${id}.png`)).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
  const { width, height } = rgb.info;
  const mask = await sharp(path.join(rawDir, `${maskId}.png`)).extractChannel(0).resize(width, height).raw().toBuffer();
  const rgba = Buffer.alloc(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    rgba[p * 4] = rgb.data[p * 3];
    rgba[p * 4 + 1] = rgb.data[p * 3 + 1];
    rgba[p * 4 + 2] = rgb.data[p * 3 + 2];
    rgba[p * 4 + 3] = mask[p];
  }
  return { png: await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer(), width, height };
}

async function main() {
  const pdf = process.argv[2];
  if (!pdf) {
    console.error('usage: build-packshots.mjs <catalogue.pdf>');
    process.exit(2);
  }
  const wanted = new Set(products.flatMap((p) => [...(p.images || []), ...p.variants.flatMap((v) => v.images || [])])
    .filter((i) => i.gallery).map((i) => path.basename(i.key).replace(/-packshot$/, '')));
  const mapped = new Set(Object.values(CATALOGUE_PACKSHOTS));
  const missing = [...wanted].filter((k) => !mapped.has(k));
  if (missing.length) throw new Error(`Seed data wants packshots with no catalogue source: ${missing.join(', ')}`);

  const rawDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nb-catalogue-'));
  execFileSync('pdfimages', ['-png', '-p', pdf, path.join(rawDir, 'img')]);
  await fs.mkdir(outDir, { recursive: true });

  const rows = [];
  for (const [id, key] of Object.entries(CATALOGUE_PACKSHOTS)) {
    const { png, width, height } = await cutout(rawDir, id);
    // Trim the transparent margin, then fill ~80% of the canvas — but never upscale more than 1.6× (keeps labels sharp).
    const trimmed = await sharp(png).trim({ threshold: 8 }).toBuffer({ resolveWithObject: true });
    const scale = Math.min((CANVAS * 0.8) / trimmed.info.width, (CANVAS * 0.82) / trimmed.info.height, 1.6);
    const fitted = await sharp(trimmed.data)
      .resize({ width: Math.round(trimmed.info.width * scale), height: Math.round(trimmed.info.height * scale), kernel: 'lanczos3' })
      .toBuffer();
    const dest = path.join(outDir, `${key}-packshot.webp`);
    const info = await sharp({ create: { width: CANVAS, height: CANVAS, channels: 3, background: BACKGROUND } })
      .composite([{ input: fitted, gravity: 'center' }])
      .webp({ quality: 84, effort: 5 })
      .toFile(dest);
    const [, page] = id.match(/img-(\d+)-/);
    rows.push({ id, page: Number(page), key, source: `${width}×${height}`, size: info.size, scale });
    console.log(`${id} (page ${Number(page)}) → seed-assets/products/${key}-packshot.webp (${(info.size / 1024).toFixed(0)} KB)`);
  }
  await fs.rm(rawDir, { recursive: true, force: true });

  const marker = '## Catalogue packshots (second gallery image)';
  const report = await fs.readFile(reportPath, 'utf8');
  const head = report.includes(marker) ? report.slice(0, report.indexOf(marker)).trimEnd() : report.trimEnd();
  const table = [
    marker,
    '',
    'Generated by `server/scripts/build-packshots.mjs`. The catalogue PDF embeds each product as a transparent photo',
    `(colour image + soft mask). Each one is placed on a ${CANVAS}×${CANVAS} warm-white canvas (${BACKGROUND}) and added after the`,
    'lifestyle photo, so every product and scent has at least two images. Each match was checked by reading the pack label.',
    '',
    '| # | Catalogue image | Page | Source size | Packshot key | Size |',
    '|---|---|---|---|---|---|',
    ...rows.map((r, i) => `| ${i + 1} | \`${r.id}\` | ${r.page} | ${r.source} | \`products/${r.key}-packshot\` | ${(r.size / 1024).toFixed(0)} KB |`),
    '',
  ].join('\n');
  await fs.writeFile(reportPath, `${head}\n\n${table}`);
  console.log(`${rows.length} packshots written; ${path.relative(process.cwd(), reportPath)} updated.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
