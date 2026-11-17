import { defineConfig } from 'vitest/config';
import { replica } from './src/vitest.js';

export default defineConfig({
  plugins: [
    replica({
      manifest: './test/fixtures/ext/manifest.json',
      background: './test/fixtures/ext/src/background.ts',
      chrome: 'stable',
      // action.onClicked can't be recorded in Chrome (only a user clicks the toolbar button).
      allowUnverified: ['action.onClicked'],
    }),
  ],
  test: { include: ['test/**/*.test.ts'] },
});
