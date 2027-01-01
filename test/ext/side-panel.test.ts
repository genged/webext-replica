import { expect, test } from 'vitest';
import { createReplica, UnverifiedError } from '../../src/index.js';

const manifest = { manifest_version: 3, name: 'panel', version: '1', permissions: ['sidePanel'], side_panel: { default_path: 'panel.html' } };

test("opening or closing an inactive tab's own panel is refused: only recorded for the active tab", async () => {
  const r = createReplica({ manifest });
  const win = await r.seed.window([{ url: 'https://a.test/', active: true }, { url: 'https://b.test/' }]);
  const [first, second] = win.tabs.map((t) => t.id!);
  const { sidePanel, tabs } = r.chrome;
  await sidePanel.setOptions({ tabId: first, path: 'first.html' });
  await sidePanel.setOptions({ tabId: second, path: 'second.html' });

  await tabs.update(first, { active: true });
  await expect(r.user.gesture(() => sidePanel.open({ tabId: second }))).rejects.toThrow(UnverifiedError);
  await r.user.gesture(() => sidePanel.open({ tabId: first }));
  await tabs.update(second, { active: true });
  await expect(sidePanel.close({ tabId: first })).rejects.toThrow(UnverifiedError);
  await sidePanel.close({ tabId: second }); // not open: nothing to do
  expect(r.takeBlocked()).toHaveLength(2);

  await tabs.update(first, { active: true });
  await sidePanel.close({ tabId: first });
  expect(await r.chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL' as chrome.runtime.ContextType] })).toEqual([]);
});
