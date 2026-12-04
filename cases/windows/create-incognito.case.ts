import { defineCase } from '../../harness/case.js';

/**
 * windows.create({ incognito: true }) from an extension that isn't allowed in incognito.
 * The extension can't see or close the incognito windows, so the case runs on its own profile.
 */
export default defineCase('windows/create-incognito', async (chrome, t) => {
  const win = await t.createWindow();
  for (const ev of [chrome.windows.onCreated, chrome.windows.onFocusChanged, chrome.windows.onRemoved, chrome.tabs.onCreated, chrome.tabs.onActivated]) t.listen(ev);
  await t.attempt(() => chrome.windows.create({ incognito: true, tabId: win.tabs![0].id! }));
  await t.attempt(() => chrome.windows.create({ incognito: true, url: t.url('secret.test') }));
  await t.settle();
  await chrome.windows.getAll();
  await t.attempt(() => chrome.windows.getLastFocused());
  await t.attempt(() => chrome.windows.getCurrent());
  await chrome.tabs.query({ url: '*://secret.test/*' });
  // A second one, while the first has focus.
  await t.attempt(() => chrome.windows.create({ incognito: true }));
  await chrome.windows.getAll();
  // Focus comes back to a window the extension can see, then leaves again.
  await chrome.windows.update(win.id!, { focused: true });
  await t.settle();
  await t.attempt(() => chrome.windows.getLastFocused());
  await t.attempt(() => chrome.windows.create({ incognito: true, url: [t.url('secret.test'), t.url('other.test')], type: 'popup' }));
  await t.attempt(() => chrome.windows.create({ incognito: false, url: t.url('plain.test') }));
}, { freshProfile: true });
