/** Setup file injected by the vitest plugin. */
import { afterEach, beforeEach, vi } from 'vitest';
import { currentReplica, installChrome, resetReplica } from './index.js';
import { ENV_KEY, type SetupConfig } from './vitest.js';

const config: SetupConfig = JSON.parse(process.env[ENV_KEY] ?? '{"startWorker":false}');

const freshImport = (src: string) => async () => {
  vi.resetModules();
  await import(/* @vite-ignore */ src);
};

const options = () => ({
  manifest: config.manifest,
  allowUnverified: config.allowUnverified,
  extensionRoot: config.extensionRoot,
  uiLocale: config.uiLocale,
  failingHosts: config.failingHosts,
  userScriptsEnabled: config.userScriptsEnabled,
  pages: Object.fromEntries(Object.entries(config.pages ?? {}).map(([p, src]) => [p, freshImport(src)])),
  background: config.background
    ? async () => {
        vi.resetModules();
        await import(/* @vite-ignore */ config.background!);
      }
    : undefined,
  contentScripts: Object.fromEntries(
    Object.entries(config.contentScripts ?? {}).map(([js, src]) => [
      js,
      async () => {
        vi.resetModules();
        await import(/* @vite-ignore */ src);
      },
    ]),
  ),
});

// Test files may import extension code before the first beforeEach: give it a replica
// configured like the real ones.
resetReplica(options());
installChrome();

beforeEach(async () => {
  const r = resetReplica(options());
  installChrome();
  if (config.startWorker) await r.worker.start();
});

afterEach(async (ctx) => {
  const r = currentReplica();
  await r.settle();
  const errors = r.listenerErrors();
  if (errors.length && ctx.task.result?.state !== 'fail') {
    const first = errors[0];
    const err = new Error(`A chrome event listener threw (${errors.length} error${errors.length > 1 ? 's' : ''}); first in ${first.event}: ${(first.error as Error)?.stack ?? first.error}`);
    throw err;
  }
});
