import { defineCase } from '../../harness/case.js';

/** tabs.connect to a content script, and a content script connecting to the extension. */
export default defineCase(
  'ports/content-script',
  async (chrome, t) => {
    const win = await t.createWindow({ host: 'cs.test' });
    const tabId = win.tabs![0].id!;
    await t.wait(300); // content scripts run at document_idle
    const echo = t.port(chrome.tabs.connect(tabId, { name: 'echo' }), 'to the content script');
    echo.postMessage('one');
    await t.wait(200);
    echo.disconnect();
    const frame = t.port(chrome.tabs.connect(tabId, { name: 'echo', frameId: 876543210 }), 'to a missing frame');
    await t.wait(300);
    frame.postMessage('x');
    const before = t.worker().ports.length;
    await chrome.tabs.sendMessage(tabId, { op: 'connectWorker', name: 'echo', messages: ['from the page', 'bye'] });
    await t.wait(400);
    t.record('the worker saw', t.worker().ports.slice(before));
    t.record('the content script saw', await t.quiet(() => chrome.tabs.sendMessage(tabId, { op: 'portLog' })));
  },
  { covers: ['runtime.onConnect', 'runtime.Port.onMessage', 'runtime.Port.onDisconnect', 'runtime.connect'] },
);
