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
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromeVersion } from './status.js';
import type { Manifest } from './manifest.js';

export interface ReplicaPluginOptions {
  /** Path to manifest.json (or the manifest itself). Its permissions are enforced. */
  manifest?: string | Manifest;
  /**
   * The Chrome the tests assume. 'stable' accepts the version this release was verified
   * against; a major version number fails if it differs.
   */
  chrome?: 'stable' | number | string;
  /** Behaviors to allow although SPEC.md doesn't list them as verified ('*' for all). */
  allowUnverified?: string[] | '*';
  /** The background service worker's source module. Started before each test. */
  background?: string;
  /**
   * Content script source modules, keyed by the js path in manifest.json's content_scripts:
   * { 'content.js': './src/content.ts' }. Each matching page load runs a fresh instance.
   */
  contentScripts?: Record<string, string>;
  /** Extension page source modules by path, e.g. { 'offscreen.html': './src/offscreen.ts' } (offscreen documents). */
  pages?: Record<string, string>;
  /** The extension's directory (for _locales and files). Default: the manifest's directory. */
  extensionRoot?: string;
  /** The browser UI language (chrome.i18n). Default 'en-US'. */
  uiLocale?: string;
  /** Hosts whose page loads fail, with the error: { 'down.test': 'net::ERR_CONNECTION_REFUSED' }. */
  failingHosts?: Record<string, string>;
  /** The user turned on "Allow User Scripts" (chrome.userScripts exists only then). */
  userScriptsEnabled?: boolean;
  /** Start the background script before each test. Default true when `background` is set. */
  startWorker?: boolean;
}

/** Serialized options, passed to the setup file through the environment. */
export interface SetupConfig {
  manifest?: Manifest;
  allowUnverified?: string[] | '*';
  background?: string;
  contentScripts?: Record<string, string>;
  pages?: Record<string, string>;
  extensionRoot?: string;
  uiLocale?: string;
  failingHosts?: Record<string, string>;
  userScriptsEnabled?: boolean;
  startWorker: boolean;
}

export const ENV_KEY = 'WEBEXT_REPLICA_CONFIG';

export function replica(options: ReplicaPluginOptions = {}) {
  return {
    name: 'webext-replica',
    config(config: { root?: string; test?: Record<string, any> }) {
      const root = config.root ?? process.cwd();
      const manifest = typeof options.manifest === 'string' ? (JSON.parse(readFileSync(resolve(root, options.manifest), 'utf8')) as Manifest) : options.manifest;
      if (options.chrome !== undefined && options.chrome !== 'stable') {
        const want = String(options.chrome).split('.')[0];
        const have = chromeVersion.split('.')[0];
        if (want !== have) throw new Error(`webext-replica: this release is verified against Chrome ${chromeVersion}, but the config asks for Chrome ${options.chrome}. Install a webext-replica release recorded with Chrome ${want}.`);
      }
      const setup: SetupConfig = {
        manifest,
        allowUnverified: options.allowUnverified,
        background: options.background ? resolve(root, options.background) : undefined,
        contentScripts: options.contentScripts
          ? Object.fromEntries(Object.entries(options.contentScripts).map(([js, src]) => [js, resolve(root, src)]))
          : undefined,
        pages: options.pages ? Object.fromEntries(Object.entries(options.pages).map(([p, src]) => [p, resolve(root, src)])) : undefined,
        extensionRoot: options.extensionRoot
          ? resolve(root, options.extensionRoot)
          : typeof options.manifest === 'string'
            ? dirname(resolve(root, options.manifest))
            : undefined,
        uiLocale: options.uiLocale,
        failingHosts: options.failingHosts,
        userScriptsEnabled: options.userScriptsEnabled,
        startWorker: options.startWorker ?? !!options.background,
      };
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
