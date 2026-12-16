import { defineCase } from '../../harness/case.js';
import { leaveState, readState } from './install-state.js';

/**
 * The extension reloads itself (runtime.reload) with no update waiting: what the new worker
 * gets, which state survives, and whether requestUpdateCheck's throttle does.
 */
export default defineCase(
  'runtime/reload',
  async (chrome, t) => {
    await leaveState(chrome, t);
    await chrome.runtime.requestUpdateCheck();
  },
  {
    extension: 'packed',
    lifecycle: {
      wake: 'reload',
      phases: [
        async (chrome, t) => {
          await readState(chrome, t);
          await chrome.runtime.requestUpdateCheck();
        },
      ],
    },
    covers: ['runtime.reload'],
  },
);
