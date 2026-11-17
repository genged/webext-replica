import { defineCase } from '../../harness/case.js';

/** storage.session.getBytesInUse accounting, one value shape at a time. */
export default defineCase('storage/session-bytes', async (chrome, t) => {
  const s = chrome.storage.session;
  const shapes: Record<string, unknown> = {
    int: 1, dbl: 1.5, bool: true, nul: null,
    s22: 'x'.repeat(22), s23: 'x'.repeat(23), s24: 'x'.repeat(24), s40: 'x'.repeat(40), s100: 'x'.repeat(100),
    a0: [], a1: [1], a2: [1, 2], a3: [1, 2, 3], a4: [1, 2, 3, 4], a8: [1, 2, 3, 4, 5, 6, 7, 8], aStr: ['x'.repeat(30)],
    o0: {}, o1: { a: 1 }, o2: { a: 1, b: 2 }, o3: { a: 1, b: 2, c: 3 }, oLongKey: { ['k'.repeat(30)]: 1 }, oNested: { a: { b: 1 } },
  };
  for (const [name, v] of Object.entries(shapes)) {
    await t.quiet(() => s.clear());
    await t.quiet(() => s.set({ v }));
    t.record(name, await t.quiet(() => s.getBytesInUse(null)));
  }
  for (const key of ['k'.repeat(22), 'k'.repeat(23), 'k'.repeat(40)]) {
    await t.quiet(() => s.clear());
    await t.quiet(() => s.set({ [key]: 1 }));
    t.record(`key${key.length}`, await t.quiet(() => s.getBytesInUse(null)));
  }
  await t.quiet(() => s.clear());
  await t.quiet(() => s.set({ a: 'x'.repeat(40), b: [1] }));
  t.record('two keys', await t.quiet(() => s.getBytesInUse(null)));
  t.record('one of two', await t.quiet(() => s.getBytesInUse('a')));
}, { covers: ['storage.session.getBytesInUse'] });
