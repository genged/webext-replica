import { defineCase } from '../../harness/case.js';

/** An extension page opens a port to the extension: the service worker's top-level onConnect answers. */
export default defineCase(
  'ports/page-to-worker',
  async (chrome, t) => {
    await t.openPage();
    const before = t.worker().ports.length;
    await chrome.runtime.sendMessage({ op: 'connectWorker', name: 'echo', messages: ['a', { b: 2 }, 'bye'] });
    await t.wait(400);
    t.record('the worker saw', t.worker().ports.slice(before));
    t.record('the page saw', await t.quiet(() => chrome.runtime.sendMessage({ op: 'portLog' })));
  },
  { covers: ['runtime.connect', 'runtime.onConnect', 'runtime.Port.postMessage', 'runtime.Port.disconnect', 'runtime.Port.onMessage', 'runtime.Port.onDisconnect'] },
);
