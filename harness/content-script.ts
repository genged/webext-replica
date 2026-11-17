/**
 * The recorder extension's content script (manifest: http://cs.test/*), shared with the
 * fake. It answers tabs.sendMessage the way harness/responder.ts answers runtime messages,
 * and can message the service worker on request.
 */
export function installContentScript(c: typeof chrome) {
  c.runtime.onMessage.addListener((msg: any, sender, sendResponse) => {
    const seen = {
      id: sender.id === c.runtime.id ? '$self' : sender.id,
      url: sender.url ?? null,
      origin: sender.origin ?? null,
      hasTab: 'tab' in sender,
      frameId: sender.frameId ?? null,
      documentId: sender.documentId ?? null,
    };
    switch (msg?.op) {
      case 'echo':
        sendResponse({ echo: msg.value, sender: seen });
        return;
      case 'async':
        setTimeout(() => sendResponse({ late: msg.value }), 10);
        return true;
      case 'throw':
        throw new Error('content script threw');
      case 'askWorker':
        // Message the extension from the content script; return what came back.
        c.runtime.sendMessage({ op: 'whoami' }).then(sendResponse, (e: Error) => sendResponse({ error: e.message }));
        return true;
      default:
        return;
    }
  });
}
