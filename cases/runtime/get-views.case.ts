import { defineCase } from '../../harness/case.js';

/**
 * extension.getViews' fetchProperties, asked from an extension page in a tab (the worker has
 * no getViews: runtime/page-only): type, tabId and windowId, each matching and not matching.
 * Then again with a popup open.
 */
export default defineCase('runtime/get-views', async (chrome, t) => {
  const other = await t.createWindow({ host: 'other.test' });
  const otherTab = other.tabs![0].id!;
  const tab = await t.openPage();
  const names = new Map<unknown, string>([
    [tab.id, '$pageTab'],
    [tab.windowId, '$pageWindow'],
    [otherTab, '$otherTab'],
    [other.id, '$otherWindow'],
    [tab.id! + 1000, '$noTab'],
    [tab.windowId + 1000, '$noWindow'],
  ]);
  const named = (filter: Record<string, unknown> | null) => filter && Object.fromEntries(Object.entries(filter).map(([k, v]) => [k, names.get(v) ?? v]));
  const filters: Array<Record<string, unknown> | null> = [
    null, // no argument
    {},
    { type: 'tab' },
    { type: 'popup' },
    { type: 'nope' },
    { tabId: tab.id },
    { tabId: otherTab },
    { tabId: tab.id! + 1000 },
    { tabId: -1 },
    { windowId: tab.windowId },
    { windowId: other.id },
    { windowId: tab.windowId + 1000 },
    { windowId: -1 },
    { windowId: -2 }, // WINDOW_ID_CURRENT
    { type: 'tab', tabId: tab.id, windowId: tab.windowId },
    { type: 'popup', tabId: tab.id },
    { type: 'tab', tabId: otherTab },
    { type: 'tab', windowId: other.id },
    { tabId: tab.id, windowId: other.id },
    { tabId: '1' },
    { tab: 1 },
  ];
  const ask = async (label: string) => {
    const answers = (await t.quiet(() => chrome.runtime.sendMessage({ op: 'getViews', filters }))) as unknown[];
    t.record(label, filters.map((f, i) => ({ filter: named(f), views: answers[i] })));
  };
  await ask('one page in a tab');
  await chrome.action.setPopup({ popup: 'options.html' });
  await chrome.action.openPopup();
  await t.wait(500);
  await ask('with a popup open');
  await chrome.action.setPopup({ popup: '' });
}, { covers: ['extension.getViews'], coversOptions: { 'extension.getViews': ['fetchProperties', 'fetchProperties.tabId', 'fetchProperties.type', 'fetchProperties.type=popup', 'fetchProperties.type=tab', 'fetchProperties.windowId'] } });
