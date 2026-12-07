/**
 * Shared by contextMenus cases that click items in a submenu: everything sits under one
 * top-level item, 'Zebra replica', so Chrome shows it alone and 'z' opens its submenu; then
 * a letter picks the item (or opens the submenu) whose title starts with it. What onClicked
 * got is recorded: the item, its parent, and wasChecked/checked.
 */
import type { CaseContext } from '../../harness/case.js';

export function submenu(chrome: typeof globalThis.chrome, t: CaseContext) {
  const clicked: unknown[] = [];
  chrome.contextMenus.onClicked.addListener((info) => {
    const { menuItemId, parentMenuItemId, wasChecked, checked } = info;
    clicked.push({ menuItemId, parentMenuItemId: parentMenuItemId ?? null, wasChecked: wasChecked ?? null, checked: checked ?? null });
  });
  chrome.contextMenus.create({ id: 'zebra', title: 'Zebra replica' });
  return {
    /** Right-click, 'z', then `keys` (letters, one per submenu level). */
    async pick(label: string, ...keys: string[]) {
      await t.wait(200);
      await t.host({ op: 'contextMenu', keys: ['z', ...keys, 'Escape'] });
      t.record(label, clicked.splice(0));
    },
    create: (props: object) => chrome.contextMenus.create({ parentId: 'zebra', ...props } as chrome.contextMenus.CreateProperties),
    update: (id: string, props: object) => t.attempt(() => chrome.contextMenus.update(id, props as Parameters<typeof chrome.contextMenus.update>[1])),
  };
}

export type Item = [id: string, title: string, props?: object];

/**
 * Scenarios side by side: each call makes a new submenu under 'Zebra replica', titled with
 * the next letter, holding these items (ids prefixed with the scenario's). A click changes
 * the state it reveals, so a case builds one scenario per item it asks about.
 */
export function scenarios(m: ReturnType<typeof submenu>) {
  const letters = 'abcdefghijklmnopqrstuvwxy';
  let n = 0;
  return (items: Item[]) => {
    const key = letters[n++];
    const id = `s${n}`;
    m.create({ id, title: `${key.toUpperCase()}${n}` });
    for (const [itemId, title, props] of items) m.create({ id: `${id}-${itemId}`, title, parentId: id, ...props });
    return { id, key, at: (itemId: string) => `${id}-${itemId}` };
  };
}
