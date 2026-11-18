import { defineCase } from '../../harness/case.js';

/** idle.onStateChanged as the (input-less) user goes idle under a 15-second threshold. */
export default defineCase('idle/goes-idle', async (chrome, t) => {
  // Start from "active": under a 4-hour threshold the recorder's display isn't idle yet.
  // (Chrome remembers the last state and fires only on changes.)
  await t.quiet(async () => {
    chrome.idle.setDetectionInterval(14400);
    await t.wait(3000);
  });
  t.listen(chrome.idle.onStateChanged);
  chrome.idle.setDetectionInterval(15);
  await t.wait(20000);
  await chrome.idle.queryState(15);
  await t.quiet(async () => {
    chrome.idle.setDetectionInterval(14400);
    await t.wait(3000);
  });
});
