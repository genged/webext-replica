import { defineCase } from '../../harness/case.js';

/** omnibox.setDefaultSuggestion: which descriptions Chrome accepts. */
export default defineCase('omnibox/default-suggestion', async (chrome, t) => {
  const set = (description: unknown) => t.attempt(() => chrome.omnibox.setDefaultSuggestion({ description } as any));
  await set('Plain');
  await set('Run <match>%s</match> and <url>x</url> <dim>y</dim>');
  await set('');
  await set('<match>unclosed');
  await set('a & b');
  await set('a &amp; b');
  await set('<b>bold</b>');
  await set('<match><url>nested</url></match>');
  await t.attempt(() => chrome.omnibox.setDefaultSuggestion({ description: 'x', content: 'y' } as any));
  await t.attempt(() => (chrome.omnibox.setDefaultSuggestion as any)({}));
  await set('Run <match>%s</match>');
});
