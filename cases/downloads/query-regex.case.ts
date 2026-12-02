import { defineCase } from '../../harness/case.js';
import { coversQuery, library } from './library.js';

/**
 * filenameRegex (on the whole path), urlRegex and finalUrlRegex are RE2: case-sensitive, and
 * part of the text is enough. RE2's default memory limit applies, not declarativeNetRequest's
 * 2KB. Patterns here that the replica can't evaluate are in test/ext/downloads-query.test.ts.
 */
export default defineCase('downloads/query-regex', async (chrome, t) => {
  const lib = library(chrome, t, { 'one.txt': '/apple.txt', 'two.txt': '/moved.txt', 'Drei 3 ß é 😀.txt': '/banana.txt', 'four[4].json': '/cherry.json' });
  await lib.start();
  for (const pattern of ['apple', 'APPLE', 'moved', '^http://files\\.test/', 'txt$', '^apple', 'nomatch', '', '(']) {
    await lib.both({ urlRegex: pattern });
    await lib.both({ finalUrlRegex: pattern });
  }
  for (const pattern of ['one', 'ONE', '^one', '^/', 'txt$', 'nomatch', '', '(']) await lib.both({ filenameRegex: pattern });
  for (const pattern of [
    // Syntax that means the same in JavaScript (with its Unicode flag) and RE2.
    'o.e\\.', 'o.?e\\.', '(one|two)\\.txt$', '(?:one|two)\\.json', 'f[a-o]ur', 'f[^o]ur', '/[A-Z]r', '[0-9] ', '\\d ', '\\D\\d\\]', '\\w\\.txt$', '\\W\\.txt$', '3\\s', '\\S 3', '\\bone\\b', 'n\\Be\\.', 't{2}', 'fo{1,2}u', 'n{1,}e', 'on+?e', 'on*?e', 'on??e', '\\x6fne', '\\[4\\]', '4]', 'one\\.txt|two\\.txt',
    '[-x]two|[x-]one', '[\\[\\]]', '[\\w.]+$', '[\\d]\\]', '[.]json$', '()', '(|one)', 'one|',
    // Beyond ASCII: \w, \d, \s and \b are ASCII only, and . is one whole character.
    'ß . 😀', 'é .\\.txt', 'é ..\\.txt', 'é \\W\\.', '\\bß', '[ß] [é] [😀]\\.', '[à-ê] ', '[^a]\\.txt$',
    // Literal braces and brackets.
    'e{,2}', 'one{', 'one}', 'one{x}', '4\\]{1}',
    // Sizes.
    'a{1000}', 'a{1001}', '.{1000}', '[a-z]{200}',
    // Refused by RE2.
    'a**', 'a+*', 'a{2}{3}', 'a{2}*', 'a???', '*a', '+', '{2}', '(*a)', 'a|*b', 'a{3,2}', '[b-a]', '[a', '[^', '[]', '[^]', '(a', 'a)', '\\', '(?!a)', '(?=a)', '(?<!a)', '(?<=a)', '(a)\\1', '\\u0061', '\\cA', '\\k', '\\é',
  ]) await lib.search({ filenameRegex: pattern });
  await lib.both({ urlRegex: 'apple|banana', filenameRegex: 'one' });
  await lib.both({ urlRegex: 1 });
  await lib.finish();
}, { coversOptions: coversQuery('filenameRegex', 'urlRegex', 'finalUrlRegex') });
