import { expect, test } from 'vitest';
import { replica } from '../../src/index.js';

test('a message wakes a stopped worker, which has lost its in-memory state', async () => {
  await chrome.runtime.sendMessage({ type: 'save-session' });
  await chrome.runtime.sendMessage({ type: 'save-session' });
  expect(await chrome.runtime.sendMessage({ type: 'count' })).toEqual({ inMemory: 2 });
  await replica.worker.idle();
  // No explicit wake: the message wakes it, as in Chrome.
  expect(await chrome.runtime.sendMessage({ type: 'count' })).toEqual({ inMemory: 0 });
  expect(replica.worker.state()).toBe('running');
});

test('a tab event wakes the worker and is delivered to the new instance', async () => {
  await replica.worker.idle();
  const win = await replica.seed.window();
  await chrome.tabs.create({ windowId: win.id, url: 'https://x.test/' });
  await replica.settle();
  expect(replica.worker.state()).toBe('running');
  expect(await chrome.storage.local.get('opened')).toEqual({ opened: 1 });
});

test('the test itself is an extension page: its messages reach the worker, not itself', async () => {
  const seen: unknown[] = [];
  chrome.runtime.onMessage.addListener((m) => void seen.push(m));
  await chrome.runtime.sendMessage({ type: 'count' });
  expect(seen).toEqual([]);
});

test('a popup page can message the worker and receive messages from it', async () => {
  const popup = replica.page('popup');
  const got: unknown[] = [];
  await popup.run(() => chrome.runtime.onMessage.addListener((m) => void got.push(m)));
  await replica.worker.run(() => chrome.runtime.sendMessage({ hello: 'popup' }).catch(() => {}));
  expect(got).toEqual([{ hello: 'popup' }]);
});
