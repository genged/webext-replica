import { defineCase } from '../../harness/case.js';

/** windowTypes in windows.get, getCurrent and getLastFocused, with a popup window focused. */
export default defineCase('windows/window-types', async (chrome, t) => {
  const normal = await t.createWindow();
  const popup = (await chrome.windows.create({ url: t.url('popup.test'), type: 'popup' }))!;
  await t.waitForLoad(popup.tabs![0].id!);
  const filters = [['normal'], ['popup'], ['normal', 'popup'], ['app', 'devtools', 'panel'], []] as chrome.windows.QueryOptions['windowTypes'][];
  for (const windowTypes of filters) {
    await t.attempt(() => chrome.windows.get(popup.id!, { windowTypes }));
    await t.attempt(() => chrome.windows.get(normal.id!, { windowTypes }));
    await t.attempt(() => chrome.windows.getCurrent({ windowTypes }));
    await t.attempt(() => chrome.windows.getLastFocused({ windowTypes }));
    await t.attempt(() => chrome.windows.getAll({ windowTypes }));
  }
  await t.attempt(() => chrome.windows.getCurrent({ windowTypes: ['popup'], populate: true }));
  await t.attempt(() => chrome.windows.getLastFocused({ windowTypes: ['popup'], populate: true }));
  // Every type at once ('custom-tab' is Android's, and not in @types/chrome).
  const all = ['app', 'custom-tab', 'devtools', 'normal', 'panel', 'popup'] as chrome.windows.QueryOptions['windowTypes'];
  await t.attempt(() => chrome.windows.getAll({ windowTypes: ['custom-tab' as any] }));
  await t.attempt(() => chrome.windows.get(popup.id!, { windowTypes: all }));
  await t.attempt(() => chrome.windows.getCurrent({ windowTypes: all }));
  await t.attempt(() => chrome.windows.getLastFocused({ windowTypes: all }));
  // With the normal window focused.
  await chrome.windows.update(normal.id!, { focused: true });
  await t.settle();
  await t.attempt(() => chrome.windows.getCurrent({ windowTypes: ['popup'] }));
  await t.attempt(() => chrome.windows.getLastFocused({ windowTypes: ['popup'] }));
  await t.attempt(() => chrome.windows.getLastFocused({ windowTypes: ['normal'] }));
});
