import type { CaseContext } from '../../harness/case.js';

/**
 * Shared by the 'packed' lifecycle cases (runtime/startup, runtime/reload, runtime/update-*):
 * leave state of every kind before the extension is restarted, reloaded or updated...
 */
export async function leaveState(chrome: typeof globalThis.chrome, t: CaseContext) {
  await t.quiet(async () => {
    await chrome.storage.local.set({ kept: 1 });
    await chrome.storage.session.set({ session: 1 });
    await chrome.alarms.create('a1', { delayInMinutes: 30 });
    await chrome.declarativeNetRequest.updateSessionRules({ addRules: [{ id: 77, action: { type: 'block' as any }, condition: { urlFilter: '||gone.test' } }] });
  });
  t.worker().state.marker = 'before';
}

/** ...and afterwards, record why the new worker instance started and which state is still there. */
export async function readState(chrome: typeof globalThis.chrome, t: CaseContext) {
  t.record('boot', t.worker().boot);
  t.record('installed', await t.installed());
  t.record('worker state', t.worker().state);
  t.record('version', await t.quiet(async () => chrome.runtime.getManifest().version));
  await chrome.storage.local.get('kept');
  await chrome.storage.session.get(null);
  await chrome.alarms.getAll();
  await chrome.declarativeNetRequest.getSessionRules();
  await t.quiet(async () => {
    await chrome.storage.local.clear();
    await chrome.alarms.clearAll();
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [77] });
  });
}

/**
 * Publish `version` and have the extension find it. Chrome answers update_available once the
 * update manifest is read, then downloads and unpacks the new version, and only then fires
 * runtime.onUpdateAvailable: a reload or restart before that still finds the old version.
 */
export async function findUpdate(chrome: typeof globalThis.chrome, t: CaseContext, version: string) {
  await t.host({ op: 'publishUpdate', version });
  const available = new Promise((resolve) => chrome.runtime.onUpdateAvailable.addListener(resolve));
  await chrome.runtime.requestUpdateCheck();
  await Promise.race([available, new Promise((resolve) => setTimeout(resolve, 10_000))]);
  await t.settle();
}
