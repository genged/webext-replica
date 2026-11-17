import { expect, test } from 'vitest';
import { UnsupportedError, createReplica } from '../../src/index.js';

const manifest = (permissions: string[], extra: Record<string, unknown> = {}) => ({ manifest_version: 3, name: 'x', version: '1', permissions, ...extra });

test('a namespace the replica does not implement exists and fails loudly', async () => {
  const r = createReplica({ manifest: manifest(['fontSettings']) });
  expect(r.chrome.fontSettings).toBeDefined();
  expect(() => r.chrome.fontSettings.getFontList()).toThrow(UnsupportedError);
  expect(() => r.chrome.fontSettings.getFontList()).toThrow(/chrome\.fontSettings\.getFontList is not supported by webext-replica/);
  // Its events exist for feature detection; registering a listener is the loud part.
  expect(typeof r.chrome.fontSettings.onFontChanged.addListener).toBe('function');
  expect(() => r.chrome.fontSettings.onFontChanged.addListener(() => {})).toThrow(UnsupportedError);
});

test('without its permission, a namespace is undefined, as in Chrome', () => {
  const r = createReplica({ manifest: manifest(['tabs']) });
  expect(r.chrome.contextMenus).toBeUndefined();
  expect(r.chrome.bookmarks).toBeUndefined();
  expect('cookies' in r.chrome).toBe(false);
});

test('the chrome keys match what Chrome shows a minimal extension', () => {
  const r = createReplica({ manifest: manifest(['storage'], { host_permissions: ['http://a.test/*'] }) });
  // runtime/namespaces-minimal records the same list from Chrome 157.
  expect(Object.keys(r.chrome).sort()).toEqual(['csi', 'dom', 'extension', 'i18n', 'loadTimes', 'management', 'permissions', 'runtime', 'storage', 'tabs', 'windows']);
});

test('nested namespaces and setting objects fail loudly too', () => {
  const r = createReplica({ manifest: manifest(['system.cpu', 'privacy']) });
  expect(() => r.chrome.system.cpu.getInfo()).toThrow(/chrome\.system\.cpu\.getInfo is not supported/);
  expect(() => (r.chrome.privacy.network as any).webRTCIPHandlingPolicy).toThrow(/chrome\.privacy\.network\.webRTCIPHandlingPolicy is not supported/);
});

test('i18n is always there (no permission needed); detectLanguage is not implemented', () => {
  const r = createReplica({ manifest: manifest([]) });
  expect(r.chrome.i18n.getUILanguage()).toBe('en-US');
  expect(() => r.chrome.i18n.detectLanguage('hello')).toThrow(UnsupportedError);
});
