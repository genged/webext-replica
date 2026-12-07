import { defineCase } from '../../harness/case.js';
import { submenu } from './submenu.js';

/** update's `parentId`: moving an item and its children, moves into a descendant or itself, and to a parent that doesn't exist. */
export default defineCase('contextMenus/update-parent', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const m = submenu(chrome, t);
  m.create({ id: 'a', title: 'Apple' });
  m.create({ id: 'b', title: 'Banana' });
  m.create({ id: 'c', title: 'Cherry', parentId: 'b' });
  m.create({ id: 'd', title: 'Date', parentId: 'c' });
  await m.pick('Date, two levels down', 'b', 'c', 'd');
  await m.update('c', { parentId: 'a' });
  await m.pick('Cherry moved under Apple: Date', 'a', 'c', 'd');
  await m.pick('Banana has no children now', 'b');
  // Into its own subtree, or itself.
  await m.update('a', { parentId: 'd' });
  await m.update('a', { parentId: 'c' });
  await m.update('a', { parentId: 'a' });
  await m.pick('Apple still where it was: Date', 'a', 'c', 'd');
  // A parent that doesn't exist, with a title: is the title applied?
  await m.update('b', { parentId: 'nope', title: 'Kumquat' });
  await m.pick('after a failed move with a title: Kumquat?', 'k');
  await m.update('b', { title: 'Banana' });
  await m.update('a', { parentId: 'a', title: 'Lemon' });
  await m.pick('after a move into itself with a title: Lemon?', 'l', 'c', 'd');
  await m.update('a', { title: 'Apple' });
  // Moved by number, and by the same parent it has.
  await m.update('d', { parentId: 'zebra' });
  await m.pick('Date moved up to the top submenu', 'd');
  await m.update('d', { parentId: 'zebra', title: 'Damson' });
  await m.pick('moved to the parent it has, renamed', 'd');
  // Moved to the end of the new parent's list: radio runs.
  m.create({ id: 'r1', title: 'Rose', type: 'radio', parentId: 'b' });
  m.create({ id: 'r2', title: 'Sage', type: 'radio', parentId: 'a' });
  await m.update('r2', { parentId: 'b' });
  await m.pick('a radio moved next to another: Rose', 'b', 'r');
  // Removing a moved item's old parent leaves it; its new one removes it.
  await chrome.contextMenus.remove('a');
  await t.attempt(() => chrome.contextMenus.remove('c'));
  await t.attempt(() => chrome.contextMenus.remove('d'));
  await chrome.contextMenus.remove('b');
  await t.attempt(() => chrome.contextMenus.remove('r2'));
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.update', 'contextMenus.onClicked', 'contextMenus.remove'] });
