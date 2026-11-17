import { defineCase } from '../../harness/case.js';

/** Creating, reading and clearing alarms. scheduledTime is recorded relative to creation. */
export default defineCase(
  'alarms/create-get-clear',
  async (chrome, t) => {
    const at = async (name?: string) => {
      const a = await t.quiet(() => (name === undefined ? chrome.alarms.get() : chrome.alarms.get(name)));
      return a ? { ...a, scheduledTime: undefined } : a;
    };
    let t0 = t.now();
    await chrome.alarms.create('a', { delayInMinutes: 5 });
    const a = await t.quiet(() => chrome.alarms.get('a'));
    t.record('a in seconds', Math.round((a!.scheduledTime - t0) / 1000));
    t0 = t.now();
    await chrome.alarms.create('p', { periodInMinutes: 2 });
    const p = await t.quiet(() => chrome.alarms.get('p'));
    t.record('p in seconds', Math.round((p!.scheduledTime - t0) / 1000));
    t0 = t.now();
    await chrome.alarms.create('w', { when: t0 + 90_000, periodInMinutes: 1 });
    const w = await t.quiet(() => chrome.alarms.get('w'));
    t.record('w in seconds', Math.round((w!.scheduledTime - t0) / 1000));
    t.record('alarm p', await at('p'));
    await chrome.alarms.create({ delayInMinutes: 1 });
    t.record('unnamed', await at());
    await chrome.alarms.get('missing');
    await chrome.alarms.getAll().then((all) => all.map((x) => x.name).sort());
    t0 = t.now();
    await chrome.alarms.create('a', { delayInMinutes: 10 }); // same name replaces
    const a2 = await t.quiet(() => chrome.alarms.get('a'));
    t.record('a replaced in seconds', Math.round((a2!.scheduledTime - t0) / 1000));
    await chrome.alarms.clear('a');
    await chrome.alarms.clear('a');
    await chrome.alarms.clear('never');
    await chrome.alarms.clearAll();
    await chrome.alarms.clearAll();
    await chrome.alarms.getAll();
  },
  { covers: ['alarms.get'] },
);
