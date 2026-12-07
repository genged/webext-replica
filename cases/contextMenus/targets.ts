/**
 * Shared by the contextMenus/targets-* cases: right-clicks on a target with one item, titled
 * 'Zebra replica'. No item of Chrome's own starts with 'z', so 'z' picks the item if the menu
 * shows it. What onClicked got is recorded, with a subframe's frameId (a number Chrome picks)
 * as 'subframe'.
 */
import type { CaseContext, MenuTarget } from '../../harness/case.js';

export const CONTEXTS = ['all', 'page', 'frame', 'selection', 'link', 'editable', 'image', 'video', 'audio', 'browser_action', 'page_action', 'action', 'tab'] as const;

export interface Target {
  label: string;
  on?: MenuTarget;
  link?: string;
}

export function targets(chrome: typeof globalThis.chrome, t: CaseContext) {
  const clicked: unknown[] = [];
  chrome.contextMenus.onClicked.addListener((info, tab) =>
    void clicked.push({ info: { ...info, ...(info.frameId ? { frameId: 'subframe' } : {}) }, tabUrl: tab?.url ?? null }),
  );
  const rightClick = async (label: string, target: Target) => {
    await t.wait(200);
    await t.host({ op: 'contextMenu', keys: ['z', 'Escape'], ...(target.on ? { on: target.on } : {}), ...(target.link ? { link: target.link } : {}) });
    t.record(label, clicked.splice(0));
  };
  return {
    /** For each context, an item with only that context, right-clicked on each target. */
    async each(list: Target[], contexts: readonly string[] = CONTEXTS) {
      for (const ctx of contexts) {
        chrome.contextMenus.create({ id: ctx, title: 'Zebra replica', contexts: [ctx as chrome.contextMenus.ContextType] });
        for (const target of list) await rightClick(`[${ctx}] on ${target.label}`, target);
        await chrome.contextMenus.remove(ctx);
      }
    },
    /** An item with these properties, right-clicked on the target. */
    async item(label: string, props: object, target: Target) {
      chrome.contextMenus.create({ id: 'item', title: 'Zebra replica', ...props } as chrome.contextMenus.CreateProperties);
      await rightClick(`${label}, on ${target.label}`, target);
      await chrome.contextMenus.remove('item');
    },
  };
}
