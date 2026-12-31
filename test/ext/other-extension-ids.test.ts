import { expect, test } from 'vitest';
import { createReplica } from '../../src/index.js';

const manifest = { manifest_version: 3, name: 'x', version: '1' };

test('messages to a listed extension fail loudly: the replica does not run its code', async () => {
  const id = 'b'.repeat(32);
  const r = createReplica({ manifest, extensions: [{ id, manifest: { ...manifest, name: 'other' } }] });
  await expect(r.chrome.runtime.sendMessage(id, 'hi')).rejects.toThrow(/to another extension/);
  expect(() => r.chrome.runtime.connect(id)).toThrow(/to another extension/);
});

test("a message to an ID nobody has installed doesn't reach this extension's onMessageExternal", async () => {
  const r = createReplica({ manifest });
  const heard: unknown[] = [];
  r.chrome.runtime.onMessageExternal.addListener((m) => void heard.push(m));
  await expect(r.chrome.runtime.sendMessage('c'.repeat(32), 'hi')).rejects.toThrow('Could not establish connection. Receiving end does not exist.');
  expect(heard).toEqual([]);
});
