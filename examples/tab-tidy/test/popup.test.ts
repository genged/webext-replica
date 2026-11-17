import { expect, test } from 'vitest';
import { replica } from 'webext-replica';
import { loadStats, setAuto } from '../src/popup';

test('the popup reads stats from the service worker', async () => {
  await replica.seed.storage({ local: { closed: 7 } });
  // The test body runs as an extension page, so its message reaches the worker.
  expect(await loadStats()).toEqual({ closed: 7 });
});

test('stats survive the service worker shutting down', async () => {
  await replica.seed.storage({ local: { closed: 3 } });
  await replica.worker.idle(); // MV3: the worker stops, its in-memory state is gone
  expect(replica.worker.state()).toBe('stopped');
  // The message wakes it, as in Chrome. Stats live in storage, so nothing is lost.
  expect(await loadStats()).toEqual({ closed: 3 });
});

test('auto mode is stored in sync storage', async () => {
  const changes: unknown[] = [];
  chrome.storage.onChanged.addListener((c, area) => void changes.push([area, c]));
  await setAuto(true);
  await setAuto(true); // same value: Chrome fires no second onChanged
  expect(changes).toEqual([['sync', { auto: { newValue: true } }]]);
});
