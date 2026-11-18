import { defineCase } from '../../harness/case.js';

/** userScripts.execute, and user scripts messaging the extension (configureWorld({ messaging: true })). */
export default defineCase('userScripts/execute', async (chrome, t) => {
  const us = (chrome as any).userScripts as typeof chrome.userScripts;
  const win = await t.createWindow({ host: 'us.test' });
  const tabId = win.tabs![0].id!;
  await us.execute({ target: { tabId }, js: [{ code: '1 + 1' }] });
  await us.execute({ target: { tabId }, js: [{ code: 'Promise.resolve(41).then((x) => x + 1)' }] });
  await us.execute({ target: { tabId }, js: [{ code: 'typeof chrome.runtime' }, { code: '"second"' }] });
  await us.execute({ target: { tabId }, world: 'MAIN' as any, js: [{ code: 'typeof chrome' }] });
  await t.attempt(() => us.execute({ target: { tabId }, js: [{ code: 'throw new Error("boom")' }] }));
  await t.attempt(() => us.execute({ target: { tabId: 987654321 }, js: [{ code: '1' }] }));
  await t.attempt(() => us.execute({ target: { tabId }, js: [] as any }));
  await us.configureWorld({ messaging: true });
  // A world's configuration is fixed when the world is created: message from a new document.
  const fresh = await t.quiet(() => chrome.tabs.create({ windowId: win.id, url: t.url('us2.test'), active: false }));
  await t.waitForLoad(fresh.id!);
  const sender = (s: chrome.runtime.MessageSender) => ({ keys: Object.keys(s).sort(), tab: !!s.tab, url: s.url, frameId: s.frameId ?? null, userScriptWorldId: (s as any).userScriptWorldId ?? null });
  const onMessage = (m: unknown, s: chrome.runtime.MessageSender, reply: (r: unknown) => void) => {
    t.record('user script message', { m, sender: sender(s) });
    reply({ back: m });
  };
  (chrome.runtime as any).onUserScriptMessage.addListener(onMessage);
  await us.execute({ target: { tabId: fresh.id! }, js: [{ code: 'chrome.runtime.sendMessage({ from: "user script" })' }] });
  (chrome.runtime as any).onUserScriptMessage.removeListener(onMessage);
  const onConnect = (port: chrome.runtime.Port) => {
    t.record('user script port', { name: port.name, sender: sender(port.sender!) });
    port.onMessage.addListener((m) => t.record('port message', m));
  };
  (chrome.runtime as any).onUserScriptConnect.addListener(onConnect);
  await us.execute({ target: { tabId: fresh.id! }, js: [{ code: 'chrome.runtime.connect({ name: "us" }).postMessage("hi"); "posted"' }] });
  await t.wait(300);
  (chrome.runtime as any).onUserScriptConnect.removeListener(onConnect);
  await t.quiet(() => us.resetWorldConfiguration());
}, { userScripts: true, covers: ['runtime.onUserScriptMessage', 'runtime.onUserScriptConnect'] });
