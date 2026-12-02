import { defineCase } from '../../harness/case.js';
import { coversQuery, library } from './library.js';

/**
 * orderBy, and limit with it. Ties go by ID, ascending even for a descending key. Without
 * orderBy Chrome's order changes from run to run, so only how many a limit keeps is recorded.
 */
export default defineCase('downloads/query-order', async (chrome, t) => {
  const lib = library(chrome, t, { 'c.txt': '/banana.txt', 'a.txt': '/apple.txt', 'd.json': '/cherry.json', 'b.txt': '/moved.txt', 'running.txt': '/stall.txt', 'failed.txt': '/403.txt', 'danger.crx': '/danger.crx' }, { progress: true });
  await lib.start();
  const keys = ['bytesReceived', 'danger', 'endTime', 'exists', 'filename', 'finalUrl', 'mime', 'paused', 'startTime', 'state', 'totalBytes', 'url'];
  for (const k of keys) for (const key of [k, `-${k}`]) await lib.search({ orderBy: [key] });
  for (const orderBy of [['mime', '-totalBytes'], ['-mime', 'totalBytes'], ['totalBytes', '-filename'], ['mime', '-mime'], ['', 'filename'], ['filename', '']]) await lib.search({ orderBy });
  for (const key of ['nope', '-', '--url', '+url', ' url', 'url ', 'Url', 'id', 'error', 'fileSize', 'query', 'limit', 'urlRegex', 'startedAfter', 'incognito']) await lib.both({ orderBy: [key] });
  await lib.both({ orderBy: ['url', 'nope'] });
  for (const orderBy of [[], [''], ['filename'], ['-filename']]) await lib.both({ orderBy });

  for (const limit of [0, 1, 3, 7, 8, -1, 1.5]) await lib.both({ limit });
  for (const limit of [0, 1, 3, 8, -1]) await lib.both({ limit, orderBy: ['filename'] });
  await lib.both({ limit: 2, orderBy: ['-startTime'] });
  await lib.both({ limit: 2, orderBy: ['-totalBytes'] });
  // The limit counts matches.
  await lib.both({ limit: 1, orderBy: ['-filename'], mime: 'text/plain' });
  await lib.both({ limit: 1, mime: 'application/json' });
  await lib.both({ limit: 2, mime: 'application/json' });
  await lib.both({ limit: 1, mime: 'text/html' });
  await lib.both({ limit: 1, orderBy: ['nope'] });
  await lib.both({ limit: -1, orderBy: ['nope'] });
  await lib.both({ limit: -1, urlRegex: '(' });
  await lib.both({ orderBy: ['nope'], urlRegex: '(' });
  await lib.finish();
}, { coversOptions: coversQuery('orderBy', 'limit') });
