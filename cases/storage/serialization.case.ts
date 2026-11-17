import { defineCase } from '../../harness/case.js';

export default defineCase('storage/serialization', async (chrome) => {
  const s = chrome.storage.local;
  await s.set({
    date: new Date(0) as any,
    undef: undefined as any,
    nan: NaN,
    inf: Infinity,
    re: /x/g as any,
    map: new Map([[1, 2]]) as any,
    set: new Set([1]) as any,
    nested: { u: undefined, f: 1.5 } as any,
    arr: [undefined, 1] as any,
    big: -0,
  });
  await s.get(null);
});
