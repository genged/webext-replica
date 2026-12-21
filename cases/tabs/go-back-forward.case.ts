import { defineCase } from '../../harness/case.js';

/**
 * tabs.goBack and tabs.goForward with a tabId, in the active tab and a background one.
 * A real key press gives first.test user activation, so its entry stays in the Back list;
 * second.test never has one, so Back and Forward both skip its entry (Chrome's history
 * manipulation intervention). Past either end, both fail. A tab that doesn't exist fails too.
 */
export default defineCase('tabs/go-back-forward', async (chrome, t) => {
  const win = await t.createWindow({ host: 'first.test' });
  const tabId = win.tabs![0].id!;
  const go = async (host: string) => {
    await chrome.tabs.update(tabId, { url: t.url(host) });
    await t.waitForLoad(tabId);
  };
  const move = async (fn: (id: number) => Promise<void>) => {
    await fn(tabId);
    await t.waitForLoad(tabId);
    await chrome.tabs.get(tabId);
  };
  await t.host({ op: 'keys', keys: 'a' });
  await go('second.test');
  await go('third.test');
  await move(chrome.tabs.goBack); // over second.test to first.test
  await t.attempt(() => chrome.tabs.goBack(tabId));
  await move(chrome.tabs.goForward); // over second.test to third.test
  await t.attempt(() => chrome.tabs.goForward(tabId));
  // The same tab in the background, while another tab is active.
  const [other] = await t.createTabs(win.id!, 1);
  await chrome.tabs.update(other.id!, { active: true });
  await move(chrome.tabs.goBack);
  await move(chrome.tabs.goForward);
  await chrome.tabs.get(other.id!);
  await t.attempt(() => chrome.tabs.goBack(other.id!));
  await t.attempt(() => chrome.tabs.goBack(987654321));
  await t.attempt(() => chrome.tabs.goForward(987654321));
}, { ordering: { perTab: [] } });
