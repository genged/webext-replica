/**
 * Jest integration.
 *
 *   // jest.config.js
 *   const { replica } = require('webext-replica/jest');
 *   module.exports = replica(
 *     { manifest: './manifest.json', background: './src/background.ts' },
 *     { preset: 'ts-jest' }, // the rest of your Jest config
 *   );
 *
 * Before each test: a fresh replica, `globalThis.chrome` installed, and the background
 * script started (when given) as a fresh module instance. After each test: fail if a
 * chrome event listener threw. Works with CommonJS transforms (ts-jest, babel-jest) and
 * with Jest's native ESM mode.
 */
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ENV_KEY, resolveSetupConfig, type ReplicaRunnerOptions } from './runner.js';

/**
 * The setup file, as an absolute path: Jest checks setupFilesAfterEnv before any
 * moduleNameMapper applies. Next to this file in the CommonJS build; otherwise found the
 * way the project finds this package.
 */
function setupFile(root: string): string {
  if (typeof __dirname !== 'undefined') {
    const local = join(__dirname, 'jest-setup.js');
    if (existsSync(local)) return local;
  }
  return createRequire(join(root, 'package.json')).resolve('webext-replica/jest-setup');
}

export type ReplicaJestOptions = ReplicaRunnerOptions & {
  /** The project root that relative paths resolve against. Default: the Jest config's rootDir, else the working directory. */
  rootDir?: string;
};

interface JestConfig {
  rootDir?: string;
  setupFilesAfterEnv?: string[];
  globals?: Record<string, unknown>;
  [key: string]: unknown;
}

/** Your Jest config, with the replica's setup file and options added. */
export function replica<C extends JestConfig>(options: ReplicaJestOptions = {}, config: C = {} as C): C {
  const root = options.rootDir ?? config.rootDir ?? process.cwd();
  const setup = resolveSetupConfig(options, root);
  return {
    ...config,
    // The replica's setup runs before your own setup files.
    setupFilesAfterEnv: [setupFile(root), ...(config.setupFilesAfterEnv ?? [])],
    globals: { ...config.globals, [ENV_KEY]: setup },
  };
}

export default replica;
