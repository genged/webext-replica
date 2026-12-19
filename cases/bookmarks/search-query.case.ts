import { defineCase } from '../../harness/case.js';

/**
 * bookmarks.search with the object form's query and title: word prefixes or substrings, case,
 * several words, words in the URL, folders, quotes, accents, exact titles, combined filters, the
 * empty query, and the errors.
 */
export default defineCase('bookmarks/search-query', async (chrome, t) => {
  const folder = await t.quiet(() => chrome.bookmarks.create({ parentId: '1', title: 'Recipes folder' }));
  await t.quiet(async () => {
    for (const [title, url] of [
      ['Apple pie Recipes', t.url('food.test', '/pie')],
      ['Pineapple cake', t.url('food.test', '/cake')],
      ['apple', t.url('fruit.test')],
      ['Crème brûlée', t.url('dessert.test', '/creme')],
      ['', t.url('untitled.test', '/apple-notes')],
      ['News "today"', t.url('news.test')],
      ['Recipes', t.url('other.test')],
    ] as const) {
      await chrome.bookmarks.create({ parentId: folder.id, title, url });
    }
    // Created last but first in the folder, and one in Other bookmarks: is the order the tree's or the ids'?
    await chrome.bookmarks.create({ parentId: folder.id, title: 'Apple tart', url: t.url('tart.test'), index: 0 });
    await chrome.bookmarks.create({ title: 'Apple crumble', url: t.url('crumble.test') });
  });
  const q = (query: chrome.bookmarks.SearchQuery | string) => t.attempt(() => chrome.bookmarks.search(query as any));
  // query: words, matched against title and URL.
  await q({ query: 'apple' });
  await q({ query: 'APPLE' });
  await q({ query: 'pple' });
  await q({ query: 'app' });
  await q({ query: 'apple pie' });
  await q({ query: 'pie apple' });
  await q({ query: '"apple pie"' });
  await q({ query: 'recipes' });
  await q({ query: 'food' });
  await q({ query: 'food.test' });
  await q({ query: 'cake' });
  await q({ query: 'http' });
  await q({ query: 'creme' });
  await q({ query: 'crème' });
  await q({ query: 'brûlée' });
  await q({ query: 'today' });
  await q({ query: '"today"' });
  await q({ query: 'notes' });
  // Quotes, punctuation and accents in the query.
  await q({ query: '"pie apple"' });
  await q({ query: '"apple recipes"' });
  await q({ query: 'apple,pie' });
  await q({ query: 'apple-pie' });
  await q({ query: 'food test' });
  await q({ query: 'test.food' });
  await q({ query: 'brulee' });
  await q({ query: 'CRÈME' });
  await q({ query: 'http://food' });
  await q({ query: '/cake' });
  // The root folders' titles.
  await q({ query: 'bookmarks' });
  await q({ query: 'other' });
  await q({ query: '' });
  await q({ query: '   ' });
  await q({ query: 'nothing-matches-this' });
  // title: the whole title, exactly.
  await q({ title: 'apple' });
  await q({ title: 'Apple' });
  await q({ title: 'Recipes' });
  await q({ title: 'Recipes folder' });
  await q({ title: 'Apple pie' });
  await q({ title: '' });
  await q({ title: 'Other bookmarks' });
  await q({ title: 'Crème brûlée' });
  // Together.
  await q({ query: 'apple', title: 'apple' });
  await q({ query: 'pie', title: 'apple' });
  await q({ title: 'Recipes', url: t.url('other.test') });
  await q({ title: 'Recipes', url: t.url('food.test', '/pie') });
  await q({ query: 'food', url: t.url('food.test', '/cake') });
  await q({ url: t.url('FRUIT.test') });
  await q({});
  await q({ url: 'not a url' });
  await q({ url: '' });
  // The string form, for comparison.
  await q('APPLE');
  await q('recipes');
  await q('');
  await t.quiet(async () => {
    await chrome.bookmarks.removeTree(folder.id);
    for (const n of await chrome.bookmarks.getChildren('2')) await chrome.bookmarks.removeTree(n.id);
  });
});
