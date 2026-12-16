import { expect, test } from 'vitest';
import { createReplica } from '../../src/index.js';

/** An extension that logs how each worker instance started into storage.local. */
function extension(manifest = { manifest_version: 3, name: 'lifecycle', version: '1.0', permissions: ['storage', 'alarms', 'tabs'] }) {
  const r = createReplica({
    manifest,
    background: () => {
      const log = (entry: unknown) => r.chrome.storage.local.get({ log: [] }).then(({ log }) => r.chrome.storage.local.set({ log: [...(log as unknown[]), entry] }));
      r.chrome.runtime.onInstalled.addListener((d) => void log({ installed: d }));
      r.chrome.runtime.onStartup.addListener(() => void log('startup'));
      r.chrome.runtime.onUpdateAvailable.addListener((m) => void log({ updateAvailable: m.version }));
    },
  });
  return r;
}

test('a browser restart: onStartup, session storage gone, local storage and alarms kept', async () => {
  const r = extension();
  await r.worker.start();
  await r.chrome.storage.session.set({ s: 1 });
  await r.chrome.alarms.create('a', { delayInMinutes: 5 });
  await r.restartBrowser();
  expect(await r.chrome.storage.local.get('log')).toEqual({ log: [{ installed: { reason: 'install' } }, 'startup'] });
  expect(await r.chrome.storage.session.get(null)).toEqual({});
  expect((await r.chrome.alarms.getAll()).map((a) => a.name)).toEqual(['a']);
  const tabs = await r.chrome.tabs.query({});
  expect(tabs.map((t) => t.url)).toEqual(['chrome://newtab/']);
});

test('an update: requestUpdateCheck finds it, onUpdateAvailable fires, reload installs it', async () => {
  const r = extension();
  await r.worker.start();
  expect(await r.chrome.runtime.requestUpdateCheck()).toEqual({ status: 'no_update', version: '' });
  await r.restartBrowser(); // the throttle starts over
  r.publishUpdate({ version: '1.1' });
  expect(await r.chrome.runtime.requestUpdateCheck()).toEqual({ status: 'update_available', version: '1.1' });
  expect(await r.chrome.runtime.requestUpdateCheck()).toEqual({ status: 'throttled', version: '' });
  await r.settle();
  expect(r.chrome.runtime.getManifest().version).toBe('1.0');
  await r.worker.run(() => r.chrome.runtime.reload());
  await r.settle();
  expect(r.chrome.runtime.getManifest().version).toBe('1.1');
  expect(await r.chrome.storage.local.get('log')).toEqual({
    log: [{ installed: { reason: 'install' } }, 'startup', { updateAvailable: '1.1' }, { installed: { previousVersion: '1.0', reason: 'update' } }],
  });
});

test('a pending update is installed when the browser restarts, without onStartup', async () => {
  const r = extension();
  await r.worker.start();
  r.publishUpdate({ version: '2.0' });
  await r.chrome.runtime.requestUpdateCheck();
  await r.settle();
  await r.restartBrowser();
  expect(r.chrome.runtime.getManifest().version).toBe('2.0');
  const { log } = await r.chrome.storage.local.get('log');
  expect((log as unknown[]).slice(-1)).toEqual([{ installed: { previousVersion: '1.0', reason: 'update' } }]);
});

test('an update with different permissions is not supported', () => {
  const r = extension();
  expect(() => r.publishUpdate({ version: '1.1', permissions: ['storage', 'alarms', 'tabs', 'history'] })).toThrow(/permissions/);
  expect(r.takeBlocked()).toHaveLength(1);
});
