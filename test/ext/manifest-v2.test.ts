import { expect, test } from 'vitest';
import { ManifestV2Error, createReplica } from '../../src/index.js';

const mv3 = { manifest_version: 3, name: 'x', version: '1', permissions: ['tabs', 'scripting'] };

test('an MV2 API fails with what to use instead', () => {
  const r = createReplica({ manifest: mv3 });
  expect(() => r.chrome.tabs.executeScript).toThrow(ManifestV2Error);
  expect(() => (r.chrome.tabs as any).executeScript(1, { code: 'x' })).toThrow(/chrome\.tabs\.executeScript is a Manifest V2 API.*\n\s+Use chrome\.scripting\.executeScript instead/);
  expect(() => (r.chrome.tabs as any).onSelectionChanged.addListener(() => {})).toThrow(/Use chrome\.tabs\.onActivated instead/);
  expect(() => (r.chrome as any).browserAction.setBadgeText({ text: '1' })).toThrow(/chrome\.browserAction is a Manifest V2 API.*\n\s+Use chrome\.action instead/);
  expect(() => (r.chrome as any).extension.getURL('x')).toThrow(/Use chrome\.runtime\.getURL instead/);
});

test('MV2 APIs are absent, as in Chrome, for code that only checks', () => {
  const r = createReplica({ manifest: mv3 });
  // runtime/namespaces, runtime/namespaces-page: no MV3 context has them.
  expect('executeScript' in r.chrome.tabs).toBe(false);
  expect(Object.keys(r.chrome.tabs)).not.toContain('executeScript');
  expect('browserAction' in r.chrome).toBe(false);
  // The MV3 replacements are there.
  expect(typeof r.chrome.scripting.executeScript).toBe('function');
});

test('an MV2 manifest is refused', () => {
  expect(() => createReplica({ manifest: { manifest_version: 2, name: 'x', version: '1' } as any })).toThrow(/"manifest_version": 2 is a Manifest V2 API.*\n\s+Use "manifest_version": 3 instead/);
  expect(() => createReplica({ manifest: { ...mv3, browser_action: {} } as any })).toThrow(/manifest key "browser_action".*\n\s+Use "action" instead/);
  expect(() => createReplica({ manifest: { ...mv3, background: { scripts: ['bg.js'] } } as any })).toThrow(/manifest key "background.scripts"/);
});

test('members only extension pages have exist on pages, not in the worker', async () => {
  const r = createReplica({ manifest: mv3, background: () => {} });
  await r.worker.start();
  expect(await r.worker.run(() => 'getBackgroundPage' in r.chrome.runtime)).toBe(false);
  expect(await r.page('popup').run(() => 'getBackgroundPage' in r.chrome.runtime)).toBe(true);
});
