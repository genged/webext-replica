import { defineCase } from '../../harness/case.js';

/** runtime.onMessageExternal and onConnectExternal: another extension messages and connects. */
export default defineCase('runtime/external', async (chrome, t) => {
  const senderOf = (s: chrome.runtime.MessageSender) => ({ id: s.id === chrome.runtime.id ? 'self' : 'other', url: s.url?.replace(/chrome-extension:\/\/[a-p]{32}/, 'chrome-extension://$other'), origin: s.origin?.replace(/[a-p]{32}/, '$other') ?? null, keys: Object.keys(s).sort() });
  const onMessage = (m: any, s: chrome.runtime.MessageSender, reply: (r: unknown) => void) => {
    t.record('message', { m, sender: senderOf(s) });
    if (m?.answer) reply({ got: m.value });
  };
  chrome.runtime.onMessageExternal.addListener(onMessage);
  t.record('answered', await t.host({ op: 'externalMessage', message: { answer: true, value: 1 } }));
  t.record('unanswered', await t.host({ op: 'externalMessage', message: { answer: false } }));
  chrome.runtime.onMessageExternal.removeListener(onMessage);
  t.record('nobody listening', await t.host({ op: 'externalMessage', message: { answer: true } }));
  const onConnect = (port: chrome.runtime.Port) => {
    t.record('connect', { name: port.name, sender: senderOf(port.sender!) });
    port.onMessage.addListener((m) => port.postMessage({ echo: m }));
  };
  chrome.runtime.onConnectExternal.addListener(onConnect);
  t.record('port', await t.host({ op: 'externalConnect', name: 'ext', messages: [1, 'two'] }));
  chrome.runtime.onConnectExternal.removeListener(onConnect);
  t.record('port, nobody listening', await t.host({ op: 'externalConnect', name: 'ext', messages: [1] }));
}, { covers: ['runtime.onMessageExternal', 'runtime.onConnectExternal'] });
