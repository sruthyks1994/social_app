#!/usr/bin/env node
/**
 * Resize store graphics to exact Play Console dimensions.
 * Run: node store/play/scripts/prepare-graphics.mjs
 */
import { mkdir, copyFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const graphics = join(root, 'graphics');
const out = join(graphics, 'play-ready');

await mkdir(out, { recursive: true });

await sharp(join(graphics, 'app-icon-1024.jpg'))
  .resize(512, 512, { fit: 'cover' })
  .png()
  .toFile(join(out, 'icon-512.png'));

await sharp(join(graphics, 'feature-graphic.jpg'))
  .resize(1024, 500, { fit: 'cover' })
  .jpeg({ quality: 92 })
  .toFile(join(out, 'feature-graphic-1024x500.jpg'));

for (const name of ['01-discover.jpg', '02-map.jpg', '03-safety.jpg']) {
  const src = join(root, 'screenshots', name);
  await sharp(src)
    .resize(1080, 1920, { fit: 'cover' })
    .jpeg({ quality: 90 })
    .toFile(join(out, name.replace('.jpg', '-1080x1920.jpg')));
}

console.log('Play-ready assets written to', out);
