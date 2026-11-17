import { defineCase } from '../../harness/case.js';

/** Alarms firing: once, periodically, and with a time in the past. */
export default defineCase('alarms/fire', async (chrome, t) => {
  t.listen(chrome.alarms.onAlarm);
  await chrome.alarms.create('once', { delayInMinutes: 0.02 }); // 1.2 s: unpacked extensions may go below 30 s
  await t.wait(2500);
  await chrome.alarms.get('once');
  await chrome.alarms.create('past', { when: t.now() - 60_000 });
  await t.wait(1500);
  await chrome.alarms.getAll();
  await chrome.alarms.create('every', { periodInMinutes: 0.03 }); // 1.8 s
  await t.wait(4500);
  await chrome.alarms.clear('every');
  await t.wait(2500);
});
