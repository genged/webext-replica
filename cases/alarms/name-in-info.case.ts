import { defineCase } from '../../harness/case.js';

/** alarms.create with the alarm's name as an argument, in alarmInfo, in both, and in neither. */
export default defineCase('alarms/name-in-info', async (chrome, t) => {
  const c = chrome as any;
  const names = async (label: string) => t.record(label, (await t.quiet(() => chrome.alarms.getAll())).map((a) => a.name).sort());
  await t.quiet(() => chrome.alarms.clearAll());
  await t.attempt(() => c.alarms.create({ name: 'in-info', delayInMinutes: 5 }));
  await names('after alarmInfo.name');
  await chrome.alarms.get('in-info');
  await chrome.alarms.get();
  await t.attempt(() => c.alarms.create('argument', { name: 'info', delayInMinutes: 5 }));
  await names('after both');
  await chrome.alarms.get('argument');
  await chrome.alarms.get('info');
  await t.attempt(() => c.alarms.create('same', { name: 'same', delayInMinutes: 5 }));
  await t.attempt(() => c.alarms.create('', { name: 'empty-argument', delayInMinutes: 5 }));
  await t.attempt(() => c.alarms.create('argument', { name: '', delayInMinutes: 5 }));
  await t.attempt(() => c.alarms.create({ name: 'second', delayInMinutes: 5 }));
  await t.attempt(() => c.alarms.create({ delayInMinutes: 5 }));
  await t.attempt(() => c.alarms.create({ name: '', periodInMinutes: 3 })); // the unnamed alarm again
  await chrome.alarms.get('');
  await names('all');
  // The same name through alarmInfo replaces the alarm.
  const t0 = t.now();
  await t.attempt(() => c.alarms.create({ name: 'in-info', delayInMinutes: 10, persistAcrossSessions: false }));
  const again = await t.quiet(() => chrome.alarms.get('in-info'));
  t.record('in-info replaced', again ? { minutes: Math.round((again.scheduledTime - t0) / 60_000), persistAcrossSessions: (again as any).persistAcrossSessions } : null);
  await names('after replacing');
  await t.attempt(() => c.alarms.create(undefined, { name: 'after-undefined', delayInMinutes: 5 }));
  await t.attempt(() => c.alarms.create(null, { name: 'after-null', delayInMinutes: 5 }));
  await t.attempt(() => c.alarms.create({ name: 5, delayInMinutes: 5 }));
  await t.attempt(() => c.alarms.create({ name: 'only-a-name' }));
  await names('at the end');
  await chrome.alarms.clear('in-info');
  await chrome.alarms.clear('info');
  await chrome.alarms.clearAll();
});
