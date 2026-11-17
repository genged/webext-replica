import { defineCase } from '../../harness/case.js';

/** Minimizing and restoring a window, and windows.update errors. */
export default defineCase('windows/focus-state', async (chrome, t) => {
  const w1 = await t.createWindow();
  t.listen(chrome.windows.onBoundsChanged);
  await chrome.windows.update(w1.id!, { state: 'minimized' });
  await chrome.windows.get(w1.id!);
  await chrome.windows.update(w1.id!, { state: 'normal' });
  await t.attempt(() => chrome.windows.update(987654321, { focused: true }));
  await t.attempt(() => chrome.windows.getAll({ windowTypes: ['bogus' as any] }));
});
