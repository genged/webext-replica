import { defineCase } from '../../harness/case.js';
import { coversQuery, library } from './library.js';

/**
 * Filters on what was downloaded, and combinations, with search() and erase(). `fileSize`
 * and `error` are accepted but filter nothing. (States: downloads/query-states.)
 */
export default defineCase('downloads/query-filters', async (chrome, t) => {
  const lib = library(chrome, t, { 'one.txt': '/apple.txt', 'two.txt': '/banana.txt', 'three.json': '/cherry.json', 'four.txt': '/moved.txt' });
  await lib.start();
  const url = (path: string) => t.url('files.test', path);
  await lib.both({});
  // four.txt was redirected from /moved.txt to /apple.txt.
  for (const path of ['/apple.txt', '/moved.txt', '/none.txt']) {
    await lib.both({ url: url(path) });
    await lib.both({ finalUrl: url(path) });
  }
  await lib.both({ url: 'files.test/apple.txt' });
  await lib.both({ url: '' });
  await lib.both({ finalUrl: '' });
  // filename is the whole path.
  await lib.both({ filename: (await lib.item('one.txt')).filename }, 'filename: the path of one.txt');
  for (const filename of ['one.txt', '']) await lib.both({ filename });
  for (const mime of ['text/plain', 'application/json', 'TEXT/PLAIN', 'text/html', '']) await lib.both({ mime });
  for (const totalBytes of [10, 11, 10.5, -1]) await lib.both({ totalBytes });
  for (const totalBytesGreater of [9, 9.5, 10, 30]) await lib.both({ totalBytesGreater });
  for (const totalBytesLess of [10, 10.5, 11, 31]) await lib.both({ totalBytesLess });
  for (const bytesReceived of [10, 11]) await lib.both({ bytesReceived });
  for (const fileSize of [10, 11]) await lib.both({ fileSize });
  for (const error of Object.values(chrome.downloads.InterruptReason).sort()) await lib.both({ error });

  // Every filter must match, id included.
  await lib.both({ id: lib.id('one.txt'), mime: 'text/plain' }, 'id of one.txt, its mime');
  await lib.both({ id: lib.id('one.txt'), mime: 'application/json' }, 'id of one.txt, another mime');
  await lib.both({ id: 987654 });
  await lib.both({ mime: 'text/plain', totalBytesGreater: 10 });
  await lib.both({ mime: 'application/json', totalBytesLess: 30 });
  await lib.both({ totalBytesGreater: 10, totalBytesLess: 30 });
  await lib.both({ urlRegex: 'moved', finalUrlRegex: 'apple', query: ['four'] });

  // Invalid values.
  for (const q of [{ state: 'bogus' }, { danger: 'bogus' }, { error: 'bogus' }, { bogus: 1 }, { totalBytes: '10' }, { paused: 1 }, { mime: 1 }, { query: 'one' }]) await lib.both(q);
  await lib.finish();
}, {
  coversOptions: coversQuery(
    'url', 'finalUrl', 'filename', 'mime', 'totalBytes', 'totalBytesGreater', 'totalBytesLess', 'bytesReceived', 'fileSize', 'error',
    ...['FILE_FAILED', 'FILE_ACCESS_DENIED', 'FILE_NO_SPACE', 'FILE_NAME_TOO_LONG', 'FILE_TOO_LARGE', 'FILE_VIRUS_INFECTED', 'FILE_TRANSIENT_ERROR', 'FILE_BLOCKED', 'FILE_SECURITY_CHECK_FAILED', 'FILE_TOO_SHORT', 'FILE_HASH_MISMATCH', 'FILE_SAME_AS_SOURCE', 'NETWORK_FAILED', 'NETWORK_TIMEOUT', 'NETWORK_DISCONNECTED', 'NETWORK_SERVER_DOWN', 'NETWORK_INVALID_REQUEST', 'SERVER_FAILED', 'SERVER_NO_RANGE', 'SERVER_BAD_CONTENT', 'SERVER_UNAUTHORIZED', 'SERVER_CERT_PROBLEM', 'SERVER_FORBIDDEN', 'SERVER_UNREACHABLE', 'SERVER_CONTENT_LENGTH_MISMATCH', 'SERVER_CROSS_ORIGIN_REDIRECT', 'USER_CANCELED', 'USER_SHUTDOWN', 'CRASH'].map((e) => `error=${e}`),
  ),
});
