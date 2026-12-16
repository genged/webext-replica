import { defineCase } from '../../harness/case.js';

/**
 * windows.create with setSelfAsOpener: refused from the service worker; from the extension's
 * page it opens the window as with false (the opener is only the page's window.opener).
 */
export default defineCase('windows/create-opener', async (chrome, t) => {
  await t.attempt(() => chrome.windows.create({ url: t.url('a.test'), setSelfAsOpener: true }));
  await t.attempt(() => chrome.windows.create({ setSelfAsOpener: true }));
  const w = (await chrome.windows.create({ url: t.url('a.test'), setSelfAsOpener: false }))!;
  await t.quiet(() => chrome.windows.remove(w.id!));
  t.listen(chrome.windows.onCreated);
  // Not tabs.onCreated: the recorder makes a gesture from a new tab of its own.
  t.listen(chrome.webNavigation.onCreatedNavigationTarget);
  for (const [label, data] of [
    ['page, true', { url: t.url('b.test'), setSelfAsOpener: true }],
    ['page, false', { url: t.url('b.test'), setSelfAsOpener: false }],
  ] as const) {
    const r = (await t.host({ op: 'gesture', call: 'windows.create', args: [data] })) as { result?: chrome.windows.Window };
    t.record(label, r);
    const id = r.result?.id;
    if (id === undefined) continue;
    await t.waitForLoad(r.result!.tabs![0].id!);
    await chrome.windows.get(id, { populate: true });
    await t.quiet(() => chrome.windows.remove(id));
  }
}, { coversOptions: { 'windows.create': ['createData.setSelfAsOpener'] } });
