import { defineCase } from '../../harness/case.js';

export default defineCase('windows/create-remove', async (chrome, t) => {
  t.listen(chrome.windows.onCreated);
  t.listen(chrome.windows.onRemoved);
  t.listen(chrome.tabs.onRemoved);
  const w = (await chrome.windows.create({ url: [t.url('one.test'), t.url('two.test')] }))!;
  await t.quiet(async () => {
    for (let i = 0; i < 100; i++) {
      const tabs = await chrome.tabs.query({ windowId: w.id });
      if (tabs.every((x) => x.status === 'complete')) break;
      await t.settle();
    }
  });
  await chrome.windows.get(w.id!, { populate: true });
  await chrome.windows.remove(w.id!);
  await t.attempt(() => chrome.windows.get(w.id!));
  await t.attempt(() => chrome.windows.remove(w.id!));
});
