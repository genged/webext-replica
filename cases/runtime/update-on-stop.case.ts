import { defineCase } from '../../harness/case.js';
import { findUpdate, leaveState, readState } from './install-state.js';

/** An update found while the extension ran, and never applied: its worker stops, and an event wakes it. */
export default defineCase(
  'runtime/update-on-stop',
  async (chrome, t) => {
    t.listen(chrome.runtime.onUpdateAvailable);
    await leaveState(chrome, t);
    await findUpdate(chrome, t, '0.2.0');
  },
  {
    extension: 'packed',
    lifecycle: { wake: 'tab', phases: [readState] },
    covers: ['runtime.onUpdateAvailable'],
  },
);
