import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/update-url', async (chrome, t) => {
  const win = await t.createWindow();
  const [a] = await t.createTabs(win.id!, 1);
  await chrome.tabs.update(a.id!, { url: t.url('next.test', '/page') });
  await t.quiet(async () => {
    for (let i = 0; i < 100; i++) {
      const tab = await chrome.tabs.get(a.id!);
      if (tab.status === 'complete') break;
      await t.settle();
    }
  });
  await chrome.tabs.get(a.id!);
});
