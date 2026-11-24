import { defineCase } from '../../harness/case.js';

const TYPES = [
  'autoVerify', 'automaticDownloads', 'camera', 'clipboard', 'cookies', 'fullscreen', 'images', 'javascript', 'location',
  'microphone', 'mouselock', 'notifications', 'plugins', 'popups', 'sound', 'unsandboxedPlugins',
] as const;

/** chrome.contentSettings: each type's default, rules and their precedence, clear, and errors. */
export default defineCase('contentSettings/basics', async (chrome, t) => {
  const cs = chrome.contentSettings as any;
  await t.quiet(async () => {
    for (const k of TYPES) await cs[k].clear({});
  });
  t.record('types', Object.keys(cs).sort());
  for (const k of TYPES) await t.attempt(() => cs[k].get({ primaryUrl: 'https://a.test/' }));
  await cs.cookies.getResourceIdentifiers();
  await cs.plugins.getResourceIdentifiers();

  // Rules: the most specific pattern wins, whatever the order they were set in.
  await cs.javascript.set({ primaryPattern: '<all_urls>', setting: 'block' });
  await cs.javascript.set({ primaryPattern: 'https://a.test/*', setting: 'allow' });
  await cs.javascript.set({ primaryPattern: 'https://*.a.test/*', setting: 'block' });
  for (const u of ['https://a.test/', 'https://a.test/x', 'https://sub.a.test/', 'http://a.test/', 'https://b.test/', 'chrome://settings', 'file:///tmp/x']) {
    await cs.javascript.get({ primaryUrl: u });
  }
  await cs.javascript.set({ primaryPattern: 'https://a.test/*', setting: 'block' });
  await cs.javascript.get({ primaryUrl: 'https://a.test/' });
  await cs.javascript.clear({});
  await cs.javascript.get({ primaryUrl: 'https://a.test/' });

  // Values each type accepts.
  await t.attempt(() => cs.cookies.set({ primaryPattern: 'https://a.test/*', setting: 'session_only' }));
  await cs.cookies.get({ primaryUrl: 'https://a.test/' });
  await t.attempt(() => cs.javascript.set({ primaryPattern: 'https://a.test/*', setting: 'session_only' }));
  await t.attempt(() => cs.javascript.set({ primaryPattern: 'https://a.test/*', setting: 'ask' }));
  await t.attempt(() => cs.notifications.set({ primaryPattern: 'https://a.test/*', setting: 'ask' }));
  await t.attempt(() => cs.fullscreen.set({ primaryPattern: 'https://a.test/*', setting: 'block' }));
  await t.attempt(() => cs.plugins.set({ primaryPattern: 'https://a.test/*', setting: 'block' }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*', setting: 'nope' }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*', setting: 1 }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*' }));

  // Patterns.
  await t.attempt(() => cs.images.set({ primaryPattern: 'not a pattern', setting: 'block' }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/path/*', setting: 'block' }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*', secondaryPattern: 'https://b.test/*', setting: 'block' }));
  await t.attempt(() => cs.cookies.set({ primaryPattern: 'https://a.test/*', secondaryPattern: 'https://b.test/*', setting: 'block' }));
  await t.attempt(() => cs.cookies.get({ primaryUrl: 'https://a.test/', secondaryUrl: 'https://b.test/' }));
  await t.attempt(() => cs.cookies.get({ primaryUrl: 'https://a.test/', secondaryUrl: 'https://c.test/' }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test:8080/*', setting: 'block' }));
  await t.attempt(() => cs.images.get({ primaryUrl: 'https://a.test:8080/' }));
  await t.attempt(() => cs.images.get({ primaryUrl: 'https://a.test/' }));
  await t.attempt(() => cs.images.set({ primaryPattern: '*://*/*', setting: 'block' }));
  await t.attempt(() => cs.images.get({ primaryUrl: 'http://z.test/' }));
  await t.attempt(() => cs.images.get({ primaryUrl: 'not a url' }));

  // Scopes and incognito.
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*', setting: 'block', scope: 'incognito_session_only' }));
  await t.attempt(() => cs.images.get({ primaryUrl: 'https://a.test/', incognito: true }));
  await t.attempt(() => cs.images.clear({ scope: 'incognito_session_only' }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*', setting: 'block', resourceIdentifier: { id: 'x' } }));

  // Which argument error comes first.
  await t.attempt(() => cs.images.set({ setting: 'nope' }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*', setting: 'block', bogus: 1 }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*', setting: 'nope', bogus: 1 }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'https://a.test/*', setting: undefined }));
  await t.attempt(() => cs.images.set({ primaryPattern: 'not a pattern', setting: 'nope' }));
  await t.attempt(() => cs.images.get({}));
  await t.attempt(() => cs.images.clear());
  // Deprecated types with bad patterns and incognito.
  await t.attempt(() => cs.fullscreen.set({ primaryPattern: 'not a pattern', setting: 'allow' }));
  await t.attempt(() => cs.fullscreen.set({ primaryPattern: 'https://a.test/*', setting: 'nope' }));
  await t.attempt(() => cs.fullscreen.get({ primaryUrl: 'not a url' }));
  await t.attempt(() => cs.fullscreen.get({ primaryUrl: 'https://a.test/', incognito: true }));

  await t.quiet(async () => {
    for (const k of TYPES) await cs[k].clear({});
  });
});
