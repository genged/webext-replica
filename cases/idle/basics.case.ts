import { defineCase } from '../../harness/case.js';

/** chrome.idle: queryState and the detection interval (state changes need an idle user). */
export default defineCase('idle/basics', async (chrome, t) => {
  const c = chrome as any;
  // A long threshold: the recorder's display gets no input, so its idle time keeps growing.
  await chrome.idle.queryState(14400);
  chrome.idle.setDetectionInterval(30);
  await t.attempt(() => chrome.idle.queryState(5));
  await t.attempt(() => c.idle.getAutoLockDelay());
});
