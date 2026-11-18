import { defineCase } from '../../harness/case.js';

/** chrome.sidePanel options and behavior (open() needs a user gesture). */
export default defineCase('sidePanel/options', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow();
  const tabId = win.tabs![0].id!;
  await chrome.sidePanel.getOptions({});
  await chrome.sidePanel.getOptions({ tabId });
  await chrome.sidePanel.setOptions({ tabId, path: 'page.html', enabled: true });
  await chrome.sidePanel.getOptions({ tabId });
  await chrome.sidePanel.setOptions({ enabled: false });
  await chrome.sidePanel.getOptions({});
  await chrome.sidePanel.getOptions({ tabId });
  await chrome.sidePanel.setOptions({ enabled: true, path: 'panel.html' });
  await chrome.sidePanel.getPanelBehavior();
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  await chrome.sidePanel.getPanelBehavior();
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  await t.attempt(() => chrome.sidePanel.open({ windowId: win.id! }));
  await t.attempt(() => c.sidePanel.getLayout());
  await t.attempt(() => chrome.sidePanel.setOptions({ tabId: 987654321, enabled: true }));
  await t.attempt(() => chrome.sidePanel.setOptions({ path: 'missing.html' }));
  await t.quiet(() => chrome.sidePanel.setOptions({ path: 'panel.html', enabled: true })); // global state outlives the case
});
