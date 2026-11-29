import { defineCase } from '../../harness/case.js';

/** sidePanel.open from a real click on the extension's page, onOpened and onClosed. */
export default defineCase('sidePanel/open-close', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow();
  t.listen(c.sidePanel.onOpened);
  t.listen(c.sidePanel.onClosed);
  t.record('open', await t.host({ op: 'gesture', call: 'sidePanel.open', args: [{ windowId: win.id }] }));
  await t.wait(500);
  await c.sidePanel.close({ windowId: win.id });
  await t.wait(500);
  t.record('open again', await t.host({ op: 'gesture', call: 'sidePanel.open', args: [{ windowId: win.id }] }));
  await t.wait(500);
  await c.sidePanel.close({ windowId: win.id });
  await t.wait(500);
}, { coversOptions: { 'sidePanel.open': ['options.windowId'] } });
