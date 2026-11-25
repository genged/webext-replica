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
});
