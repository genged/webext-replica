import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
// In your own project: import { replica } from 'webext-replica/vitest';
import { replica } from '../../src/vitest.js';

export default defineConfig({
  plugins: [
    replica({
      manifest: './manifest.json',
      background: './src/background.ts',
      chrome: 'stable',
    }),
  ],
  // Only needed inside this repo, where webext-replica is the source next door.
  resolve: { alias: { 'webext-replica': fileURLToPath(new URL('../../src/index.ts', import.meta.url)) } },
  test: { include: ['test/**/*.test.ts'] },
});
