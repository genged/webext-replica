import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/remove-active', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b, c] = await t.createTabs(win.id!, 4);
  await t.quiet(() => chrome.tabs.update(b.id!, { active: true }));
  t.listen(chrome.tabs.onRemoved);
  t.listen(chrome.tabs.onActivated);
  t.listen(chrome.tabs.onHighlighted);
  // b is active, middle of the strip: who becomes active?
  await chrome.tabs.remove(b.id!);
  await chrome.tabs.query({ windowId: win.id, active: true });
  // the last tab active, then removed
  const all = await chrome.tabs.query({ windowId: win.id });
  const last = all.sort((x, y) => x.index - y.index)[all.length - 1];
  await chrome.tabs.update(last.id!, { active: true });
  await chrome.tabs.remove(last.id!);
  await chrome.tabs.query({ windowId: win.id, active: true });
  void a; void c;
});
