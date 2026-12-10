import { defineCase } from '../../harness/case.js';

/**
 * tabs.query({ windowType }) in a normal window and in a popup, for each type. Each query names
 * its window: the recorder has other windows open.
 */
export default defineCase('tabs/query-window-type', async (chrome, t) => {
  const win = await t.createWindow({ host: 'normal.test' });
  const popup = await t.quiet(async () => (await chrome.windows.create({ url: t.url('popup.test'), type: 'popup', focused: false }))!);
  await t.waitForLoad(popup.tabs![0].id!);
  const count = (p: Promise<chrome.tabs.Tab[]>) => p.then((r) => r.length);
  for (const windowType of ['normal', 'popup', 'panel', 'app', 'devtools', 'custom-tab'] as const) {
    const type = windowType as chrome.tabs.WindowType;
    t.record(windowType, {
      normal: await count(chrome.tabs.query({ windowId: win.id, windowType: type })),
      popup: await count(chrome.tabs.query({ windowId: popup.id, windowType: type })),
    });
  }
  await t.attempt(() => chrome.tabs.query({ windowId: win.id, windowType: 'bogus' as any }));
});
