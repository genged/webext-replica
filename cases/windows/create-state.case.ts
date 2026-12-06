import { defineCase } from '../../harness/case.js';

/**
 * windows.create with bounds, a state or a type; windows.update's states; getAll with populate.
 * Not 'maximized' or 'minimized': the recorder's X server has no window manager, so Chrome's
 * windows stay 'normal' (SPEC.md, "Known limits of the evidence").
 */
export default defineCase('windows/create-state', async (chrome, t) => {
  const c = chrome as any;
  const made: number[] = [];
  const create = async (data: chrome.windows.CreateData) => {
    const w = await chrome.windows.create({ url: t.url('a.test'), ...data });
    if (w?.id !== undefined) made.push(w.id);
    await t.wait(300);
    return w;
  };
  await create({ left: 20, top: 30, width: 500, height: 400 });
  await create({ width: 600 });
  await create({ type: 'normal' });
  // Closed at once: a fullscreen window reports 'normal' once other windows open, which
  // without a window manager says nothing about a real desktop.
  for (const state of ['normal', 'fullscreen']) {
    const w = await create({ state } as any);
    await t.quiet(() => chrome.windows.remove(w!.id!));
  }
  await t.attempt(() => create({ state: 'maximized', width: 500 } as any));
  await t.attempt(() => create({ state: 'locked-fullscreen' } as any));
  await t.attempt(() => create({ type: 'panel' } as any));
  const w = (await create({ width: 500, height: 400 }))!;
  for (const state of ['normal', 'fullscreen', 'normal']) {
    await t.attempt(() => c.windows.update(w.id!, { state }));
    await t.wait(500);
    await chrome.windows.get(w.id!);
  }
  await t.attempt(() => c.windows.update(w.id!, { state: 'minimized', focused: true }));
  await t.attempt(() => c.windows.update(w.id!, { state: 'maximized', width: 300 }));
  await chrome.windows.update(w.id!, { drawAttention: true });
  await chrome.windows.update(w.id!, { drawAttention: false });
  await chrome.windows.getAll({ populate: true });
  await chrome.windows.getAll({ populate: false });
  await t.quiet(async () => {
    for (const id of made) await chrome.windows.remove(id).catch(() => undefined);
  });
});
