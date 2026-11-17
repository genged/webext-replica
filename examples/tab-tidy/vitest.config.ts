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
      // action.onClicked is implemented but not yet verified against Chrome, so the
      // extension must opt in. Remove this line to see the failure it prevents.
      allowUnverified: ['action.onClicked'],
    }),
  ],
  // Only needed inside this repo, where webext-replica is the source next door.
  resolve: { alias: { 'webext-replica': fileURLToPath(new URL('../../src/index.ts', import.meta.url)) } },
  test: { include: ['test/**/*.test.ts'] },
});
