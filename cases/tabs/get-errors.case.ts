import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/get-errors', async (chrome, t) => {
  const win = await t.createWindow();
  await chrome.tabs.get(win.tabs![0].id!);
  await t.attempt(() => chrome.tabs.get(987654321));
  await t.attempt(() => chrome.tabs.remove(987654321));
  await t.attempt(() => chrome.tabs.update(987654321, { active: true }));
  await t.attempt(() => (chrome.tabs.get as any)('nope'));
});
