/**
 * Random call sequences for the tab strip, generated with fast-check from a fixed seed.
 * The same seed yields the same operations in both worlds; operations name tabs by their
 * position in the window at run time, so they don't depend on IDs.
 */
import * as fc from 'fast-check';
import type { CaseContext } from './case.js';

export type Op =
  | { op: 'create'; index: number | null; active: boolean; pinned: boolean }
  | { op: 'move'; tab: number; index: number }
  | { op: 'moveMany'; tabs: number[]; index: number }
  | { op: 'remove'; tab: number }
  | { op: 'activate'; tab: number }
  | { op: 'pin'; tab: number; pinned: boolean }
  | { op: 'highlight'; tabs: number[] }
  | { op: 'addHighlight'; tab: number }
  | { op: 'duplicate'; tab: number }
  | { op: 'moveAcross'; tab: number; index: number };

const slot = fc.nat({ max: 12 });
const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 3, arbitrary: fc.record({ op: fc.constant('create' as const), index: fc.option(fc.integer({ min: -1, max: 12 }), { nil: null }), active: fc.boolean(), pinned: fc.constantFrom(false, false, false, true) }) },
  { weight: 3, arbitrary: fc.record({ op: fc.constant('move' as const), tab: slot, index: fc.integer({ min: -1, max: 12 }) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('moveMany' as const), tabs: fc.uniqueArray(slot, { minLength: 2, maxLength: 3 }), index: fc.integer({ min: -1, max: 8 }) }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('remove' as const), tab: slot }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('activate' as const), tab: slot }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('pin' as const), tab: slot, pinned: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('highlight' as const), tabs: fc.uniqueArray(slot, { minLength: 1, maxLength: 3 }) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('addHighlight' as const), tab: slot }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('duplicate' as const), tab: slot }) },
);

const acrossArb: fc.Arbitrary<Op> = fc.record({ op: fc.constant('moveAcross' as const), tab: slot, index: fc.integer({ min: -1, max: 8 }) });

export async function sequence(seed: number, length: number, opts: { windows?: 1 | 2 } = {}): Promise<Op[]> {
  const arb = opts.windows === 2 ? fc.oneof({ weight: 6, arbitrary: opArb }, { weight: 1, arbitrary: acrossArb }) : opArb;
  return (await fc.sample(fc.array(arb, { minLength: length, maxLength: length }), { seed, numRuns: 1 }))[0];
}

/** Run a generated sequence in one window, listening to every tab-strip event. */
export async function runSequence(chrome: typeof globalThis.chrome, t: CaseContext, opsIn: Op[] | Promise<Op[]>, opts: { windows?: 1 | 2 } = {}) {
  const ops = await opsIn;
  const win = await t.createWindow();
  await t.createTabs(win.id!, 3);
  const other = opts.windows === 2 ? await t.createWindow({ host: 'other.test' }) : undefined;
  if (other) await t.createTabs(other.id!, 1, { hosts: ['o1.test'] });
  const evs: chrome.events.Event<(...a: any[]) => void>[] = [chrome.tabs.onCreated, chrome.tabs.onMoved, chrome.tabs.onRemoved, chrome.tabs.onActivated, chrome.tabs.onHighlighted];
  if (other) evs.push(chrome.tabs.onDetached, chrome.tabs.onAttached);
  for (const ev of evs) t.listen(ev);
  const strip = async () => (await t.quiet(() => chrome.tabs.query({ windowId: win.id }))).sort((a, b) => a.index - b.index);
  let n = 0;
  for (const op of ops) {
    const tabs = await strip();
    if (!tabs.length) break;
    const pick = (i: number) => tabs[i % tabs.length].id!;
    t.record(`op ${n++}`, op);
    switch (op.op) {
      case 'create': {
        const tab = await chrome.tabs.create({ windowId: win.id, url: t.url(`g${n}.test`), active: op.active, pinned: op.pinned, ...(op.index === null ? {} : { index: Math.max(op.index, 0) }) });
        await t.waitForLoad(tab.id!);
        break;
      }
      case 'move':
        await t.attempt(() => chrome.tabs.move(pick(op.tab), { index: op.index }));
        break;
      case 'moveMany':
        await t.attempt(() => chrome.tabs.move([...new Set(op.tabs.map(pick))], { index: op.index }));
        break;
      case 'remove':
        if (tabs.length > 1) await chrome.tabs.remove(pick(op.tab));
        break;
      case 'activate':
        await chrome.tabs.update(pick(op.tab), { active: true });
        break;
      case 'pin':
        await chrome.tabs.update(pick(op.tab), { pinned: op.pinned });
        break;
      case 'highlight':
        await t.attempt(() => chrome.tabs.highlight({ windowId: win.id, tabs: [...new Set(op.tabs.map((i) => i % tabs.length))] }));
        break;
      case 'addHighlight':
        await chrome.tabs.update(pick(op.tab), { highlighted: true });
        break;
      case 'moveAcross':
        if (other && tabs.length > 1) await t.attempt(() => chrome.tabs.move(pick(op.tab), { windowId: other.id!, index: op.index }));
        break;
      case 'duplicate': {
        const tab = await chrome.tabs.duplicate(pick(op.tab));
        if (tab) await t.waitForLoad(tab.id!);
        break;
      }
    }
  }
  await chrome.tabs.query({ windowId: win.id });
  if (other) await chrome.tabs.query({ windowId: other.id });
}
