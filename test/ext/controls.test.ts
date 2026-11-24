import { expect, test } from 'vitest';
import { createReplica } from '../../src/index.js';

const manifest = (extra: Record<string, unknown> = {}) => ({ manifest_version: 3, name: 'x', version: '1', ...extra });
const other = (name: string) => ({ manifest_version: 3, name, version: '1' });

test('ReplicaOptions.extensions refuses IDs Chrome could not have', () => {
  const mk = (extensions: Array<{ id: string; manifest: any }>) => () => createReplica({ manifest: manifest({ permissions: ['management'] }), extensions });
  expect(mk([{ id: 'not-an-id', manifest: other('a') }])).toThrow(/not an extension ID/);
  expect(mk([{ id: 'a'.repeat(32), manifest: other('a') }, { id: 'a'.repeat(32), manifest: other('b') }])).toThrow(/listed twice/);
  expect(mk([{ id: 'abcdefghijklmnopabcdefghijklmnop', manifest: other('a') }])).toThrow(/own ID/);
});

test("another Manifest V2 extension's host permissions come from its permissions", async () => {
  const id = 'b'.repeat(32);
  const r = createReplica({ manifest: manifest({ permissions: ['management'] }), extensions: [{ id, manifest: { manifest_version: 2, name: 'old', version: '1', permissions: ['tabs', 'https://a.test/*'] } }] });
  const info = await r.chrome.management.get(id);
  expect(info.hostPermissions).toEqual(['https://a.test/*']);
  expect(info.permissions).toEqual(['tabs']);
});

test('replica.seed.readingList takes the URLs readingList.addEntry takes', () => {
  const r = createReplica({ manifest: manifest({ permissions: ['readingList'] }) });
  expect(() => r.seed.readingList([{ url: 'chrome://settings' }])).toThrow(/not http or https/);
  expect(() => r.seed.readingList([{ url: 'nope' }])).toThrow(/not a valid URL/);
  expect(() => r.seed.readingList([{ url: 'https://a.test/' }, { url: 'https://a.test' }])).toThrow(/listed twice/);
});

test('replica.user.omnibox follows the recorded sessions (omnibox/edges)', async () => {
  const r = createReplica({ manifest: manifest({ omnibox: { keyword: 'rx' } }) });
  const o = r.chrome.omnibox;
  const log: unknown[] = [];
  o.onInputStarted.addListener(() => void log.push('started'));
  o.onInputChanged.addListener((text, suggest) => {
    log.push(['changed', text]);
    if (text === 'a') suggest([{ content: 'sugA', description: 'For a' }]);
  });
  o.onInputEntered.addListener((text) => void log.push(['entered', text]));
  o.onInputCancelled.addListener(() => void log.push('cancelled'));
  // Escape keeps the text; typing on starts a new session.
  await r.user.omnibox.type('rx a');
  await r.user.omnibox.key('Escape');
  await r.user.omnibox.type('b');
  // Enter takes focus away: a second Enter does nothing.
  await r.user.omnibox.key('Return');
  await r.user.omnibox.key('Return');
  // Suggestions don't outlive the keystroke they answered.
  await r.user.omnibox.type('rx a');
  await r.user.omnibox.type('z');
  await r.user.omnibox.key('Down');
  await r.user.omnibox.key('Return');
  expect(log).toEqual([
    'started', ['changed', 'a'], 'cancelled', 'started', ['changed', 'ab'], 'cancelled', ['entered', 'ab'],
    'started', ['changed', 'a'], ['changed', 'az'], 'cancelled', ['entered', 'az'],
  ]);
});
