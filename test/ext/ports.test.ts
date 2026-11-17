import { expect, test } from 'vitest';
import { createReplica } from '../../src/index.js';

/** A background script that answers ports named "counter" with a running total. */
function background(r: ReturnType<typeof createReplica>) {
  return () => {
    r.chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== 'counter') return;
      let total = 0;
      port.onMessage.addListener((n: number) => port.postMessage((total += n)));
    });
  };
}

test('runtime.connect: messages both ways, then disconnect', async () => {
  let r!: ReturnType<typeof createReplica>;
  r = createReplica({ background: () => background(r)() });
  await r.worker.start();
  const got: unknown[] = [];
  const port = await r.page('popup').run(() => r.chrome.runtime.connect({ name: 'counter' }));
  port.onMessage.addListener((m) => void got.push(m));
  port.postMessage(2); // sent before the channel opens: still delivered, in order
  port.postMessage(3);
  await r.settle();
  expect(got).toEqual([2, 5]);
  port.disconnect();
  expect(() => port.postMessage(1)).toThrow('Attempting to use a disconnected port object');
});

test('nobody listening: onDisconnect with "Receiving end does not exist"', async () => {
  const r = createReplica();
  const errors: unknown[] = [];
  const port = r.chrome.runtime.connect({ name: 'x' });
  port.onDisconnect.addListener(() => void errors.push(r.chrome.runtime.lastError?.message));
  await r.settle();
  expect(errors).toEqual(['Could not establish connection. Receiving end does not exist.']);
});

test('the worker stopping disconnects the ports it held, as in Chrome', async () => {
  let r!: ReturnType<typeof createReplica>;
  r = createReplica({ background: () => background(r)() });
  await r.worker.start();
  const port = await r.page('popup').run(() => r.chrome.runtime.connect({ name: 'counter' }));
  let disconnected = 0;
  port.onDisconnect.addListener(() => void disconnected++);
  await r.settle();
  await r.worker.idle();
  await r.settle();
  expect(disconnected).toBe(1);
});

test("tabs.connect reaches the tab's content script", async () => {
  const r = createReplica({
    manifest: { manifest_version: 3, name: 'x', version: '1', permissions: ['tabs'], content_scripts: [{ matches: ['https://*/*'], js: ['c.js'] }] },
    contentScripts: { 'c.js': () => r.chrome.runtime.onConnect.addListener((p) => p.onMessage.addListener((m) => p.postMessage(`page got ${m}`))) },
  });
  const win = await r.seed.window([{ url: 'https://a.test/' }]);
  const port = r.chrome.tabs.connect(win.tabs[0].id);
  const got: unknown[] = [];
  port.onMessage.addListener((m) => void got.push(m));
  port.postMessage('hi');
  await r.settle();
  expect(got).toEqual(['page got hi']);
});
