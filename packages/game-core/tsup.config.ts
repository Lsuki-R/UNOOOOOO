import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    clean: true,
    sourcemap: true,
  },
  {
    // Android QuickJS 沙盒独立入口：自包含 IIFE，运行时挂载 globalThis.UnoHostBridge
    entry: { 'game-core.quickjs': 'src/quickjs-entry.ts' },
    format: ['iife'],
    globalName: 'UnoHostBridgeBundle',
    platform: 'neutral',
    target: 'es2020',
    noExternal: [/.*/],
    minify: true,
    sourcemap: false,
    dts: false,
    clean: false,
  },
]);
