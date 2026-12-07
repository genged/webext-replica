import { defineCase } from '../../harness/case.js';
import { submenu } from './submenu.js';

/**
 * Radio items: which one of a run of adjacent radio items is checked after create, update,
 * remove and a click; `checked` set by create and update, on radio, checkbox and normal items.
 */
export default defineCase('contextMenus/radio', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const m = submenu(chrome, t);
  m.create({ id: 'a', title: 'Apple', type: 'radio' });
  m.create({ id: 'b', title: 'Banana', type: 'radio' });
  m.create({ id: 'c', title: 'Cherry', type: 'radio' });
  await m.pick('none created checked: Banana', 'b');
  await m.pick('then Apple', 'a');
  await m.pick('Apple again', 'a');
  m.create({ id: 'd', title: 'Date', type: 'radio', checked: true });
  await m.pick('after a checked Date joined the run: Apple', 'a');
  await m.pick('then Date', 'd');
  // A separator ends a run; a normal item too.
  m.create({ id: 's', type: 'separator' });
  m.create({ id: 'e', title: 'Elder', type: 'radio' });
  m.create({ id: 'f', title: 'Fig', type: 'radio' });
  await m.pick('second run: Fig', 'f');
  await m.pick('first run unchanged: Date', 'd');
  m.create({ id: 'g', title: 'Grape', type: 'normal' });
  m.create({ id: 'h', title: 'Hazel', type: 'radio' });
  await m.pick('radio after a normal item: Hazel', 'h');
  await m.pick('a normal item: Grape', 'g');
  // update checked on radio items.
  await m.update('b', { checked: true });
  await m.pick('updated Banana checked: Banana', 'b');
  await m.pick('then Apple', 'a');
  await m.update('a', { checked: false });
  await m.pick('updated Apple unchecked: Cherry', 'c');
  await m.pick('then Apple', 'a');
  await m.update('a', { checked: false });
  await m.pick('updated Apple unchecked again: Apple', 'a');
  // Removing the checked item.
  await m.update('c', { checked: true });
  await chrome.contextMenus.remove('c');
  await m.pick('removed the checked Cherry: Apple', 'a');
  // checked on checkbox and normal items.
  m.create({ id: 'i', title: 'Iris', type: 'checkbox', checked: true });
  await m.update('i', { checked: false });
  await m.pick('checkbox updated unchecked: Iris', 'i');
  await m.pick('Iris again', 'i');
  await m.update('i', { checked: true, title: 'Ivy' });
  await m.pick('checkbox updated checked and renamed: Ivy', 'i');
  // A normal item with `checked`: create accepts it, update rejects it. Is it kept?
  await new Promise<void>((resolve) =>
    (chrome as any).contextMenus.create({ id: 'j', parentId: 'zebra', title: 'Juniper', checked: true }, () => {
      t.record('create a normal item checked', chrome.runtime.lastError?.message ?? null);
      resolve();
    }),
  );
  await m.pick('normal item created checked: Juniper', 'j');
  await m.update('j', { type: 'checkbox' });
  await m.pick('then made a checkbox: Juniper', 'j');
  m.create({ id: 'k', title: 'Kale' });
  await m.update('k', { title: 'Lime', checked: true });
  await m.pick('normal item renamed and checked (rejected): Lime?', 'l');
  await m.update('k', { type: 'checkbox' });
  await m.pick('then made a checkbox (the rejected update kept its title): Lime', 'l');
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.update', 'contextMenus.onClicked'] });
