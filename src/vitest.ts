/**
 * The vitest plugin.
 *
 *   // vitest.config.ts
 *   import { replica } from 'webext-replica/vitest';
 *   export default defineConfig({
 *     plugins: [replica({ manifest: './manifest.json', background: './src/background.ts' })],
 *   });
 *
 * Before each test: a fresh replica, `globalThis.chrome` installed, and the background
 * script started (when given). After each test: fail if a chrome event listener threw.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENV_KEY, resolveSetupConfig, type ReplicaRunnerOptions, type SetupConfig } from './runner.js';

export { ENV_KEY, type SetupConfig };
export type ReplicaPluginOptions = ReplicaRunnerOptions;

export function replica(options: ReplicaPluginOptions = {}) {
  return {
    name: 'webext-replica',
    config(config: { root?: string; test?: Record<string, any> }) {
      const setup = resolveSetupConfig(options, config.root ?? process.cwd());
      // dist ships vitest-setup.js; inside this repo the source is .ts.
      const js = fileURLToPath(new URL('./vitest-setup.js', import.meta.url));
      const setupFile = existsSync(js) ? js : js.replace(/\.js$/, '.ts');
      const existing = config.test?.setupFiles;
      return {
        test: {
          setupFiles: [setupFile, ...(existing ? (Array.isArray(existing) ? existing : [existing]) : [])],
          env: { [ENV_KEY]: JSON.stringify(setup) },
        },
      };
    },
  };
}

export default replica;
