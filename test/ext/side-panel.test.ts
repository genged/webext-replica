import { expect, test } from 'vitest';
import { createReplica, UnverifiedError } from '../../src/index.js';

const manifest = { manifest_version: 3, name: 'panel', version: '1', permissions: ['sidePanel'], side_panel: { default_path: 'panel.html' } };

test("an inactive tab's own panel: opening it is refused, and closing it while none shows", async () => {
  const r = createReplica({ manifest });
  const win = await r.seed.window([{ url: 'https://a.test/', active: true }, { url: 'https://b.test/' }]);
  const [first, second] = win.tabs.map((t) => t.id!);
  const { sidePanel, tabs } = r.chrome;
  await sidePanel.setOptions({ tabId: first, path: 'first.html' });
  await tabs.update(second, { active: true });
  await expect(r.user.gesture(() => sidePanel.open({ tabId: first }))).rejects.toThrow(UnverifiedError);
  await sidePanel.close({ tabId: first }); // not open: nothing to do

  await tabs.update(first, { active: true });
  await r.user.gesture(() => sidePanel.open({ tabId: first }));
  await tabs.update(second, { active: true }); // opens the window's
  await sidePanel.close({ windowId: win.id! });
  await expect(sidePanel.close({ tabId: first })).rejects.toThrow(UnverifiedError);
  expect(r.takeBlocked()).toHaveLength(2);

  await tabs.update(first, { active: true });
  await sidePanel.close({ tabId: first });
  expect(await r.chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL' as chrome.runtime.ContextType] })).toEqual([]);
});

test('a new active tab shows the window\'s panel in place of a tab\'s own', async () => {
  const r = createReplica({ manifest });
  const win = await r.seed.window([{ url: 'https://a.test/', active: true }]);
  const first = win.tabs[0].id!;
  const { sidePanel, tabs } = r.chrome;
  const events: string[] = [];
  sidePanel.onOpened.addListener((i) => void events.push(`opened ${i.path}`));
  sidePanel.onClosed.addListener((i) => void events.push(`closed ${i.path}`));
  await sidePanel.setOptions({ tabId: first, path: 'first.html' });
  await r.user.gesture(() => sidePanel.open({ tabId: first }));
  await tabs.create({ windowId: win.id!, url: 'https://b.test/' });
  await tabs.remove(first);
  expect(events).toEqual(['opened /first.html', 'opened /panel.html', 'closed /first.html']);
});
