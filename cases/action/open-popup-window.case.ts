import { defineCase } from '../../harness/case.js';

/**
 * action.openPopup's options.windowId: the focused window, a window that isn't focused, and a
 * window that doesn't exist, with a popup set for one tab only or for every tab.
 *
 * Nothing is asked once a popup is open: under the recorder's X server (no window manager)
 * the popup takes the focus from every browser window, which a desktop wouldn't show.
 */
export default defineCase('action/open-popup-window', async (chrome, t) => {
  const c = chrome as any;
  const back = await t.createWindow({ host: 'back.test' });
  const front = await t.createWindow({ host: 'front.test' }); // the last one created has focus
  const backTab = back.tabs![0].id!;
  const focused = async (label: string) => {
    const [b, f] = await t.quiet(() => Promise.all([chrome.windows.get(back.id!), chrome.windows.get(front.id!)]));
    t.record(label, { back: b.focused, front: f.focused });
  };
  const popups = async (label: string) => t.record(label, (await t.quiet(() => chrome.runtime.getContexts({ contextTypes: ['POPUP' as any] }))).length);
  await focused('focus');
  // No popup anywhere.
  await t.attempt(() => c.action.openPopup({ windowId: front.id }));
  await t.attempt(() => c.action.openPopup({ windowId: back.id }));
  await t.attempt(() => c.action.openPopup({ windowId: front.id! + 1000 }));
  await t.attempt(() => c.action.openPopup({ windowId: -1 }));
  await t.attempt(() => c.action.openPopup({ windowId: '1' }));
  await t.attempt(() => c.action.openPopup({ window: 1 }));
  // A popup on the unfocused window's tab only.
  await chrome.action.setPopup({ tabId: backTab, popup: 'options.html' });
  await t.attempt(() => c.action.openPopup({ windowId: front.id }));
  await t.attempt(() => c.action.openPopup());
  await t.attempt(() => c.action.openPopup({ windowId: back.id }));
  await t.wait(500);
  await focused('focus after asking for the unfocused window');
  await popups('popups open');
  // The user (here, the extension) brings that window to the front.
  await t.quiet(() => chrome.windows.update(back.id!, { focused: true }));
  await t.wait(500);
  await focused('focus after windows.update');
  await t.attempt(() => c.action.openPopup({ windowId: front.id }));
  await t.attempt(() => c.action.openPopup({ windowId: back.id }));
  await t.wait(500);
  await popups('popups open');
  // Closing the window closes its popup. Then the same for the window that is left, named as
  // "the current window".
  await t.quiet(() => chrome.windows.remove(back.id!));
  await t.quiet(() => chrome.windows.update(front.id!, { focused: true }));
  await t.wait(500);
  await popups('popups open after closing the window');
  await t.attempt(() => c.action.openPopup({ windowId: back.id }));
  await t.attempt(() => c.action.openPopup({ windowId: -2 })); // WINDOW_ID_CURRENT
  await chrome.action.setPopup({ popup: 'options.html' });
  await t.attempt(() => c.action.openPopup({ windowId: -2 }));
  await t.wait(500);
  await popups('popups open');
  await chrome.action.setPopup({ popup: '' });
});
