import { expect, test } from '@jest/globals';
import { replica } from 'webext-replica';
import { loadStats, setAuto } from '../../tab-tidy/src/popup';

test('the popup reads stats from the service worker', async () => {
  await replica.seed.storage({ local: { closed: 7 } });
  expect(await loadStats()).toEqual({ closed: 7 });
});

test('stats survive the service worker shutting down', async () => {
  await replica.seed.storage({ local: { closed: 3 } });
  await replica.worker.idle();
  expect(replica.worker.state()).toBe('stopped');
  expect(await loadStats()).toEqual({ closed: 3 });
});

test('auto mode is stored in sync storage', async () => {
  const changes: unknown[] = [];
  chrome.storage.onChanged.addListener((c, area) => void changes.push([area, c]));
  await setAuto(true);
  await setAuto(true); // same value: Chrome fires no second onChanged
  expect(changes).toEqual([['sync', { auto: { newValue: true } }]]);
});
