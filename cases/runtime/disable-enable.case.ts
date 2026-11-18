import { defineCase } from '../../harness/case.js';

/** Disabling and enabling the extension: what the new worker instance gets and which state survives. */
export default defineCase('runtime/disable-enable', async (chrome, t) => {
  await t.quiet(async () => {
    await chrome.storage.local.set({ kept: 1 });
    await chrome.storage.session.set({ session: 1 });
    await chrome.alarms.create('a1', { delayInMinutes: 30 });
    await chrome.declarativeNetRequest.updateSessionRules({ addRules: [{ id: 77, action: { type: 'block' as any }, condition: { urlFilter: '||reload.test' } }] });
  });
  t.worker().state.marker = 'before';
}, {
  lifecycle: {
    wake: 'disableEnable',
    phases: [
      async (chrome, t) => {
        t.record('boot', t.worker().boot);
        t.record('installed', await t.installed());
        t.record('worker state', t.worker().state);
        await chrome.storage.local.get('kept');
        await chrome.storage.session.get(null);
        await chrome.alarms.getAll();
        await chrome.declarativeNetRequest.getSessionRules();
        await t.quiet(async () => {
          await chrome.storage.local.remove('kept');
          await chrome.alarms.clearAll();
          await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [77] });
        });
      },
    ],
  },
  covers: ['runtime.onEnabled', 'runtime.onExtensionLoaded'],
});
