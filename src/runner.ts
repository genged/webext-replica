/**
 * What the test-runner integrations share (vitest.ts, jest.ts): the options a project
 * gives, resolved into a serializable config for the setup file, and the replica options
 * the setup file builds from it before each test.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chromeVersion } from './status.js';
import type { Manifest } from './manifest.js';
import type { ReplicaOptions } from './control/index.js';

export interface ReplicaRunnerOptions {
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

/** Resolved options, serialized from the runner's config to its setup file. */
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

/** Resolve paths against the project root, read the manifest, and check the Chrome version. */
export function resolveSetupConfig(options: ReplicaRunnerOptions, root: string): SetupConfig {
  const manifest = typeof options.manifest === 'string' ? (JSON.parse(readFileSync(resolve(root, options.manifest), 'utf8')) as Manifest) : options.manifest;
  if (options.chrome !== undefined && options.chrome !== 'stable') {
    const want = String(options.chrome).split('.')[0];
    const have = chromeVersion.split('.')[0];
    if (want !== have) throw new Error(`webext-replica: this release is verified against Chrome ${chromeVersion}, but the config asks for Chrome ${options.chrome}. Install a webext-replica release recorded with Chrome ${want}.`);
  }
  const paths = (m?: Record<string, string>) => (m ? Object.fromEntries(Object.entries(m).map(([k, src]) => [k, resolve(root, src)])) : undefined);
  return {
    manifest,
    allowUnverified: options.allowUnverified,
    background: options.background ? resolve(root, options.background) : undefined,
    contentScripts: paths(options.contentScripts),
    pages: paths(options.pages),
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
}

/** Replica options for a test, given the runner's way to load a fresh module instance. */
export function replicaOptions(config: SetupConfig, freshImport: (src: string) => Promise<unknown>): ReplicaOptions {
  const loader = (src: string) => async () => {
    await freshImport(src);
  };
  const loaders = (m?: Record<string, string>) => Object.fromEntries(Object.entries(m ?? {}).map(([k, src]) => [k, loader(src)]));
  return {
    manifest: config.manifest,
    allowUnverified: config.allowUnverified,
    extensionRoot: config.extensionRoot,
    uiLocale: config.uiLocale,
    failingHosts: config.failingHosts,
    userScriptsEnabled: config.userScriptsEnabled,
    background: config.background ? loader(config.background) : undefined,
    contentScripts: loaders(config.contentScripts),
    pages: loaders(config.pages),
  };
}

/** The error to fail a test with when the replica blocked calls during it, caught or not. */
export function blockedFailure(blocked: Error[]): Error | undefined {
  if (!blocked.length) return undefined;
  const e = new Error(
    `webext-replica blocked ${blocked.length === 1 ? 'a call' : `${blocked.length} calls`} during this test, even if the code caught the error. ` +
      `A test that expects this can call replica.takeBlocked(). ${blocked.length === 1 ? 'The error' : 'The first'}:\n${blocked[0].message}`,
  );
  e.name = blocked[0].name;
  return e;
}

/** The error to fail a test with when chrome event listeners threw during it. */
export function listenerFailure(errors: Array<{ event: string; error: unknown }>): Error | undefined {
  if (!errors.length) return undefined;
  const first = errors[0];
  return new Error(`A chrome event listener threw (${errors.length} error${errors.length > 1 ? 's' : ''}); first in ${first.event}: ${(first.error as Error)?.stack ?? first.error}`);
}
