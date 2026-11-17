import { defineConfig } from 'vitest/config';
import { replica } from './src/vitest.js';

export default defineConfig({
  plugins: [
    replica({
      manifest: './test/fixtures/ext/manifest.json',
      background: './test/fixtures/ext/src/background.ts',
      chrome: 'stable',
      // The fixture's background registers listeners for unverified (unverified) APIs.
      allowUnverified: ['alarms', 'notifications', 'action'],
    }),
  ],
  test: { include: ['test/**/*.test.ts'] },
});
