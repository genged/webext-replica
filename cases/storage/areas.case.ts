import { defineCase } from '../../harness/case.js';

/** The same operations on every storage area, with each area's onChanged listened. */
export default defineCase('storage/areas', async (chrome, t) => {
  for (const name of ['local', 'sync', 'session'] as const) {
    const area = chrome.storage[name];
    t.listen(area.onChanged);
    await area.set({ k1: name, k2: [1, 2] });
    await area.get('k1');
    await area.get(null);
    await area.getKeys();
    await area.getBytesInUse(null);
    await area.remove('k1');
    await area.clear();
    await area.get(null);
    await area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' as any });
  }
  const m = chrome.storage.managed;
  t.listen(m.onChanged);
  await m.get(null);
  await m.getKeys();
  await m.getBytesInUse(null);
  await t.attempt(() => m.remove('x'));
  await t.attempt(() => m.clear());
  await t.attempt(() => m.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' as any }));
});
