import { defineCase } from '../../harness/case.js';

export default defineCase('tabs/update-selected', async (chrome, t) => {
  const win = await t.createWindow();
  const [a, b] = await t.createTabs(win.id!, 2);
  t.listen(chrome.tabs.onActivated);
  t.listen(chrome.tabs.onHighlighted);
  t.listen(chrome.tabs.onUpdated);
  // `selected` is the deprecated name of `highlighted`.
  await chrome.tabs.update(a.id!, { selected: true } as any);
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.update(a.id!, { selected: true } as any);
  await chrome.tabs.update(b.id!, { selected: true } as any);
  await chrome.tabs.query({ windowId: win.id });
  // false: on the active tab, and on a tab that is selected but not active.
  await chrome.tabs.update(b.id!, { selected: false } as any);
  await chrome.tabs.update(a.id!, { selected: false } as any);
  await chrome.tabs.query({ windowId: win.id });
  // Together with the names that replaced it.
  await chrome.tabs.update(a.id!, { selected: true, active: false } as any);
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.update(b.id!, { selected: false, active: true } as any);
  await chrome.tabs.query({ windowId: win.id });
  await chrome.tabs.update(a.id!, { selected: false, highlighted: true } as any);
  await chrome.tabs.query({ windowId: win.id });
  // `selected` activates b alone, then `highlighted: false` has no other selected tab to fall back on.
  await t.attempt(() => chrome.tabs.update(b.id!, { selected: true, highlighted: false } as any));
  await chrome.tabs.query({ windowId: win.id });
  await t.attempt(() => chrome.tabs.update(b.id!, { highlighted: false }));
  // With two tabs selected, unselecting the active one.
  await chrome.tabs.update(a.id!, { highlighted: true });
  await t.attempt(() => chrome.tabs.update(a.id!, { highlighted: false }));
  await chrome.tabs.query({ windowId: win.id });
  // With three selected, which one takes over: w was active first, then b, then a.
  const w = win.tabs![0];
  await chrome.tabs.update(w.id!, { active: true });
  await chrome.tabs.update(b.id!, { highlighted: true });
  await chrome.tabs.update(a.id!, { highlighted: true });
  await chrome.tabs.update(a.id!, { highlighted: false });
  await chrome.tabs.query({ windowId: win.id });
  await t.attempt(() => (chrome.tabs.update as any)(a.id!, { selected: 'yes' }));
});
