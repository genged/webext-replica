/**
 * The far end of runtime.connect / tabs.connect cases, installed in the recorder's
 * extension page, service worker and content script (and in the same contexts in the
 * fake). What it does depends on the port's name; everything it sees goes into `log`,
 * which the case reads back afterwards.
 */
export type PortLog = Array<Record<string, unknown>>;

export function installPortResponder(c: typeof chrome, who: string, log: PortLog) {
  const senderOf = (s: chrome.runtime.MessageSender | undefined) =>
    s && {
      id: s.id === c.runtime.id ? '$self' : s.id,
      url: s.url ?? null,
      origin: s.origin ?? null,
      tabId: s.tab ? s.tab.id : null,
      frameId: s.frameId ?? null,
      documentId: s.documentId ?? null,
    };
  c.runtime.onConnect.addListener((port) => {
    log.push({ who, event: 'onConnect', name: port.name, sender: senderOf(port.sender) ?? null });
    port.onDisconnect.addListener(() => {
      log.push({ who, event: 'onDisconnect', name: port.name, lastError: c.runtime.lastError?.message ?? null });
      if (port.name === 'afterDisconnect') {
        try {
          port.postMessage('too late');
          log.push({ who, event: 'postMessage after disconnect', ok: true });
        } catch (e) {
          log.push({ who, event: 'postMessage after disconnect', error: (e as Error).message });
        }
      }
    });
    port.onMessage.addListener((msg: any) => {
      log.push({ who, event: 'onMessage', name: port.name, msg });
      if (port.name === 'echo' || port.name === 'afterDisconnect') {
        if (msg === 'bye') port.disconnect();
        else port.postMessage({ echo: msg });
      }
    });
    if (port.name === 'hangup') port.disconnect();
    if (port.name === 'twice') {
      port.postMessage(1);
      port.postMessage(2);
    }
  });
}

/** An extension page or content script opening a port to the extension and echoing the replies into `log`. */
export function connectFromHere(c: typeof chrome, who: string, log: PortLog, name: string, messages: unknown[]) {
  const port = c.runtime.connect({ name });
  log.push({ who, event: 'connected', name: port.name });
  port.onMessage.addListener((msg) => log.push({ who, event: 'reply', msg }));
  port.onDisconnect.addListener(() => log.push({ who, event: 'their end disconnected', lastError: c.runtime.lastError?.message ?? null }));
  for (const m of messages) port.postMessage(m);
}
