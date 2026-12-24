import { defineCase } from '../../harness/case.js';

/** Every content setting type: set a rule, read it back, list resource identifiers, clear. */
export default defineCase('contentSettings/each-type', async (chrome, t) => {
  const cs = chrome.contentSettings as any;
  const value: Record<string, string> = {
    autoVerify: 'block', automaticDownloads: 'block', camera: 'block', clipboard: 'block', cookies: 'block', fullscreen: 'allow',
    images: 'block', javascript: 'block', location: 'block', microphone: 'block', mouselock: 'allow', notifications: 'block',
    plugins: 'block', popups: 'allow', sound: 'block', unsandboxedPlugins: 'block',
  };
  for (const [type, setting] of Object.entries(value)) {
    await t.attempt(() => cs[type].set({ primaryPattern: 'https://each.test/*', setting }));
    await cs[type].get({ primaryUrl: 'https://each.test/' });
    await t.attempt(() => cs[type].set({ primaryPattern: '<all_urls>', setting }));
    await cs[type].get({ primaryUrl: 'https://each.test/' });
    await cs[type].getResourceIdentifiers();
    await cs[type].clear({});
    await cs[type].get({ primaryUrl: 'https://each.test/' });
  }
  // Blocking sound everywhere marks every open tab: mutedInfo keeps reason 'user', also after the
  // clear. Replace the tabs, or cases that run later in this Chrome see it (windows/create-state).
  await t.quiet(async () => {
    for (const tab of await chrome.tabs.query({})) {
      await chrome.tabs.create({ windowId: tab.windowId, url: 'about:blank' });
      await chrome.tabs.remove(tab.id!);
    }
  });
});
