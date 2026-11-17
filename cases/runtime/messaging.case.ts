import { defineCase } from '../../harness/case.js';

/** One-time messages from the service worker to an extension page (harness/responder.ts). */
export default defineCase('runtime/messaging', async (chrome, t) => {
  await t.openPage();
  for (const op of ['echo', 'async', 'promise', 'reject', 'throw', 'twice', 'undefined', 'none']) {
    await t.attempt(() => chrome.runtime.sendMessage({ op, value: op }));
  }
  await t.attempt(() => chrome.runtime.sendMessage({ op: 'echo', value: { nested: [1, 'two', null] } }));
  await t.attempt(() => chrome.runtime.sendMessage(undefined as any));
  await t.attempt(() => chrome.runtime.sendMessage(chrome.runtime.id, { op: 'echo', value: 'own id' }));
}, { covers: ['runtime.onMessage'] });
