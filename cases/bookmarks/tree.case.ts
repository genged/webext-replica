import { defineCase } from '../../harness/case.js';

/** chrome.bookmarks in a fresh profile: the tree, create/update/move/remove, search, events. */
export default defineCase('bookmarks/tree', async (chrome, t) => {
  for (const ev of [chrome.bookmarks.onCreated, chrome.bookmarks.onChanged, chrome.bookmarks.onMoved, chrome.bookmarks.onRemoved]) t.listen(ev);
  // The roots' dates change as earlier runs edit them: record the tree's shape.
  const shape = (n: chrome.bookmarks.BookmarkTreeNode): unknown => ({ id: n.id, title: n.title, folderType: (n as any).folderType ?? null, children: n.children?.map(shape) ?? null });
  t.record('tree', (await t.quiet(() => chrome.bookmarks.getTree())).map(shape));
  const folder = await chrome.bookmarks.create({ parentId: '1', title: 'Folder' });
  const a = await chrome.bookmarks.create({ parentId: folder.id, title: 'A', url: t.url('a.test') });
  await chrome.bookmarks.create({ parentId: folder.id, title: 'B', url: t.url('b.test'), index: 0 });
  await chrome.bookmarks.create({ title: 'Loose', url: t.url('loose.test') });
  await chrome.bookmarks.getChildren(folder.id);
  await chrome.bookmarks.get([a.id, folder.id]);
  await chrome.bookmarks.update(a.id, { title: 'A2' });
  await chrome.bookmarks.update(a.id, { url: t.url('a2.test') });
  await chrome.bookmarks.move(a.id, { index: 0 });
  await chrome.bookmarks.move(a.id, { parentId: '1' });
  await chrome.bookmarks.search('a2');
  await chrome.bookmarks.search({ url: t.url('b.test') });
  await chrome.bookmarks.getRecent(2);
  await chrome.bookmarks.getSubTree(folder.id);
  await t.attempt(() => chrome.bookmarks.remove(folder.id));
  await t.attempt(() => chrome.bookmarks.get('999999'));
  await t.attempt(() => chrome.bookmarks.create({ parentId: '999999', title: 'x' }));
  await t.attempt(() => chrome.bookmarks.update('0', { title: 'root' }));
  await t.attempt(() => chrome.bookmarks.remove('1'));
  await t.attempt(() => chrome.bookmarks.update(a.id, { url: 'not a url' }));
  await chrome.bookmarks.removeTree(folder.id);
  await chrome.bookmarks.remove(a.id);
  await t.quiet(async () => {
    for (const n of await chrome.bookmarks.getChildren('2')) await chrome.bookmarks.removeTree(n.id);
  });
}, { covers: ['bookmarks.getTree'] });
