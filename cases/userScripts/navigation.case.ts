import { defineCase } from '../../harness/case.js';

/** Registered inline scripts message the worker from matching top-level documents. */
export default defineCase('userScripts/navigation', async (chrome, t) => {
  const us = chrome.userScripts;
  const win = await t.createWindow();
  const tabId = win.tabs![0].id!;
  const messages: unknown[] = [];
  const receive = (message: unknown, sender: chrome.runtime.MessageSender) => {
    messages.push({ message, tabId: sender.tab?.id, frameId: sender.frameId, documentId: sender.documentId, url: sender.url });
  };
  chrome.runtime.onUserScriptMessage.addListener(receive);
  try {
    await us.configureWorld({ messaging: true });
    await us.register([{
      id: 'marker',
      matches: ['http://inline.test/*'],
      excludeMatches: ['http://inline.test/excluded'],
      js: [{ code: 'chrome.runtime.sendMessage("ready")' }],
    }]);
    const visit = async (path: string) => {
      await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('inline.test', path) }));
      await t.waitForLoad(tabId);
      await t.wait(300);
      const frame = await chrome.webNavigation.getFrame({ tabId, frameId: 0 });
      t.record(path, { documentId: frame!.documentId, messages: messages.splice(0) });
    };
    await visit('/first');
    await visit('/excluded');
    await visit('/second');
    await us.resetWorldConfiguration();
    await visit('/messaging-disabled');
    await us.configureWorld({ worldId: 'named', messaging: true });
    await us.unregister({ ids: ['marker'] });
    await us.register([{
      id: 'marker', matches: ['http://inline.test/match-*'], includeGlobs: ['*glob-?'], excludeGlobs: ['*skip*'],
      worldId: 'named', js: [{ code: 'chrome.runtime.sendMessage("filtered")' }],
    }]);
    await visit('/glob-1');
    await visit('/match-only');
    await visit('/match-skip');
    await visit('/glob-12');
    await visit('/match-glob-1');
    await us.unregister({ ids: ['marker'] });
    await visit('/match-glob-2');
  } finally {
    chrome.runtime.onUserScriptMessage.removeListener(receive);
    await t.quiet(() => us.unregister());
    await us.resetWorldConfiguration('named');
    await us.resetWorldConfiguration();
  }
}, { userScripts: true, covers: ['runtime.onUserScriptMessage'] });
