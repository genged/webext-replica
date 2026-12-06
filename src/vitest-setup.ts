/** Setup file injected by the vitest plugin. */
import { afterEach, beforeEach, vi } from 'vitest';
import { currentReplica, installChrome, resetReplica } from './index.js';
import { ENV_KEY, blockedFailure, listenerFailure, replicaOptions, type SetupConfig } from './runner.js';

const config: SetupConfig = JSON.parse(process.env[ENV_KEY] ?? '{"startWorker":false}');

const options = () =>
  replicaOptions(config, async (src) => {
    vi.resetModules();
    await import(/* @vite-ignore */ src);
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
  const failure = listenerFailure(r.listenerErrors()) ?? blockedFailure(r.takeBlocked());
  if (failure && ctx.task.result?.state !== 'fail') throw failure;
});
