import { defineCase } from '../../harness/case.js';

/** chrome.idle: queryState and the detection interval (state changes need an idle user). */
export default defineCase('idle/basics', async (chrome, t) => {
  const c = chrome as any;
  await chrome.idle.queryState(60);
  chrome.idle.setDetectionInterval(30);
  await t.attempt(() => chrome.idle.queryState(5));
  await t.attempt(() => c.idle.getAutoLockDelay());
});
