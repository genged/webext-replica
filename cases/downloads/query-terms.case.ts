import { defineCase } from '../../harness/case.js';
import { PUNCTUATION, punctuationPath } from '../../harness/download-files.js';
import { coversQuery, library } from './library.js';

/**
 * `query` terms: each must be in the file's path, the URL or the final URL (as written, or
 * with its escapes decoded for display). Case and accents don't matter. A leading "-" doesn't
 * exclude, whatever the docs say: it is part of the term.
 */
export default defineCase('downloads/query-terms', async (chrome, t) => {
  const lib = library(chrome, t, { 'one.txt': '/apple.txt', 'two.txt': '/moved.txt', 'Straße Café.txt': '/banana.txt', 'a-one.json': '/cherry.json', 'escaped.txt': '/sp%20ace%2Fx%C3%BC%26.txt', 'symbols.txt': punctuationPath });
  await lib.start();
  for (const query of [
    [], [''], ['', 'zzz'], ['', 'two'], ['zzz'],
    ['two'], ['TWO'], ['tẃo'], ['two', 'one'], ['one', 'json'], ['two txt'], [' two'], ['two '], ['"two"'],
    // two.txt was redirected from /moved.txt to /apple.txt.
    ['moved'], ['apple'], ['http://files'], ['files.test'], ['plain'], ['webext'],
    ['-one'], ['-two'], ['one', '-two'], ['txt', '-one'], ['-'], ['--one'], ['a-one'],
    ['strasse'], ['STRASSE'], ['straße'], ['stras'], ['strase'], ['cafe'], ['CAFÉ'], ['café'], ['café.txt'],
    ['sp ace'], ['sp%20ace'], ['SP%20ACE'], ['ace/x'], ['ace%2Fx'], ['xü'], ['xu'], ['x%C3%BC'], ['ü&'], ['ü%26'], ['%26'],
  ]) await lib.both({ query });
  // symbols.txt's URL has every ASCII symbol, escaped, between x and y: which are decoded?
  t.record('symbols.txt url, in two halves', (await lib.item('symbols.txt')).url.match(/.{1,100}/g));
  for (const c of PUNCTUATION) await lib.search({ query: [`x${c}y`] });
  for (const orderBy of ['filename', '-filename', 'url']) await lib.search({ orderBy: [orderBy] }); // not alphabetical: by character code
  const folder = (await lib.item('one.txt')).filename.split('/').slice(-2)[0];
  await lib.both({ query: [folder] }, "query: the download folder's name");
  await lib.both({ query: ['one'], mime: 'application/json' });
  await lib.both({ query: [1] });
  await lib.finish();
}, { coversOptions: coversQuery('query') });
