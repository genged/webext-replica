import { defineCase } from '../../harness/case.js';

/**
 * action.disable(tabId) and action.getPopup({ tabId }): a tab's own enabled state and popup
 * next to the global ones, what a fragment change, a reload, a navigation and a failed one
 * do to a tab's own action state, and the errors.
 */
export default defineCase('action/disable-tab', async (chrome, t) => {
  const c = chrome as any;
  const win = await t.createWindow();
  const [a, b] = await t.createTabs(win.id!, 2);
  const loaded = (tabId: number) =>
    t.quiet(async () => {
      for (let i = 0; i < 100; i++) {
        if ((await chrome.tabs.get(tabId)).status === 'complete') break;
        await t.settle();
      }
    });

  // One tab disabled: the other tab and the global state stay enabled.
  await chrome.action.disable(a.id);
  await chrome.action.isEnabled(a.id);
  await chrome.action.isEnabled(b.id);
  await chrome.action.isEnabled();
  // Disabling twice, then enabling once.
  await chrome.action.disable(a.id);
  await chrome.action.enable(a.id);
  await chrome.action.isEnabled(a.id);
  // A global enable() or disable() against a tab's own state.
  await chrome.action.disable(a.id);
  await chrome.action.enable();
  await chrome.action.isEnabled(a.id);
  await chrome.action.enable(b.id);
  await chrome.action.disable();
  await chrome.action.isEnabled(a.id);
  await chrome.action.isEnabled(b.id);
  await chrome.action.isEnabled();
  await chrome.action.enable();
  await chrome.action.isEnabled(a.id);
  await chrome.action.isEnabled(b.id);
  // A tab enabled after its own disable, then a global disable().
  await chrome.action.enable(a.id);
  await chrome.action.disable();
  await chrome.action.isEnabled(a.id);
  await chrome.action.enable();
  await chrome.action.disable(a.id);

  // A tab's own popup: other tabs and the global value don't see it.
  await chrome.action.getPopup({ tabId: a.id });
  await chrome.action.setPopup({ popup: 'popup.html', tabId: a.id });
  await chrome.action.getPopup({ tabId: a.id });
  await chrome.action.getPopup({ tabId: b.id });
  await chrome.action.getPopup({});
  // A global popup shows in tabs without their own.
  await chrome.action.setPopup({ popup: 'page.html' });
  await chrome.action.getPopup({ tabId: a.id });
  await chrome.action.getPopup({ tabId: b.id });
  // An empty popup for a tab, under a global one.
  await chrome.action.setPopup({ popup: '', tabId: a.id });
  await chrome.action.getPopup({ tabId: a.id });
  await chrome.action.setPopup({ popup: 'popup.html', tabId: a.id });

  // The tab's own state across a fragment change, a reload and a navigation.
  await chrome.action.setBadgeText({ text: 'T', tabId: a.id });
  await chrome.action.setTitle({ title: 'Tab title', tabId: a.id });
  await chrome.action.setBadgeBackgroundColor({ color: '#ff0000', tabId: a.id });
  await chrome.action.setBadgeTextColor({ color: '#00ff00', tabId: a.id });
  const state = async () => {
    await chrome.action.isEnabled(a.id);
    await chrome.action.getPopup({ tabId: a.id });
    await chrome.action.getBadgeText({ tabId: a.id });
    await chrome.action.getTitle({ tabId: a.id });
    await chrome.action.getBadgeBackgroundColor({ tabId: a.id });
    await chrome.action.getBadgeTextColor({ tabId: a.id });
  };
  await state();
  await t.host({ op: 'pageScript', tabId: a.id!, action: 'hash', url: 'part' });
  await state();
  await t.quiet(() => chrome.tabs.reload(a.id!));
  await loaded(a.id!);
  await state();
  await chrome.action.disable(a.id);
  await chrome.action.setPopup({ popup: 'popup.html', tabId: a.id });
  await t.quiet(() => chrome.tabs.update(a.id!, { url: t.url('next.test', '/page') }));
  await loaded(a.id!);
  await state();
  // A navigation that fails.
  await chrome.action.disable(a.id);
  await chrome.action.setPopup({ popup: 'popup.html', tabId: a.id });
  await chrome.action.setBadgeText({ text: 'F', tabId: a.id });
  await t.quiet(() => chrome.tabs.update(a.id!, { url: t.url('fail.test') }));
  await loaded(a.id!);
  await state();
  // A tab that was enabled under a global disable(), navigated.
  await chrome.action.disable();
  await chrome.action.enable(b.id);
  await chrome.action.isEnabled(b.id);
  await t.quiet(() => chrome.tabs.update(b.id!, { url: t.url('next.test', '/other') }));
  await loaded(b.id!);
  await chrome.action.isEnabled(b.id);
  await chrome.action.enable();

  // Errors: a tab that doesn't exist, a closed tab, and wrong types.
  await t.attempt(() => chrome.action.disable(987654321));
  await t.attempt(() => chrome.action.enable(987654321));
  await t.attempt(() => chrome.action.isEnabled(987654321));
  await t.attempt(() => chrome.action.getPopup({ tabId: 987654321 }));
  await t.attempt(() => chrome.action.setPopup({ popup: 'popup.html', tabId: 987654321 }));
  await chrome.action.disable(b.id);
  await t.quiet(() => chrome.tabs.remove(b.id!));
  await t.attempt(() => chrome.action.isEnabled(b.id));
  await t.attempt(() => chrome.action.disable(b.id));
  await t.attempt(() => c.action.disable('1'));
  await t.attempt(() => c.action.disable({ tabId: a.id }));
  await t.attempt(() => c.action.disable(-1));
  await t.attempt(() => c.action.disable(null));
  await chrome.action.isEnabled();
  await chrome.action.isEnabled(a.id);
  await t.attempt(() => c.action.getPopup({ tabId: '1' }));
  await t.attempt(() => c.action.getPopup());

  await t.quiet(async () => {
    await chrome.action.setPopup({ popup: '' });
    await chrome.action.enable();
  });
});
