// Сборка: node build.mjs  (нужны пакеты из package.json: npm install)
// Склеивает исходники и библиотеки в один файл dist/app.js и копирует ресурсы pdf.js в vendor/.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const nodePaths = (process.env.NODE_PATH || '').split(':').filter(Boolean);
const pdfjsDir = dirname(require.resolve('pdfjs-dist/package.json', { paths: [process.cwd(), ...nodePaths] }));

await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['chrome92', 'firefox90', 'safari15', 'edge92'],
  outfile: 'dist/app.js',
  nodePaths,
  legalComments: 'none',
  logLevel: 'info',
});

rmSync('vendor/pdfjs', { recursive: true, force: true });
mkdirSync('vendor/pdfjs', { recursive: true });
for (const d of ['wasm', 'standard_fonts']) cpSync(join(pdfjsDir, d), join('vendor/pdfjs', d), { recursive: true });
cpSync(join(pdfjsDir, 'LICENSE'), 'vendor/pdfjs/LICENSE');
console.log('Готово: dist/app.js и vendor/pdfjs/');
