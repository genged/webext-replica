import { defineCase } from '../../harness/case.js';

/** windows.update and windows.getAll errors. (Minimize/restore needs a window manager: not measured.) */
export default defineCase('windows/focus-state', async (chrome, t) => {
  await t.createWindow();
  await t.attempt(() => chrome.windows.update(987654321, { focused: true }));
  await t.attempt(() => chrome.windows.getAll({ windowTypes: ['bogus' as any] }));
});
