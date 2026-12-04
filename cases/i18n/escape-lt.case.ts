import { defineCase } from '../../harness/case.js';

/**
 * i18n.getMessage's options.escapeLt, with "<" in the message (lt_plain), in a placeholder's
 * content (lt_placeholder's $TAG$ and $WHO$) and in a substitution.
 */
export default defineCase('i18n/escape-lt', async (chrome, t) => {
  const c = chrome as any;
  for (const options of [{ escapeLt: true }, { escapeLt: false }, {}]) {
    c.i18n.getMessage('lt_plain', ['<x>'], options);
    c.i18n.getMessage('lt_plain', '<x>', options);
    c.i18n.getMessage('lt_placeholder', ['<x>'], options);
    c.i18n.getMessage('lt_plain', undefined, options);
    c.i18n.getMessage('lt_plain', [], options);
    c.i18n.getMessage('hello', ['<x>'], options);
    c.i18n.getMessage('greet', ['<b>Ada</b>', '<3'], options);
    c.i18n.getMessage('dollar', ['<'], options);
    c.i18n.getMessage('nope', ['<x>'], options);
    c.i18n.getMessage('@@extension_id', ['<x>'], options);
  }
  c.i18n.getMessage('lt_plain', ['<x>']);
  c.i18n.getMessage('lt_placeholder', ['<x>']);
  // Options where the substitutions go, and values that aren't options.
  await t.attempt(() => c.i18n.getMessage('lt_plain', { escapeLt: true }));
  await t.attempt(() => c.i18n.getMessage('lt_plain', 5, { escapeLt: true }));
  await t.attempt(() => c.i18n.getMessage('lt_plain', [5, true, null, '<'], { escapeLt: true }));
  await t.attempt(() => c.i18n.getMessage('lt_plain', ['<x>'], { escapeLt: 1 }));
  await t.attempt(() => c.i18n.getMessage('lt_plain', ['<x>'], { escapeGt: true }));
  await t.attempt(() => c.i18n.getMessage('lt_plain', ['<x>'], true));
  await t.attempt(() => c.i18n.getMessage('lt_plain', ['<x>'], null));
  // More than nine substitutions is still undefined.
  c.i18n.getMessage('lt_plain', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], { escapeLt: true });
});
