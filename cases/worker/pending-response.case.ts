import { defineCase } from '../../harness/case.js';

/**
 * An extension page messages the worker; the worker returns true (promising a response)
 * and then shuts down without answering. What does the page's sendMessage settle to?
 */
export default defineCase(
  'worker/pending-response',
  async (chrome, t) => {
    const before = t.worker().boot.length; // earlier events depend on what ran before
    await t.openPage();
    await chrome.runtime.sendMessage({ op: 'askBack' }); // the page now messages the worker
    await t.wait(300);
    t.record('events this instance received', t.worker().boot.slice(before));
    await chrome.storage.local.get('askBack');
  },
  {
    covers: ['runtime.onMessage'],
    lifecycle: {
      wake: 'tab',
      phases: [
        async (chrome, t) => {
          await t.wait(500);
          await chrome.storage.local.get('askBack');
        },
      ],
    },
  },
);
