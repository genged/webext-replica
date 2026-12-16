import { defineCase } from '../../harness/case.js';
import { leaveState, readState } from './install-state.js';

/**
 * The browser quits and starts again on the same profile: the installed extension's new worker
 * gets runtime.onStartup and no onInstalled, and session state is gone. requestUpdateCheck's
 * throttle starts over.
 */
export default defineCase(
  'runtime/startup',
  async (chrome, t) => {
    t.record('installed', await t.installed());
    await leaveState(chrome, t);
    // With nothing newer on the update server: no_update, then throttled.
    await chrome.runtime.requestUpdateCheck();
    await chrome.runtime.requestUpdateCheck();
  },
  {
    extension: 'packed',
    lifecycle: {
      wake: 'restart',
      phases: [
        async (chrome, t) => {
          await readState(chrome, t);
          await chrome.runtime.requestUpdateCheck();
        },
      ],
    },
    covers: ['runtime.onStartup', 'runtime.onInstalled'],
  },
);
