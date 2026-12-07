import { defineCase } from '../../harness/case.js';
import { submenu } from './submenu.js';

/** update's `type`: from each type to the others, with what a click on the item reports, and how a new type joins or splits a run of radio items. */
export default defineCase('contextMenus/update-type', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const m = submenu(chrome, t);
  m.create({ id: 'a', title: 'Apple' });
  await m.update('a', { type: 'checkbox' });
  await m.pick('normal made a checkbox', 'a');
  await m.update('a', { type: 'radio' });
  await m.pick('checked checkbox made a radio', 'a');
  await m.update('a', { type: 'normal' });
  await m.pick('radio made normal', 'a');
  await m.update('a', { type: 'separator' });
  await m.pick('made a separator', 'a');
  await m.update('a', { type: 'normal' });
  await m.pick('separator made normal again', 'a');
  await m.update('a', { type: 'checkbox', checked: true });
  await m.update('a', { type: 'normal' });
  await m.update('a', { type: 'checkbox' });
  await m.pick('checked checkbox made normal, then a checkbox again', 'a');
  // Two checked checkboxes made radio items: one run, two checked?
  m.create({ id: 'b', title: 'Banana', type: 'checkbox', checked: true });
  m.create({ id: 'c', title: 'Cherry', type: 'checkbox', checked: true });
  await m.update('b', { type: 'radio' });
  await m.update('c', { type: 'radio' });
  await m.pick('two checked checkboxes made radio: Cherry', 'c');
  await m.pick('then Banana', 'b');
  // A radio item between two others made normal splits the run.
  m.create({ id: 'd', title: 'Date', type: 'radio' });
  m.create({ id: 'e', title: 'Elder', type: 'radio' });
  await m.update('c', { type: 'normal' });
  await m.pick('run split: Date', 'd');
  await m.pick('then Banana', 'b');
  // And made a radio item again, it joins them.
  await m.update('c', { type: 'radio' });
  await m.pick('run joined: Banana', 'b');
  await m.pick('then Date', 'd');
  // A parent made a separator or a checkbox: its children?
  m.create({ id: 'f', title: 'Fig' });
  m.create({ id: 'g', title: 'Grape', parentId: 'f' });
  await m.pick('a child, under a normal parent', 'f', 'g');
  await m.update('f', { type: 'checkbox' });
  await m.pick('parent made a checkbox: the child', 'f', 'g');
  await m.pick('the parent', 'f');
  await m.update('f', { type: 'separator' });
  await m.pick('parent made a separator: the child', 'f', 'g');
  // What a rejected update has applied: title before a 'launcher' context, and before or after a `checked` error.
  m.create({ id: 'h', title: 'Hazel' });
  await m.update('h', { title: 'Lychee', contexts: ['launcher'] });
  await m.pick('title with a launcher context: Lychee?', 'l');
  await m.update('h', { checked: true, visible: false });
  await m.pick('checked (rejected) with visible false: Lychee?', 'l');
  await m.update('h', { visible: false, enabled: false, contexts: ['page', 'launcher'] });
  await m.pick('visible false with a launcher context: Lychee?', 'l');
  await m.update('h', { visible: true, enabled: true });
  await m.update('h', { type: 'checkbox', checked: true, contexts: ['launcher'] });
  await m.pick('a checked checkbox with a launcher context: Lychee?', 'l');
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.update', 'contextMenus.onClicked'] });
