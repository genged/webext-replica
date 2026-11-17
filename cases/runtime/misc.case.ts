import { defineCase } from '../../harness/case.js';

/** The smaller runtime functions. */
export default defineCase('runtime/misc', async (chrome, t) => {
  const c = chrome as any;
  await t.attempt(() => c.runtime.getVersion());
  await chrome.runtime.setUninstallURL('https://bye.test/');
  await chrome.runtime.setUninstallURL('');
  await t.attempt(() => chrome.runtime.setUninstallURL('ftp://nope.test/'));
  // The first answer depends on earlier checks (no_update, then throttled): record the second.
  await t.quiet(() => chrome.runtime.requestUpdateCheck().catch(() => undefined));
  await t.attempt(() => chrome.runtime.requestUpdateCheck());
  await t.attempt(() => chrome.runtime.getBackgroundPage());
  await t.attempt(() => chrome.runtime.restart());
  await t.attempt(() => chrome.runtime.restartAfterDelay(10));
  await t.attempt(() => chrome.runtime.sendNativeMessage('com.example.none', { hi: 1 }));
  const native = t.port(chrome.runtime.connectNative('com.example.none'), 'native');
  await t.wait(500);
  void native;
  const contexts = await t.quiet(() => chrome.runtime.getContexts({}));
  t.record('contexts', contexts.map((x) => ({ ...x, documentUrl: x.documentUrl?.replace(chrome.runtime.id, '$ext') })).sort((x, y) => String(x.contextType).localeCompare(String(y.contextType))));
  await chrome.runtime.getContexts({ contextTypes: ['TAB' as any] });
  // In a window of our own: Chrome may reuse a blank tab, and closing the recorder's only
  // window would close the browser.
  const win = await t.createWindow();
  t.listen(chrome.tabs.onCreated);
  await chrome.runtime.openOptionsPage();
  await t.wait(500);
  const tabs = await t.quiet(() => chrome.tabs.query({ url: chrome.runtime.getURL('options.html') }));
  t.record('options tabs', tabs.map((x) => ({ inOurWindow: x.windowId === win.id, index: x.index, active: x.active })));
  await chrome.runtime.openOptionsPage(); // already open: focuses it instead of opening another
  await t.wait(300);
  t.record('after a second call', (await t.quiet(() => chrome.tabs.query({ url: chrome.runtime.getURL('options.html') }))).length);
  for (const tab of tabs) if (tab.windowId === win.id) await t.quiet(() => chrome.tabs.remove(tab.id!));
}, { covers: ['runtime.getContexts', 'runtime.connectNative'] });
