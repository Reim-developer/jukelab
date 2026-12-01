// Rasterizes the web favicon (our own SVG art) into the 1024x1024
// PNG electron-builder uses for the app icon. Run via `npm run icon`
// in this package; the output (build/icon.png) is committed so CI
// does not need sharp at packaging time.
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = path.dirname(fileURLToPath(import.meta.url));
const svgPath = path.resolve(here, '../../web/public/favicon.svg');
const outDir = path.resolve(here, '../build');
const outPath = path.join(outDir, 'icon.png');

const svg = await readFile(svgPath);
await mkdir(outDir, { recursive: true });
await sharp(svg, { density: 512 }).resize(1024, 1024).png().toFile(outPath);
console.log(`Wrote ${outPath}`);
