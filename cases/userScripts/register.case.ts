import { defineCase } from '../../harness/case.js';

/** chrome.userScripts with "Allow User Scripts" on: the registry, worlds, and injection. */
export default defineCase('userScripts/register', async (chrome, t) => {
  const us = (chrome as any).userScripts as typeof chrome.userScripts;
  t.record('available', typeof us);
  await t.quiet(() => us.unregister());
  await us.getScripts();
  await us.register([{ id: 'u1', matches: ['http://us.test/*'], js: [{ code: 'document.title = "from user script"' }] }]);
  await us.register([{ id: 'u2', matches: ['http://us.test/*'], js: [{ file: 'content.js' }], world: 'USER_SCRIPT' as any, runAt: 'document_end' as any }]);
  await us.getScripts();
  await us.getScripts({ ids: ['u2'] });
  await t.attempt(() => us.register([{ id: 'u1', matches: ['http://us.test/*'], js: [{ code: '1' }] }]));
  await t.attempt(() => us.register([{ id: '_x', matches: ['http://us.test/*'], js: [{ code: '1' }] }]));
  await t.attempt(() => us.register([{ id: 'nojs', matches: ['http://us.test/*'] } as any]));
  await t.attempt(() => us.register([{ id: 'both', matches: ['http://us.test/*'], js: [{ code: '1', file: 'content.js' }] } as any]));
  await us.update([{ id: 'u1', excludeMatches: ['http://us.test/skip'] } as any]);
  await us.getScripts({ ids: ['u1'] });
  await t.attempt(() => us.update([{ id: 'nope', matches: ['http://x.test/*'] } as any]));
  await us.configureWorld({ csp: "script-src 'self'", messaging: true });
  await us.getWorldConfigurations();
  await us.resetWorldConfiguration();
  await us.getWorldConfigurations();
  await us.unregister({ ids: ['u1'] });
  await t.attempt(() => us.unregister({ ids: ['u1'] }));
  await us.unregister();
  await us.getScripts();
}, { userScripts: true });
