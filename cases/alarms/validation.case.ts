import { defineCase } from '../../harness/case.js';

export default defineCase('alarms/validation', async (chrome, t) => {
  const c = chrome as any;
  await t.attempt(() => c.alarms.create());
  await t.attempt(() => c.alarms.create('x'));
  await t.attempt(() => c.alarms.create('x', { delayInMinutes: 'soon' }));
  await t.attempt(() => c.alarms.create('x', { bogus: 1 }));
  await t.attempt(() => c.alarms.create('x', {}));
  await t.attempt(() => c.alarms.create(5, { delayInMinutes: 1 }));
  await t.attempt(() => c.alarms.get(5));
  await t.attempt(() => c.alarms.clear(null));
  await t.attempt(() => c.alarms.create('neg', { delayInMinutes: -1 }));
  await t.wait(1500); // a past-due alarm fires asynchronously
  await t.attempt(() => c.alarms.get('neg'));
  await c.alarms.clearAll();
});
