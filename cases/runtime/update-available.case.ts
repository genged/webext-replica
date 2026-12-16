import { defineCase } from '../../harness/case.js';
import { findUpdate, leaveState, readState } from './install-state.js';

/**
 * A newer version is published: requestUpdateCheck finds it, runtime.onUpdateAvailable fires
 * (the running extension isn't updated under its own feet), and runtime.reload installs it.
 */
export default defineCase(
  'runtime/update-available',
  async (chrome, t) => {
    t.listen(chrome.runtime.onUpdateAvailable);
    await leaveState(chrome, t);
    await findUpdate(chrome, t, '0.2.0');
    await chrome.runtime.requestUpdateCheck();
    t.record('version', await t.quiet(async () => chrome.runtime.getManifest().version));
  },
  {
    extension: 'packed',
    lifecycle: { wake: 'reload', phases: [readState] },
    covers: ['runtime.onUpdateAvailable', 'runtime.reload', 'runtime.onInstalled'],
  },
);
