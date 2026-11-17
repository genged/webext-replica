import { defineCase } from '../../harness/case.js';

/** windows.onBoundsChanged when an extension resizes a window. */
export default defineCase('windows/bounds', async (chrome, t) => {
  const win = await t.createWindow();
  t.listen(chrome.windows.onBoundsChanged);
  await chrome.windows.update(win.id!, { width: 900, height: 700 });
  await t.wait(500);
  await chrome.windows.update(win.id!, { left: 10, top: 20 });
  await t.wait(500);
  await chrome.windows.update(win.id!, { width: 900 });
  await t.wait(300);
}, { covers: ['windows.onBoundsChanged'] });
