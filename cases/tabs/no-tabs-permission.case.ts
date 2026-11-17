import { defineCase } from '../../harness/case.js';

/** Without "tabs", Tab objects carry url/title only for tabs a host permission covers (http://a.test/*). */
export default defineCase(
  'tabs/no-tabs-permission',
  async (chrome, t) => {
    const win = await t.createWindow({ host: 'b.test' });
    const [a] = await t.createTabs(win.id!, 2, { hosts: ['a.test', 'c.test'] });
    t.listen(chrome.tabs.onUpdated);
    await chrome.tabs.query({ windowId: win.id });
    await chrome.tabs.query({ windowId: win.id, url: '*://*/*' });
    await chrome.tabs.query({ windowId: win.id, title: '*' });
    await chrome.tabs.update(a.id!, { url: t.url('c.test', '/x') });
    await t.waitForLoad(a.id!);
    await chrome.tabs.get(a.id!);
    t.record('has storage', typeof chrome.storage);
    t.record('has alarms', typeof (chrome as any).alarms);
  },
  { extension: 'minimal' },
);
