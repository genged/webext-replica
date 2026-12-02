import { defineCase } from '../../harness/case.js';

/**
 * scripting.executeScript({ injectImmediately }) while a page is loading: slow.test sends the
 * start of the page, then waits before it ends it. The injection starts when the new document
 * commits; the case records whether it resolved before the document finished parsing.
 */
export default defineCase('scripting/inject-immediately', async (chrome, t) => {
  const win = await t.createWindow({ host: 'page.test' });
  const tabId = win.tabs![0].id!;
  let n = 0;
  for (const injectImmediately of [true, false, undefined]) {
    let parsed = false;
    const onParsed = (d: { tabId: number; frameId: number }) => {
      if (d.tabId === tabId && d.frameId === 0) parsed = true;
    };
    chrome.webNavigation.onDOMContentLoaded.addListener(onParsed);
    const injected = new Promise<void>((resolve) => {
      const onCommitted = (d: { tabId: number; frameId: number }) => {
        if (d.tabId !== tabId || d.frameId !== 0) return;
        chrome.webNavigation.onCommitted.removeListener(onCommitted);
        // Quiet: the recording proxy resolves a call only once the world has settled.
        void t.quiet(() => {
          const run = chrome.scripting.executeScript({ target: { tabId }, injectImmediately, func: () => 'ran' });
          return run.then(
            (result) => t.record('injected', { injectImmediately: injectImmediately ?? null, result, beforeDOMContentLoaded: !parsed }),
            (e) => t.record('injection failed', String(e?.message ?? e)),
          );
        }).then(resolve);
      };
      chrome.webNavigation.onCommitted.addListener(onCommitted);
    });
    await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('slow.test', `/${n++}`) }));
    await injected;
    await t.waitForLoad(tabId);
    chrome.webNavigation.onDOMContentLoaded.removeListener(onParsed);
  }
}, { covers: ['scripting.executeScript'], coversOptions: { 'scripting.executeScript': ['injection.injectImmediately'] } });
