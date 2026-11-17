/** Setup file injected by the vitest plugin. */
import { afterEach, beforeEach, vi } from 'vitest';
import { installChrome, resetReplica } from './index.js';
import { ENV_KEY, type SetupConfig } from './vitest.js';

const config: SetupConfig = JSON.parse(process.env[ENV_KEY] ?? '{"startWorker":false}');

installChrome();

beforeEach(async () => {
  const r = resetReplica({
    manifest: config.manifest,
    allowUnverified: config.allowUnverified,
    background: config.background
      ? async () => {
          vi.resetModules();
          await import(/* @vite-ignore */ config.background!);
        }
      : undefined,
  });
  installChrome();
  if (config.startWorker) await r.worker.start();
});

afterEach(async (ctx) => {
  const { currentReplica } = await import('./index.js');
  const r = currentReplica();
  await r.settle();
  const errors = r.listenerErrors();
  if (errors.length && ctx.task.result?.state !== 'fail') {
    const first = errors[0];
    const err = new Error(`A chrome event listener threw (${errors.length} error${errors.length > 1 ? 's' : ''}); first in ${first.event}: ${(first.error as Error)?.stack ?? first.error}`);
    throw err;
  }
});
