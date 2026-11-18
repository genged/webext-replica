import { defineCase } from '../../harness/case.js';

/** sidePanel.close when no panel is open (open needs a user gesture). */
export default defineCase('sidePanel/close', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow();
  await t.attempt(() => c.sidePanel.close({ windowId: win.id }));
  await t.attempt(() => c.sidePanel.close({ tabId: win.tabs![0].id }));
  await t.attempt(() => c.sidePanel.close({}));
  await t.attempt(() => c.sidePanel.close({ windowId: 987654321 }));
});
