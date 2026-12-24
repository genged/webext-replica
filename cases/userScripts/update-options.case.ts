import { defineCase } from '../../harness/case.js';

/**
 * userScripts.update (and register, which takes the same options): what each option does to a
 * registered script, what happens to the options an update leaves out, and what is refused.
 */
export default defineCase('userScripts/update-options', async (chrome, t) => {
  const us = chrome.userScripts;
  const matches = ['http://upd.test/*'];
  const js = [{ code: '1' }];
  const clear = () => t.quiet(() => us.unregister());
  /** Register `first`, then apply each update in turn and read the script back. */
  const updates = async (first: Record<string, unknown>, ...list: any[]) => {
    await clear();
    await t.attempt(() => us.register([{ id: 's', matches, js, ...first } as any]));
    for (const u of list) {
      await t.attempt(() => us.update([{ id: 's', ...u }]));
      await us.getScripts();
    }
  };

  // Each option on a script that has the defaults, then changed back, then left out.
  await updates({}, { allFrames: true }, {}, { allFrames: false }, {});
  await updates({}, { runAt: 'document_start' }, {}, { runAt: 'document_end' }, {}, { runAt: 'document_idle' }, {});
  await updates({}, { world: 'MAIN' }, {}, { world: 'USER_SCRIPT' }, {});
  await updates({}, { worldId: 'one' }, {}, { worldId: 'two' }, { worldId: '' }, {});
  await updates({}, { js: [{ code: '2' }] }, {}, { js: [{ file: 'content.js' }] }, { js: [{ code: '3' }, { file: 'content.js' }] });
  await updates({}, { matches: ['http://other.test/*'] }, {}, { matches: ['http://a.test/*', 'http://b.test/*'] });
  await updates({}, { includeGlobs: ['*one*'] }, {}, { includeGlobs: ['*two*', '*three*'] }, { includeGlobs: [] }, {});
  await updates({}, { excludeGlobs: ['*one*'] }, {}, { excludeGlobs: ['*two*'] }, { excludeGlobs: [] }, {});
  await updates({}, { excludeMatches: ['http://upd.test/no*'] }, {}, { excludeMatches: [] }, {});

  // A script registered with every option: an update that names one keeps the others, or not.
  const every = {
    allFrames: true,
    excludeGlobs: ['*skip*'],
    excludeMatches: ['http://upd.test/no*'],
    includeGlobs: ['*glob*'],
    runAt: 'document_start',
    world: 'USER_SCRIPT',
    worldId: 'named',
  };
  for (const u of [{}, { allFrames: false }, { runAt: 'document_idle' }, { js: [{ code: '2' }] }, { matches: ['http://other.test/*'] }, { world: 'USER_SCRIPT' }]) await updates(every, u);
  await updates({}, every, {});
  await updates({ allFrames: false, runAt: 'document_idle', world: 'MAIN' }, {});

  // World IDs belong to USER_SCRIPT worlds: in one update, and against what the script has.
  await updates({}, { world: 'MAIN', worldId: 'one' }, { worldId: '_one' }, { worldId: 'x'.repeat(257) });
  await updates({ worldId: 'one' }, { world: 'MAIN' }, { world: 'MAIN', worldId: '' });
  await updates({ world: 'MAIN' }, { worldId: 'one' }, { world: 'USER_SCRIPT', worldId: 'one' });

  await updates({}, { worldId: '' }, { world: 'MAIN' }, { world: 'USER_SCRIPT', worldId: 'one' }, { worldId: '' }, { world: 'MAIN' });
  await updates({ worldId: '' }, { worldId: 'x'.repeat(256) });

  // Globs an update names are not applied: not to a script registered with globs either.
  await updates({ includeGlobs: ['*one*'], excludeGlobs: ['*two*'] }, { includeGlobs: ['*three*'], excludeGlobs: ['*four*'] }, { includeGlobs: [], excludeGlobs: [] }, { includeGlobs: ['*five*'], runAt: 'document_end' });
  await updates({ includeGlobs: [], excludeGlobs: [], excludeMatches: [] }, {});
  await updates({ includeGlobs: ['*b*', '*a*', '*b*'], excludeGlobs: ['', 'plain'] }, {});

  // Patterns and paths as the registry keeps them.
  await updates({}, { matches: ['https://b.test/*', '*://a.test/x', 'https://b.test/*'], excludeMatches: ['http://z.test/*', '<all_urls>', 'http://A.test:80/*'] });
  await updates({}, { js: [{ file: '/content.js' }] }, { js: [{ file: '../content.js' }] }, { js: [{ file: '//content.js' }] }, { js: [{ file: './content.js' }] }, { js: [{ file: '' }] });

  // A script needs a match pattern or an include glob, and at least one source.
  await updates({}, { matches: [] }, { matches: [], includeGlobs: ['*one*'] }, { includeGlobs: [] }, { matches });
  await updates({ matches: undefined, includeGlobs: ['*one*'] }, { runAt: 'document_end' }, { includeGlobs: [] });
  await updates({}, { matches: ['bad'] }, { excludeMatches: ['bad'] });
  await updates({}, { js: [] }, { js: [{}] }, { js: [{ code: '1', file: 'content.js' }] }, { js: [{ file: 'missing.js' }] }, { js: [{ code: '' }] });
  // The same mistakes when registering.
  for (const bad of [{ matches: [] }, { matches: undefined }, { matches: ['bad'] }, { excludeMatches: ['bad'] }, { js: [{ file: 'missing.js' }] }, { world: 'MAIN', worldId: 'one' }, { worldId: '_one' }]) await updates(bad);

  // Several mistakes at once: which one is reported.
  for (const bad of [
    { js: [], matches: ['bad'] },
    { js: [], worldId: '_one' },
    { js: [{ file: 'missing.js' }], matches: ['bad'] },
    { matches: ['bad'], worldId: '_one' },
    { matches: ['bad'], excludeMatches: ['bad'] },
    { world: 'MAIN', worldId: '_one' },
    { matches: [], excludeMatches: ['bad'] },
    { js: [{ file: 'missing.js' }], worldId: '_one' },
  ]) {
    await updates(bad);
    await updates({}, bad);
  }
  await updates({ js: [], matches: undefined });
  await updates({ worldId: '_one', matches: undefined });

  // Values the schema refuses, and null.
  await updates({}, { runAt: 'document_later' }, { world: 'ISOLATED' }, { allFrames: 'yes' }, { worldId: 1 }, { includeGlobs: '*' });
  await updates(every, { allFrames: null, runAt: null, world: null, worldId: null, matches: null, includeGlobs: null, excludeGlobs: null, excludeMatches: null, js: null });

  // Several scripts in one call, an empty list, one twice, and one refused among good ones.
  await clear();
  await t.quiet(() => us.register(['a', 'b', 'c'].map((id) => ({ id, matches, js }))));
  const all = async (...scripts: any[]) => {
    await t.attempt(() => us.update(scripts));
    await us.getScripts();
  };
  await all();
  await all({ id: 'b', runAt: 'document_start' }, { id: 'a', world: 'MAIN' });
  await all({ id: 'c', allFrames: true }, { id: 'c', runAt: 'document_end' });
  await all({ id: 'a', world: 'USER_SCRIPT' }, { id: 'gone', world: 'MAIN' });
  await all({ id: 'c', runAt: 'document_start' }, { id: 'b', matches: ['bad'] });
  await all({ id: 'c', js: [{ file: 'missing.js' }] }, { id: 'b', matches: ['bad'] });
  await all({ id: 'c', matches: ['bad'] }, { id: 'gone' });
  await all({ id: 'c' }, { id: 'c' }, { id: 'gone' });
  await all({ id: 'gone' }, { id: 'c' }, { id: 'c' });
  await all({ id: 'c', worldId: '_one' }, { id: 'b', js: [] });
  await all({ id: '_a' });
  await all({ id: '' });
  await clear();
}, { userScripts: true });
