/** Setup file added by `replica()` from 'webext-replica/jest' (setupFilesAfterEnv). */
import { currentReplica, installChrome, resetReplica } from './index.js';
import { ENV_KEY, blockedFailure, listenerFailure, replicaOptions, type SetupConfig } from './runner.js';

interface JestObject {
  isolateModules(fn: () => void): void;
  isolateModulesAsync(fn: () => Promise<void>): Promise<void>;
}
declare const jest: JestObject | undefined;
declare const beforeEach: (fn: () => unknown) => void;
declare const afterEach: (fn: () => unknown) => void;

const config: SetupConfig = ((globalThis as Record<string, unknown>)[ENV_KEY] as SetupConfig | undefined) ?? { startWorker: false };

/** Jest's `jest` object: a module-scope variable under CommonJS, from @jest/globals under ESM. */
async function jestObject(): Promise<JestObject> {
  if (typeof jest !== 'undefined') return jest;
  return ((await import('@jest/globals' as string)) as { jest: JestObject }).jest;
}

/** Load a module as a fresh instance, in an isolated module registry. */
async function freshImport(src: string) {
  const j = await jestObject();
  if (typeof require === 'function') {
    // CommonJS (ts-jest, babel-jest): require runs the transform.
    j.isolateModules(() => {
      require(src);
    });
    return;
  }
  await j.isolateModulesAsync(async () => {
    await import(src);
  });
}

const options = () => replicaOptions(config, freshImport);

// Test files may import extension code before the first beforeEach: give it a replica
// configured like the real ones.
resetReplica(options());
installChrome();

beforeEach(async () => {
  const r = resetReplica(options());
  installChrome();
  if (config.startWorker) await r.worker.start();
});

afterEach(async () => {
  const r = currentReplica();
  await r.settle();
  const failure = listenerFailure(r.listenerErrors()) ?? blockedFailure(r.takeBlocked());
  if (failure) throw failure;
});
