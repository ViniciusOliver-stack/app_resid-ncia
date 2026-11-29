// Gera os ícones PNG do PWA em web/public. Uso: node scripts/make-icons.mjs
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const out = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public');

// `scale` encolhe a casa para caber na zona segura dos ícones "maskable" (círculo de 80%).
const svg = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#4f46e5"/></linearGradient></defs>
  <rect width="512" height="512" fill="url(#g)"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <path d="M256 132 124 240v140h88v-88h88v88h88V240z" fill="none" stroke="#fff" stroke-width="28" stroke-linejoin="round"/>
  </g>
</svg>`;

const jobs = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.72],
  ['apple-touch-icon.png', 180, 0.86],
];

for (const [name, size, scale] of jobs) {
  const png = await sharp(Buffer.from(svg(scale))).resize(size, size).png().toBuffer();
  await writeFile(resolve(out, name), png);
  console.log(`${name} (${size}x${size})`);
}
