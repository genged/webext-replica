import { defineCase } from '../../harness/case.js';

/** A page holds an open port to the service worker when the worker stops. */
export default defineCase(
  'worker/open-port',
  async (chrome, t) => {
    await t.openPage();
    await chrome.runtime.sendMessage({ op: 'connectWorker', name: 'silent', messages: ['still here'] });
    await t.wait(300);
    await t.quiet(() => chrome.runtime.sendMessage({ op: 'portLog' })); // clear the page's log
  },
  {
    covers: ['runtime.Port.onDisconnect'],
    lifecycle: {
      wake: 'tab',
      phases: [
        async (chrome, t) => {
          await t.wait(300);
          t.record('the page saw', await t.quiet(() => chrome.runtime.sendMessage({ op: 'portLog' })));
          t.record('the new worker saw', t.worker().ports);
        },
      ],
    },
  },
);
