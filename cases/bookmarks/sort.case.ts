import { defineCase } from '../../harness/case.js';

/** bookmarks.onChildrenReordered when the user sorts a folder in the bookmark manager. */
export default defineCase('bookmarks/sort', async (chrome, t) => {
  const folder = await t.quiet(() => chrome.bookmarks.create({ parentId: '1', title: 'Sort me' }));
  const names: Record<string, string> = {};
  await t.quiet(async () => {
    for (const [title, url] of [['banana', t.url('b.test')], ['Apple', t.url('a.test')], ['zeta folder', undefined], ['cherry', t.url('c.test')], ['Alpha folder', undefined], ['apple', t.url('a2.test')]] as const) {
      const n = await chrome.bookmarks.create({ parentId: folder.id, title, url });
      names[n.id] = title;
    }
  });
  t.listen(chrome.bookmarks.onChildrenReordered);
  await t.host({ op: 'sortBookmarks', folderId: folder.id });
  const kids = await t.quiet(() => chrome.bookmarks.getChildren(folder.id));
  t.record('order', kids.map((k) => k.title));
  await t.quiet(() => chrome.bookmarks.removeTree(folder.id));
});
