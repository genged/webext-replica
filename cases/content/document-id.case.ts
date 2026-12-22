import { defineCase } from '../../harness/case.js';

/**
 * tabs.sendMessage and tabs.connect aimed at one document by its ID: alone, with a frame ID,
 * with another tab's ID, in another letter case, after the document went away, and malformed.
 */
export default defineCase(
  'content/document-id',
  async (chrome, t) => {
    const win = await t.createWindow({ host: 'cs.test' });
    const tabId = win.tabs![0].id!;
    const [other, plain] = await t.createTabs(win.id!, 2, { hosts: ['cs.test', 'plain.test'] });
    await t.wait(300); // content scripts run at document_idle, after load
    const idOf = (id: number) => t.quiet(async () => (await chrome.webNavigation.getAllFrames({ tabId: id }))![0].documentId);
    const documentId = await idOf(tabId);
    const otherId = await idOf(other.id!);
    const plainId = await idOf(plain.id!);
    // Not a small number: Chrome's frame IDs are frame tree node IDs, and a low one is now and
    // then the tab's own main frame (frame 7 answered in one recorder run out of three).
    const NO_FRAME = 987654321;
    // askWorker: the content script that answers asks the worker who it is (sender.tab, documentId).
    const who = (label: string, options: object, to = tabId) =>
      t.attempt(() => chrome.tabs.sendMessage(to, { op: 'askWorker', label }, options as chrome.tabs.MessageSendOptions));
    const send = (value: string, options: object, to = tabId) =>
      t.attempt(() => chrome.tabs.sendMessage(to, { op: 'echo', value }, options as chrome.tabs.MessageSendOptions));
    await send('the document', { documentId });
    // Quietly: normalization names a document ID only in Chrome's own (capital) spelling.
    const lower = documentId.toLowerCase();
    t.record(
      'sent to the document ID in lower case',
      await t.quiet(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value: 'lower case' }, { documentId: lower }).catch((e: Error) => ({ error: e.message }))),
    );
    await send('with frame 0', { documentId, frameId: 0 });
    await send('with a frame that does not exist', { documentId, frameId: NO_FRAME });
    await who("another tab's document", { documentId: otherId });
    await who("another tab's document, frame 0", { documentId: otherId, frameId: 0 });
    await who('that document with its own tab, frame 0', { documentId: otherId, frameId: 0 }, other.id!);
    await who("this tab's document through a tab with no content script", { documentId }, plain.id!);
    await send('a document with no content script', { documentId: plainId }, plain.id!);
    await send('no such tab', { documentId }, 987654321);
    await send('unknown', { documentId: 'ABCDEF0123456789ABCDEF0123456789' });
    await send('zeros', { documentId: '00000000000000000000000000000000' });
    await send('malformed', { documentId: 'invalid' });
    await send('empty', { documentId: '' });
    await send('empty, with a frame that does not exist', { documentId: '', frameId: NO_FRAME });
    await send('a number', { documentId: 1 });

    const use = async (port: ReturnType<typeof t.port>, label: string) => {
      await t.wait(200);
      port.postMessage(label);
      await t.wait(200);
      port.disconnect();
      await t.wait(100);
    };
    const connect = async (label: string, info: object, to = tabId) => {
      let port: chrome.runtime.Port | undefined;
      await t.attempt(() => (port = chrome.tabs.connect(to, { name: 'echo', ...info })));
      if (port) await use(t.port(port, label), label);
    };
    await connect('the document', { documentId });
    await use(t.port(await t.quiet(async () => chrome.tabs.connect(tabId, { name: 'echo', documentId: lower })), 'lower case'), 'lower case');
    await connect('with frame 0', { documentId, frameId: 0 });
    await connect('with a frame that does not exist', { documentId, frameId: NO_FRAME });
    await connect("another tab's document", { documentId: otherId });
    await connect("another tab's document, frame 0", { documentId: otherId, frameId: 0 });
    await connect('empty', { documentId: '' });
    await connect('unknown', { documentId: 'ABCDEF0123456789ABCDEF0123456789' });
    await connect('malformed', { documentId: 'invalid' });
    await connect('a number', { documentId: 1 });

    const log = (id: number) => t.quiet(() => chrome.tabs.sendMessage(id, { op: 'portLog' }));
    t.record("this tab's content script saw", await log(tabId));
    t.record("the other tab's content script saw", await log(other.id!));

    // The document goes away: its ID no longer reaches the tab, the new document's does.
    await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('cs.test', '/next') }));
    await t.waitForLoad(tabId);
    await t.wait(300);
    await send('the previous document', { documentId });
    await send('the new document', { documentId: await idOf(tabId) });
    await connect('the previous document', { documentId });
  },
  { covers: ['runtime.onMessage', 'runtime.onConnect', 'runtime.Port.onMessage', 'runtime.Port.onDisconnect'] },
);
