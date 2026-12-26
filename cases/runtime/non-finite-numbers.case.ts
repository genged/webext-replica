import { defineCase } from '../../harness/case.js';

/**
 * NaN and Infinity as number arguments of several APIs: is the refusal the bindings' shared
 * argument check (src/fake/schema.ts), or each API's own? history/search-end-time measures it
 * for history.search. (Both are null in the recorded args, so a note before each call says
 * which it is.)
 */
export default defineCase('runtime/non-finite-numbers', async (chrome, t) => {
  const win = await t.createWindow({ host: 'finite.test' });
  const tab = win.tabs![0].id!;
  const url = t.url('finite.test');
  const attempt = async (label: string, fn: () => unknown) => {
    t.record('next call', label);
    await t.attempt(fn);
  };

  for (const n of [NaN, Infinity]) {
    await attempt(`delayInMinutes: ${n}`, () => chrome.alarms.create('x', { delayInMinutes: n }));
    await attempt(`zoomFactor: ${n}`, () => chrome.tabs.setZoom(tab, n));
    await attempt(`expirationDate: ${n}`, () => chrome.cookies.set({ url, name: 'n', value: 'v', expirationDate: n }));
    await attempt(`endTime: ${n}`, () => chrome.history.deleteRange({ startTime: 0, endTime: n }));
  }
  // `scale` has a minimum of 0: which check comes first?
  for (const scale of [NaN, Infinity, -Infinity, -1]) {
    await attempt(`scale: ${scale}`, () => chrome.tabs.captureVisibleTab(win.id!, { rect: { x: 0, y: 0, width: 10, height: 10 }, scale } as any));
  }

  // None of them did anything.
  await chrome.alarms.getAll();
  await chrome.tabs.getZoom(tab);
  await chrome.cookies.getAll({ url });
}, { freshProfile: true });
