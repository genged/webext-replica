import { describe, expect, test } from 'vitest';
import { resetReplica } from '../../src/index.js';
import { compileDownloadRegex } from '../../src/fake/download-query.js';

const url = (name: string) => `https://files.test/${name}`;

async function seed(...names: string[]) {
  const replica = resetReplica({ manifest: { manifest_version: 3, name: 't', version: '1', permissions: ['downloads'] }, downloads: Object.fromEntries(names.map((n) => [url(n), { body: 'x', mime: 'text/plain' }])) } as any);
  for (const n of names) await chrome.downloads.download({ url: url(n) });
  await replica.settle();
}

// The downloads/query-* cases hold what Chrome does. These are the patterns left out of
// downloads/query-regex, because the replica refuses to evaluate them.
describe('downloads regex filters', () => {
  // In unrecorded probes, some in a slightly different form, Chrome accepted the first group
  // and refused the second. \x{6f} and (?:a{2}){2} weren't tried. The replica says it can't tell.
  test.each([
    ...['(?i)ONE', '(?i:ONE)', '(?s).', '(?P<n>a)', '(?<n>a)', '\\Aone', 'one\\z', '\\pL', '[[:digit:]]', '[]o]', '\\Qone\\E', '\\x{6f}', '\\07', '\\_', '^*', '\\b+', '[a-c-e]', '(a{10}){100}', '(?:a{2}){2}'],
    ...['\\Z', '(?#x)', '[a-\\d]', '(a{11}){100}', '\\pL{1000}', '(abcdefghijklmnop\\pL\\pN){1000}'],
  ])('%s fails with a clear error, even without downloads, and erases nothing', async (pattern) => {
    await seed();
    for (const filter of ['filenameRegex', 'urlRegex', 'finalUrlRegex']) {
      await expect(chrome.downloads.search({ [filter]: pattern })).rejects.toThrow(/webext-replica can't evaluate this downloads regex/);
    }
    await seed('one.txt');
    await expect(chrome.downloads.erase({ filenameRegex: pattern })).rejects.toThrow(/RE2, not JavaScript/);
    expect(await chrome.downloads.search({})).toHaveLength(1);
  });

  test('a regex that could reach the memory limit fails with a clear error', () => {
    expect(() => compileDownloadRegex(`(${'[a-z]'.repeat(50)}){1000}`)).toThrow(/a regex this large/);
    expect(() => compileDownloadRegex('('.repeat(200) + ')'.repeat(200))).toThrow(/nested groups/);
  });

  // V8 misses some of these when "$" stays "$" (see compileDownloadRegex).
  test('$ after a negated class matches a character outside the BMP', () => {
    for (const [pattern, text] of [['[^a]$', '😀'], ['[^a]x$', '😀x'], ['[^\\d]\\.txt$', 'a😀.txt'], ['.$', '😀'], ['(?:[^a]|b)\\.txt$', '😀.txt']]) {
      expect(compileDownloadRegex(pattern)!.test(text), pattern).toBe(true);
    }
    expect(compileDownloadRegex('[^a]$')!.test('a')).toBe(false);
    expect(compileDownloadRegex('a$')!.test('a\n')).toBe(false);
  });
});

test('accepting a dangerous download fails with a clear error', async () => {
  const replica = resetReplica({ manifest: { manifest_version: 3, name: 't', version: '1', permissions: ['downloads'] }, downloads: { [url('x.crx')]: { body: 'x', mime: 'application/x-chrome-extension', danger: 'file' } } } as any);
  const id = await chrome.downloads.download({ url: url('x.crx') });
  await replica.settle();
  await expect(chrome.downloads.acceptDanger(id)).rejects.toThrow(/does not model the prompt/);
  expect(await chrome.downloads.search({ danger: 'file' })).toHaveLength(1);
});

test("a failed download doesn't take its file name", async () => {
  const replica = resetReplica({ manifest: { manifest_version: 3, name: 't', version: '1', permissions: ['downloads'] }, downloads: { [url('bad')]: { body: 'x', mime: 'text/plain', error: 'SERVER_FAILED' }, [url('good')]: { body: 'x', mime: 'text/plain' } } } as any);
  for (const name of ['bad', 'good']) {
    await chrome.downloads.download({ url: url(name), filename: 'report.txt' });
    await replica.settle();
  }
  expect((await chrome.downloads.search({ orderBy: ['startTime'] })).map((d) => [d.state, d.filename.split('/').pop()])).toEqual([['interrupted', 'report.txt'], ['complete', 'report.txt']]);
});

test('a download erased before it finishes fires no more events', async () => {
  const replica = resetReplica({ manifest: { manifest_version: 3, name: 't', version: '1', permissions: ['downloads'] } } as any);
  const changes: unknown[] = [];
  chrome.downloads.onChanged.addListener((c) => void changes.push(c));
  const id = await chrome.downloads.download({ url: url('a.txt') });
  expect(await chrome.downloads.erase({ id })).toEqual([id]);
  await replica.settle();
  expect(changes).toEqual([]);
});
