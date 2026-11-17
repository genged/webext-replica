import { defineCase } from '../../harness/case.js';

/** Window focus: which window is "current" and "last focused", and onFocusChanged. */
export default defineCase('windows/focus', async (chrome, t) => {
  const w1 = await t.createWindow();
  const w2 = await t.createWindow();
  t.listen(chrome.windows.onFocusChanged);
  await chrome.windows.getLastFocused();
  await chrome.windows.getCurrent();
  await chrome.tabs.query({ currentWindow: true, active: true });
  await chrome.windows.update(w1.id!, { focused: true });
  await t.settle();
  await chrome.windows.getLastFocused();
  await chrome.windows.getCurrent();
  await chrome.tabs.query({ lastFocusedWindow: true, active: true });
  await chrome.windows.create({ url: t.url('unfocused.test'), focused: false });
  await chrome.windows.getLastFocused();
  await chrome.tabs.query({ currentWindow: true, active: true });
  // Which window gets focus after the focused one closes is up to the window manager: not measured.
  void w2;
});
