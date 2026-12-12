import { defineCase } from '../../harness/case.js';

/**
 * Which documents a script registered with scripting.registerContentScripts runs in, and when:
 * excludeMatches, css without js, world and runAt, seen through the messages content.js answers.
 */
export default defineCase('scripting/register-injects', async (chrome, t) => {
  const js = ['content.js'];
  await t.quiet(() => chrome.scripting.unregisterContentScripts());
  const win = await t.createWindow({ host: 'page.test' });
  const tabId = win.tabs![0].id!;
  const visit = async (host: string, path: string) => {
    await t.quiet(() => chrome.tabs.update(tabId, { url: t.url(host, path) }));
    await t.waitForLoad(tabId);
    await t.wait(400);
    await t.attempt(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: `${host}${path}` }));
  };

  await chrome.scripting.registerContentScripts([{ id: 'ex', matches: ['http://inj.test/*'], excludeMatches: ['http://inj.test/no*', 'http://other.test/*'], js }]);
  for (const path of ['/yes', '/no', '/nothing', '/yes?no']) await visit('inj.test', path);
  await chrome.scripting.unregisterContentScripts();

  await chrome.scripting.registerContentScripts([{ id: 'css', matches: ['http://inj.test/*'], css: ['style.css'] }]);
  await visit('inj.test', '/css');
  await chrome.scripting.unregisterContentScripts();

  // content.js listens to chrome.runtime.onMessage: the page's own world has no such thing.
  for (const world of ['MAIN', 'ISOLATED'] as const) {
    await chrome.scripting.registerContentScripts([{ id: 'world', matches: ['http://inj.test/*'], js, world }]);
    await visit('inj.test', `/${world}`);
    await chrome.scripting.unregisterContentScripts();
  }

  // A port in a pattern: these pages are on port 80.
  for (const port of [80, 81]) {
    await chrome.scripting.registerContentScripts([{ id: 'port', matches: [`http://inj.test:${port}/*`], js }]);
    await visit('inj.test', `/port-${port}`);
    await chrome.scripting.unregisterContentScripts();
  }

  // slow.test commits at once and takes a second to finish parsing. Ask from the commit on,
  // but stop well before the second is over: only a script that doesn't wait for the parser answers.
  for (const runAt of ['document_start', 'document_end', 'document_idle'] as const) {
    await chrome.scripting.registerContentScripts([{ id: 'when', matches: ['http://slow.test/*'], js, runAt }]);
    let parsed = false;
    const onParsed = (d: { tabId: number; frameId: number }) => {
      if (d.tabId === tabId && d.frameId === 0) parsed = true;
    };
    chrome.webNavigation.onDOMContentLoaded.addListener(onParsed);
    const whileParsing = new Promise<boolean>((resolve) => {
      const onCommitted = (d: { tabId: number; frameId: number }) => {
        if (d.tabId !== tabId || d.frameId !== 0) return;
        chrome.webNavigation.onCommitted.removeListener(onCommitted);
        const committed = t.now();
        void (async () => {
          while (!parsed && t.now() - committed < 500) {
            if (await t.quiet(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: runAt }).catch(() => null))) return resolve(true);
          }
          resolve(false);
        })();
      };
      chrome.webNavigation.onCommitted.addListener(onCommitted);
    });
    await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('slow.test', `/${runAt}`) }));
    t.record('answered while the page was parsing', { runAt, answered: await whileParsing });
    await t.waitForLoad(tabId);
    await t.wait(400);
    await t.attempt(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: `${runAt}, loaded` }));
    chrome.webNavigation.onDOMContentLoaded.removeListener(onParsed);
    await chrome.scripting.unregisterContentScripts();
  }
});
