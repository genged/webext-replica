import { defineCase } from '../../harness/case.js';

/**
 * Where and when a script changed by userScripts.update runs: its code messages the worker.
 * A page that is already open doesn't get the changed script.
 */
export default defineCase('userScripts/update-injects', async (chrome, t) => {
  const us = chrome.userScripts;
  const win = await t.createWindow();
  const tabId = win.tabs![0].id!;
  const messages: unknown[] = [];
  const receive = (message: unknown) => void messages.push(message);
  const say = (text: string) => [{ code: `chrome.runtime.sendMessage(${JSON.stringify(text)})` }];
  const visit = async (path: string) => {
    await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('upd.test', path) }));
    await t.waitForLoad(tabId);
    await t.wait(400);
    t.record(path, messages.splice(0));
  };
  const update = async (...scripts: any[]) => {
    await us.update(scripts);
    await t.wait(300);
    t.record('the open page, after the update', messages.splice(0));
  };
  chrome.runtime.onUserScriptMessage.addListener(receive);
  try {
    await us.configureWorld({ messaging: true });
    await us.register([{ id: 's', matches: ['http://upd.test/*'], js: say('first') }]);
    await visit('/registered');
    await update({ id: 's', js: say('second') });
    await visit('/js');
    await update({ id: 's', js: [...say('one'), ...say('two')] });
    await visit('/two-sources');

    // An update replaces match patterns. The globs it names change nothing, whether or not the
    // script was registered with some.
    await update({ id: 's', js: say('ran'), matches: ['http://upd.test/only*'] });
    await visit('/other');
    await visit('/only');
    await update({ id: 's', includeGlobs: ['*glob-?'] });
    await visit('/glob-1');
    await visit('/only');
    await visit('/glob-12');
    await update({ id: 's', excludeGlobs: ['*only-skip*'] });
    await visit('/only-skip');
    await visit('/only-this');
    await update({ id: 's', includeGlobs: [], excludeGlobs: [] });
    await visit('/glob-1');
    await visit('/only-skip');
    await update({ id: 's', matches: ['http://upd.test/*'], excludeMatches: ['http://upd.test/no*'] });
    await visit('/no');
    await visit('/yes');
    await us.unregister();
    await us.register([{ id: 's', matches: ['http://upd.test/only*'], includeGlobs: ['*glob-?'], excludeGlobs: ['*skip*'], js: say('ran') }]);
    await update({ id: 's', includeGlobs: ['*other*'], excludeGlobs: ['*only-this*'] });
    await visit('/glob-1');
    await visit('/other');
    await visit('/only-skip');
    await visit('/only-this');
    await us.unregister();
    await us.register([{ id: 's', matches: ['http://upd.test/*'], js: say('ran') }]);

    // The page's own world has no chrome.runtime to send with.
    await update({ id: 's', world: 'MAIN' });
    await visit('/main');
    await update({ id: 's', world: 'USER_SCRIPT' });
    await visit('/user-script');

    // Only the world named 'named' may send messages, then only the default one.
    await us.resetWorldConfiguration();
    await us.configureWorld({ worldId: 'named', messaging: true });
    await visit('/default-world');
    await update({ id: 's', worldId: 'named' });
    await visit('/named-world');
    await us.configureWorld({ messaging: true });
    await us.resetWorldConfiguration('named');
    await visit('/named-world-reset');
    await update({ id: 's', worldId: '' });
    await visit('/default-world-again');

    // The scripts of one call run in the order of their IDs, and an updated script runs after
    // the ones that weren't. getScripts lists them in the order of the call instead.
    const order = async (label: string) => {
      const listed = await t.quiet(() => us.getScripts());
      t.record('getScripts', listed.map((s) => s.id));
      await visit(label);
    };
    const registerAll = async (...ids: string[]) => {
      await us.unregister();
      await us.register(ids.map((id) => ({ id, matches: ['http://upd.test/*'], js: say(id) })));
    };
    await registerAll('d', 'b', 'e', 'a', 'B', 'c');
    await order('/registered-together');
    await update({ id: 'e', allFrames: true }, { id: 'b', allFrames: true });
    await order('/updated-e-b');
    await update({ id: 'a' });
    await order('/updated-a');
    await registerAll('b');
    await us.register([{ id: 'a', matches: ['http://upd.test/*'], js: say('a') }]);
    await order('/registered-apart');

    // runAt comes first, whatever order the scripts are in.
    await registerAll('a', 'b', 'c');
    await update({ id: 'c', runAt: 'document_start' }, { id: 'b', runAt: 'document_end' });
    await order('/c-b-a');
    await update({ id: 'c', runAt: 'document_idle' }, { id: 'b', runAt: 'document_idle' }, { id: 'a', runAt: 'document_start' });
    await order('/a-first');
    await update({ id: 'a', runAt: 'document_idle' });
    await order('/same-time-after-updates');
  } finally {
    chrome.runtime.onUserScriptMessage.removeListener(receive);
    await t.quiet(() => us.unregister());
    await t.quiet(() => us.resetWorldConfiguration('named'));
    await t.quiet(() => us.resetWorldConfiguration());
  }
}, { userScripts: true, covers: ['runtime.onUserScriptMessage'] });
