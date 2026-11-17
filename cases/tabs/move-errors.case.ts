import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/move-errors', async (chrome, t) => {
  const win = await t.createWindow();
  const [a] = await t.createTabs(win.id!, 1);
  await t.attempt(() => chrome.tabs.move(a.id!, { index: -2 }));
  await t.attempt(() => chrome.tabs.move(987654321, { index: 0 }));
  await t.attempt(() => chrome.tabs.move(a.id!, { windowId: 987654322, index: 0 }));
  await t.attempt(() => (chrome.tabs.move as any)(a.id!, {}));
});
