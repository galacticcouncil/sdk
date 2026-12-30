import esbuild from 'esbuild';
import { wasmLoader } from 'esbuild-plugin-wasm';
import { createDevServer } from './esbuild.serve.mjs';

const plugins = [wasmLoader({ mode: 'deferred' })];

const options = {
  entryPoints: [
    { in: 'src/page.ts', out: 'page' },
    { in: 'src/root.ts', out: 'root' },
    { in: 'src/apps/rescue/app.ts', out: 'rescue' },
    { in: 'src/apps/amm/app.ts', out: 'amm' },
    { in: 'src/apps/claim/app.ts', out: 'claim' },
    { in: 'src/apps/breakers/app.ts', out: 'breakers' },
    { in: 'src/apps/tc-voting/app.ts', out: 'tc-voting' },
    { in: 'src/apps/dispatch/app.ts', out: 'dispatch' },
    { in: 'src/apps/killswitch-xcm/app.ts', out: 'killswitch-xcm' },
    { in: 'src/apps/killswitch-ntt/app.ts', out: 'killswitch-ntt' },
    { in: 'src/apps/hydrationx/app.ts', out: 'hydrationx' },
    { in: 'src/apps/hydrationx/loop-app.ts', out: 'hydrationx-loop' },
  ],
  bundle: true,
  loader: { '.sol': 'text' },
  format: 'esm',
  platform: 'browser',
  target: 'esnext',
  treeShaking: true,
  splitting: true,
  sourcemap: true,
  outdir: 'public/dist/',
  // Keep chunks at the outdir root (not a chunks/ subdir): esbuild-plugin-wasm's
  // deferred loader only resolves wasm URLs against import.meta.url when the path
  // starts with "./". A chunks/ subdir makes the path "../…wasm", which the loader
  // fetches relative to the page instead — 404 → SPA fallback → "magic word" error.
  chunkNames: '[name]-[hash]',
  logLevel: 'info',
};

const ctx = await esbuild.context({ ...options, plugins });
await ctx.rebuild();
await ctx.watch();
createDevServer('./public');
