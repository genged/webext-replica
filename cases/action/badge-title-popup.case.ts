import { defineCase } from '../../harness/case.js';

/** chrome.action state: global values, per-tab overrides, and errors. */
export default defineCase('action/badge-title-popup', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow();
  const [tab] = await t.createTabs(win.id!, 1);
  // Global action state outlives the case and Chrome can't unset it, so read the
  // starting values and restore them at the end: every run then starts the same.
  const start = await t.quiet(async () => ({
    text: await chrome.action.getBadgeText({}),
    title: await chrome.action.getTitle({}),
    popup: await chrome.action.getPopup({}),
    color: await chrome.action.getBadgeBackgroundColor({}),
  }));
  await chrome.action.getBadgeText({});
  await chrome.action.setBadgeText({ text: '3' });
  await chrome.action.setBadgeText({ text: 'T', tabId: tab.id });
  await chrome.action.getBadgeText({});
  await chrome.action.getBadgeText({ tabId: tab.id });
  await chrome.action.getBadgeText({ tabId: win.tabs![0].id });
  await chrome.action.setBadgeText({ tabId: tab.id });
  await chrome.action.getBadgeText({ tabId: tab.id });
  await chrome.action.getTitle({});
  await chrome.action.setTitle({ title: 'Busy' });
  await chrome.action.getTitle({});
  await chrome.action.setTitle({ title: 'Tab title', tabId: tab.id });
  await chrome.action.getTitle({ tabId: tab.id });
  await chrome.action.getPopup({});
  await chrome.action.setPopup({ popup: 'popup.html' });
  await chrome.action.getPopup({});
  await chrome.action.setPopup({ popup: '' });
  await chrome.action.getPopup({});
  await chrome.action.getBadgeBackgroundColor({});
  await chrome.action.setBadgeBackgroundColor({ color: '#ff0000' });
  await chrome.action.getBadgeBackgroundColor({});
  await chrome.action.setBadgeBackgroundColor({ color: [0, 128, 255, 255] });
  await chrome.action.getBadgeBackgroundColor({});
  await chrome.action.getBadgeTextColor({});
  await chrome.action.setBadgeTextColor({ color: '#00ff00', tabId: tab.id });
  await chrome.action.getBadgeTextColor({ tabId: tab.id });
  await chrome.action.getBadgeTextColor({});
  await chrome.action.isEnabled();
  await chrome.action.disable();
  await chrome.action.isEnabled();
  await chrome.action.isEnabled(tab.id);
  await chrome.action.enable(tab.id);
  await chrome.action.isEnabled(tab.id);
  await chrome.action.enable();
  await chrome.action.isEnabled();
  await chrome.action.getUserSettings();
  await t.attempt(() => c.action.setBadgeText({ text: 'x', tabId: 987654321 }));
  await t.attempt(() => c.action.getBadgeText({ tabId: 987654321 }));
  await t.attempt(() => c.action.setBadgeBackgroundColor({ color: 'not a color' }));
  await t.attempt(() => c.action.setTitle({}));
  await t.attempt(() => c.action.setBadgeText('x'));
  await chrome.action.setTitle({ title: '' });
  await chrome.action.getTitle({});
  await t.quiet(async () => {
    await chrome.action.setBadgeText({ text: start.text });
    await chrome.action.setTitle({ title: start.title });
    await chrome.action.setPopup({ popup: start.popup.replace(/^chrome-extension:\/\/[^/]+\//, '') });
    await chrome.action.setBadgeBackgroundColor({ color: start.color as [number, number, number, number] });
    await chrome.action.enable();
  });
});
