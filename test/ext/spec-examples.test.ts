/** The examples from the project spec, run as written (modulo the fixture's names). */
import { expect, test } from 'vitest';
import { replica } from '../../src/index.js';
import { closeDuplicateTabs } from '../fixtures/ext/src/background.js';

test('closes duplicate tabs, keeps the active one', async () => {
  const win = await replica.seed.window([
    { url: 'https://a.com' },
    { url: 'https://a.com', active: true },
    { url: 'https://b.com' },
  ]);

  await closeDuplicateTabs();

  const tabs = await chrome.tabs.query({ windowId: win.id });
  expect(tabs.sort((a, b) => a.index - b.index)).toMatchObject([
    { url: 'https://a.com/', active: true, index: 0 },
    { url: 'https://b.com/', index: 1 },
  ]);
});

test('survives service worker restart', async () => {
  expect(await chrome.runtime.sendMessage({ type: 'save-session' })).toEqual({ ok: true, inMemory: 1 });
  await replica.worker.idle(); // worker shuts down, globals wiped
  expect(replica.worker.state()).toBe('stopped');
  await replica.worker.wake('runtime.onMessage');
  expect(await chrome.storage.session.get('session')).toEqual({ session: { count: 1 } });
  expect(await chrome.runtime.sendMessage({ type: 'count' })).toEqual({ inMemory: 0 });
});

test('reminder alarm fires after 5 minutes', async () => {
  await chrome.alarms.create('remind', { delayInMinutes: 5 });
  await replica.clock.tick('4m');
  expect(replica.notifications.shown()).toHaveLength(0);
  await replica.clock.tick('1m');
  expect(replica.notifications.shown()).toHaveLength(1);
  expect(replica.notifications.shown()[0]).toMatchObject({ title: 'Reminder' });
});
