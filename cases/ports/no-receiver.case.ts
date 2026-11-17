import { defineCase } from '../../harness/case.js';

/** runtime.connect with nobody listening, and tabs.connect to tabs without a content script. */
export default defineCase(
  'ports/no-receiver',
  async (chrome, t) => {
    const nobody = t.port(chrome.runtime.connect({ name: 'nobody' }), 'nobody');
    await t.wait(300);
    nobody.postMessage('anyone?');
    const win = await t.createWindow({ host: 'plain.test' });
    const plain = t.port(chrome.tabs.connect(win.tabs![0].id!, { name: 'plain' }), 'plain tab');
    await t.wait(300);
    plain.postMessage('anyone?');
    const missing = t.port(chrome.tabs.connect(987654321, { name: 'missing' }), 'missing tab');
    await t.wait(300);
    missing.postMessage('anyone?');
    await t.attempt(() => (chrome.runtime.connect as any)(5));
    await t.attempt(() => (chrome.runtime.connect as any)({ name: 5 }));
    await t.attempt(() => (chrome.tabs.connect as any)('x'));
  },
  { covers: ['runtime.Port.onDisconnect'] },
);
