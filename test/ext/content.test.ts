import { expect, test } from 'vitest';
import { createReplica } from '../../src/index.js';

const manifest = {
  manifest_version: 3,
  name: 'x',
  version: '1',
  permissions: ['tabs'],
  content_scripts: [{ matches: ['https://news.test/*'], js: ['content.js'] }],
};

/** A content script: counts headlines (pretend) and answers the extension. */
function contentScript(r: ReturnType<typeof createReplica>) {
  let asked = 0; // module state: one per page load
  r.chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg === 'count') reply({ headlines: 3, asked: ++asked });
  });
}

test('tabs.sendMessage reaches the content script of a matching page', async () => {
  const r = createReplica({ manifest });
  r.browser.content.register('content.js', () => contentScript(r));
  const win = await r.seed.window([{ url: 'https://news.test/' }, { url: 'https://other.test/' }]);
  const [news, other] = win.tabs;
  await expect(r.chrome.tabs.sendMessage(news.id, 'count')).resolves.toEqual({ headlines: 3, asked: 1 });
  await expect(r.chrome.tabs.sendMessage(other.id, 'count')).rejects.toThrow('Could not establish connection. Receiving end does not exist.');
});

test('navigating away removes the content script; coming back injects a fresh one', async () => {
  const r = createReplica({ manifest, contentScripts: {} });
  r.browser.content.register('content.js', () => contentScript(r));
  const win = await r.seed.window([{ url: 'https://news.test/' }]);
  const tabId = win.tabs[0].id;
  await r.chrome.tabs.sendMessage(tabId, 'count');
  await r.user.navigate(tabId, 'https://other.test/');
  await expect(r.chrome.tabs.sendMessage(tabId, 'count')).rejects.toThrow('Receiving end does not exist');
  await r.user.navigate(tabId, 'https://news.test/again');
  await expect(r.chrome.tabs.sendMessage(tabId, 'count')).resolves.toEqual({ headlines: 3, asked: 1 });
});

test('a content script message reaches the worker with the tab as sender', async () => {
  const r = createReplica({
    manifest,
    contentScripts: { 'content.js': () => void r.chrome.runtime.sendMessage({ hello: 'from page' }) },
    background: () => {
      r.chrome.runtime.onMessage.addListener((msg, sender) => void seen.push({ msg, url: sender.url, tabId: sender.tab?.id, frameId: sender.frameId }));
    },
  });
  const seen: unknown[] = [];
  await r.worker.start();
  const win = await r.seed.window([{ url: 'https://news.test/' }]);
  expect(seen).toEqual([{ msg: { hello: 'from page' }, url: 'https://news.test/', tabId: win.tabs[0].id, frameId: 0 }]);
});
