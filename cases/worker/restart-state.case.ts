import { defineCase } from '../../harness/case.js';

/**
 * What survives a service worker restart: storage and alarms do, module state and
 * listeners registered after startup don't. The restart is woken by a new tab, which
 * reaches the new instance's top-level tabs.onCreated listener; onStartup does not fire.
 */
export default defineCase(
  'worker/restart-state',
  async (chrome, t) => {
    t.worker().state.mark = 'set before the restart';
    await chrome.storage.session.set({ session: 1 });
    await chrome.storage.local.set({ local: 1 });
    await chrome.alarms.create('keep', { delayInMinutes: 10 });
    // Registered after startup, not at top level: Chrome won't restore it.
    chrome.runtime.onMessage.addListener(() => undefined);
  },
  {
    lifecycle: {
      wake: 'tab',
      phases: [
        async (chrome, t) => {
          t.record('state on the new instance', t.worker().state);
          t.record('boot events of the new instance', t.worker().boot);
          await chrome.storage.session.get(null);
          await chrome.storage.local.get(null);
          await chrome.alarms.get('keep');
          await chrome.alarms.clearAll();
        },
      ],
    },
  },
);
