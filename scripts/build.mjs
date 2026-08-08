import { mkdir } from 'node:fs/promises';
import { build } from 'esbuild';

await mkdir(new URL('../dist', import.meta.url), { recursive: true });
await build({
  entryPoints: [new URL('../src/index.js', import.meta.url).pathname],
  outfile: new URL('../dist/index.js', import.meta.url).pathname,
  bundle: true,
  format: 'iife',
  target: ['safari15'],
  legalComments: 'none',
  sourcemap: true
});

