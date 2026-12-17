import { defineCase } from '../../harness/case.js';

/**
 * scripting.updateContentScripts: what each option does to a registered script, what happens
 * to the options an update leaves out, and which documents the updated script runs in.
 */
export default defineCase('scripting/update-options', async (chrome, t) => {
  const matches = ['http://upd-options.test/*'];
  const js = ['content.js'];
  const clear = () => t.quiet(() => chrome.scripting.unregisterContentScripts());
  /** Register `first` (not recorded), then apply each update in turn and read the script back. */
  const updates = async (first: Record<string, unknown>, ...list: any[]) => {
    await clear();
    await t.quiet(() => chrome.scripting.registerContentScripts([{ id: 's', matches, js, ...first } as any]));
    for (const u of list) {
      await t.attempt(() => chrome.scripting.updateContentScripts([{ id: 's', ...u }]));
      await chrome.scripting.getRegisteredContentScripts();
    }
  };

  // Each option on a script that has the defaults, then changed back, then left out.
  await updates({}, { allFrames: true }, {}, { allFrames: false }, {});
  await updates({}, { matchOriginAsFallback: true }, {}, { matchOriginAsFallback: false }, {});
  await updates({}, { persistAcrossSessions: true }, {}, { persistAcrossSessions: false }, {});
  await updates({ persistAcrossSessions: false }, {}, { persistAcrossSessions: true }, { allFrames: true });
  await updates({}, { runAt: 'document_start' }, {}, { runAt: 'document_end' }, {}, { runAt: 'document_idle' }, {});
  await updates({}, { world: 'MAIN' }, {}, { world: 'ISOLATED' }, {});

  // A script registered with every option: an update that names one keeps the others, or not.
  const every = {
    allFrames: true,
    css: ['style.css'],
    excludeMatches: ['http://upd-options.test/no*'],
    matchOriginAsFallback: true,
    persistAcrossSessions: true,
    runAt: 'document_start',
    world: 'MAIN',
  };
  for (const u of [{}, { allFrames: false }, { runAt: 'document_idle' }, { world: 'ISOLATED' }, { js: ['content.js', 'content.js'] }, { matches: ['http://other.test/*'] }]) await updates(every, u);
  await updates({}, every, {});

  // matchOriginAsFallback needs patterns with the path '*': the script's own and the update's together.
  await updates({ matches: ['http://upd-options.test/path'] }, { matches, matchOriginAsFallback: true }, { matches: ['http://upd-options.test/path'] }, { matches: ['http://upd-options.test/path'], matchOriginAsFallback: false });

  // Values the schema refuses.
  await updates({}, { runAt: 'document_later' }, { world: 'USER_SCRIPT' }, { allFrames: 'yes' }, { persistAcrossSessions: 1 }, { matchOriginAsFallback: null, runAt: null, world: null, allFrames: null });

  // Several scripts in one call, an empty list, and one refused among good ones.
  await clear();
  await t.quiet(() => chrome.scripting.registerContentScripts(['a', 'b', 'c'].map((id) => ({ id, matches, js }))));
  const all = async (...scripts: any[]) => {
    await t.attempt(() => chrome.scripting.updateContentScripts(scripts));
    await chrome.scripting.getRegisteredContentScripts();
  };
  await all();
  await all({ id: 'b', runAt: 'document_start' }, { id: 'a', world: 'MAIN' });
  await all({ id: 'a', world: 'ISOLATED' }, { id: 'gone', world: 'MAIN' });
  await all({ id: 'c', allFrames: true }, { id: 'b', matches: ['bad'] });
  await clear();

  // Where an updated script runs. A page that is already open keeps what was injected into it.
  const win = await t.createWindow({ host: 'page.test' });
  const tabId = win.tabs![0].id!;
  const ask = (value: string) => t.attempt(() => chrome.tabs.sendMessage(tabId, { op: 'echo', value }));
  const visit = async (path: string) => {
    await t.quiet(() => chrome.tabs.update(tabId, { url: t.url('upd-options.test', path) }));
    await t.waitForLoad(tabId);
    await t.wait(400);
    await ask(path);
  };
  await chrome.scripting.registerContentScripts([{ id: 's', matches, js }]);
  await visit('/registered');
  // content.js answers only from the ISOLATED world (scripting/register-injects), so an answer
  // after `world: 'MAIN'` means the update left the script's world alone.
  await chrome.scripting.updateContentScripts([{ id: 's', world: 'MAIN' } as any]);
  await ask('/registered, after the update');
  await visit('/main');
  await chrome.scripting.updateContentScripts([{ id: 's', world: 'ISOLATED' } as any]);
  await ask('/main, after the update');
  await visit('/isolated');
  await chrome.scripting.updateContentScripts([{ id: 's', excludeMatches: ['http://upd-options.test/no*'] } as any]);
  await visit('/no');
  await visit('/yes');
  await chrome.scripting.updateContentScripts([{ id: 's', matches: ['http://other.test/*'] } as any]);
  await visit('/yes');
  await clear();
});
