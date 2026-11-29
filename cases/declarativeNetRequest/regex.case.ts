import { defineCase } from '../../harness/case.js';

/** regexFilter is RE2: JavaScript syntax it refuses, its case sensitivity, and isRegexSupported's options. */
export default defineCase('declarativeNetRequest/regex', async (chrome, t) => {
  const dnr = chrome.declarativeNetRequest;
  const clear = () => t.quiet(async () => dnr.updateSessionRules({ removeRuleIds: (await dnr.getSessionRules()).map((r) => r.id) }));
  const add = (condition: Record<string, unknown>) => t.attempt(() => dnr.updateSessionRules({ addRules: [{ id: 1, action: { type: 'block' }, condition } as any] }));

  // Valid in JavaScript, not in RE2. (RE2-only syntax and the memory limit aren't modeled:
  // SPEC.md, "Known limits of the evidence".)
  const jsOnly = ['(?=x)x', '(?!x)y', '(?<=x)y', '(?<!x)y', '(a)\\1', '(?<n>a)\\k<n>', '\\cA', '\\u0041', '[^]', 'a{1001}'];
  const both = ['\\/', '\\-', '\\_', '(?<n>a)', '(a+)(b+)(c+)', ''];
  for (const regex of [...jsOnly, ...both, 'a**', '[', 'a{2,1}', '*']) await dnr.isRegexSupported({ regex });
  await dnr.isRegexSupported({ regex: '(a+)(b+)(c+)', isCaseSensitive: false });
  await dnr.isRegexSupported({ regex: '(a+)(b+)(c+)', requireCapturing: true });

  for (const regexFilter of ['(?=x)x', '', 'é']) {
    await clear();
    await add({ regexFilter });
  }

  const match = async (condition: Record<string, unknown>, ...urls: string[]) => {
    await clear();
    await add(condition);
    for (const url of urls) await dnr.testMatchOutcome({ url, type: 'script' as any });
  };
  await match({ regexFilter: 'X\\.js' }, 'https://cdn.test/x.js', 'https://cdn.test/X.js');
  await match({ regexFilter: 'X\\.js', isUrlFilterCaseSensitive: true }, 'https://cdn.test/x.js', 'https://cdn.test/X.js');
  await match({ regexFilter: '^https://[^/]+\\.test/(a|b)$' }, 'https://cdn.test/a', 'https://cdn.test/c');
  await clear();
});
