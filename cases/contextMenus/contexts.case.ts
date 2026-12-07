import { defineCase } from '../../harness/case.js';

const CONTEXTS = ['all', 'page', 'frame', 'selection', 'link', 'editable', 'image', 'video', 'audio', 'launcher', 'browser_action', 'page_action', 'action', 'tab'];

/**
 * Which contexts and types create and update accept in an MV3 extension, one at a time,
 * and what a failed one leaves behind. (Whether a right-click shows them: contextMenus/targets.)
 */
export default defineCase('contextMenus/contexts', async (chrome, t) => {
  const c = chrome as any;
  await t.quiet(() => chrome.contextMenus.removeAll());
  // Errors from create arrive through the callback's runtime.lastError.
  const create = (label: string, props: object) =>
    new Promise<void>((resolve) =>
      c.contextMenus.create(props, () => {
        t.record(label, chrome.runtime.lastError?.message ?? null);
        resolve();
      }),
    );
  for (const ctx of CONTEXTS) await create(`create contexts [${ctx}]`, { id: `c-${ctx}`, title: ctx, contexts: [ctx] });
  await create('create contexts [page, launcher]', { id: 'c-mixed', title: 'mixed', contexts: ['page', 'launcher'] });
  // Which error wins next to a duplicate id, an invalid pattern or a missing parent?
  await create('launcher and a duplicate id', { id: 'c-page', title: 'x', contexts: ['launcher'] });
  await create('launcher and an invalid pattern', { id: 'c-x1', title: 'x', contexts: ['launcher'], documentUrlPatterns: ['nope'] });
  await create('launcher and a missing parent', { id: 'c-x2', title: 'x', contexts: ['launcher'], parentId: 'gone' });
  // Was an item that failed created anyway?
  await t.attempt(() => chrome.contextMenus.remove('c-launcher'));
  await t.attempt(() => chrome.contextMenus.remove('c-mixed'));
  await chrome.contextMenus.removeAll();

  for (const type of ['normal', 'checkbox', 'radio', 'separator']) await create(`create type ${type}`, { id: `t-${type}`, title: type, type });
  await chrome.contextMenus.removeAll();

  chrome.contextMenus.create({ id: 'u', title: 'u' });
  for (const ctx of CONTEXTS) await t.attempt(() => c.contextMenus.update('u', { contexts: [ctx] }));
  await t.attempt(() => c.contextMenus.update('u', { contexts: ['page', 'launcher'], title: 'changed' }));
  await t.attempt(() => c.contextMenus.update('u', { contexts: ['launcher'], parentId: 'gone' }));
  await t.attempt(() => c.contextMenus.update('u', { contexts: ['launcher'], documentUrlPatterns: ['nope'] }));
  await t.attempt(() => c.contextMenus.update('u', { checked: true, contexts: ['launcher'] }));
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.update'] });
