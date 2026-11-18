import { expect, test } from 'vitest';
import { UnsupportedError, UnverifiedError, createReplica, replica } from '../../src/index.js';

test('unsupported APIs fail loudly with a pointer to SPEC.md', async () => {
  // runtime.reload stays unsupported: it would reload the extension under test.
  await expect(async () => chrome.runtime.reload()).rejects.toThrow(UnsupportedError);
  await expect(async () => chrome.runtime.reload()).rejects.toThrow(/see SPEC.md#runtime.reload/);
});

test('unverified behaviors fail unless allowed', async () => {
  const manifest = { manifest_version: 3, name: 'x', version: '1', permissions: ['notifications'] };
  const strict = createReplica({ manifest });
  // notifications.onClicked isn't recorded yet (a click on Chrome's notification popup).
  expect(() => strict.chrome.notifications.onClicked.addListener(() => {})).toThrow(UnverifiedError);
  expect(() => strict.chrome.notifications.onClicked.addListener(() => {})).toThrow(/Allow with: replica\(\{ allowUnverified: \['notifications.onClicked'\] \}\)/);
  const lenient = createReplica({ manifest, allowUnverified: ['notifications.onClicked'] });
  expect(() => lenient.chrome.notifications.onClicked.addListener(() => {})).not.toThrow();
});

test('alarms are verified: no opt-in needed', async () => {
  const strict = createReplica({ manifest: { manifest_version: 3, name: 'x', version: '1', permissions: ['alarms'] } });
  await expect(strict.chrome.alarms.create('a', { delayInMinutes: 1 })).resolves.toBeUndefined();
  await strict.clock.tick('1m');
  await expect(strict.chrome.alarms.get('a')).resolves.toBeUndefined();
});

test('verified behaviors work without opting in', async () => {
  const strict = createReplica({ manifest: { manifest_version: 3, name: 'x', version: '1', permissions: ['tabs', 'storage'] } });
  await strict.seed.window();
  await expect(strict.chrome.tabs.query({})).resolves.toHaveLength(1);
  await expect(strict.chrome.storage.session.set({ a: 1 })).resolves.toBeUndefined();
});

test('argument validation matches Chrome', () => {
  expect(() => chrome.tabs.query({ status: 'nope' } as any)).toThrow(
    "Error in invocation of tabs.query(object queryInfo, optional function callback): Error at parameter 'queryInfo': Error at property 'status': Value must be one of complete, loading, unloaded.",
  );
  expect(() => (chrome.tabs.get as any)('nope')).toThrow(TypeError);
});

test('callbacks and runtime.lastError work like Chrome', async () => {
  await new Promise<void>((resolve) => {
    chrome.tabs.get(424242, (tab) => {
      expect(tab).toBeUndefined();
      expect(chrome.runtime.lastError?.message).toBe('No tab with id: 424242.');
      resolve();
    });
  });
  expect(chrome.runtime.lastError).toBeUndefined();
});

test('the replica handle is distinct from chrome', () => {
  expect('seed' in chrome).toBe(false);
  expect(typeof replica.seed.window).toBe('function');
});
