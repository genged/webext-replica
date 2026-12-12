import { defineCase } from '../../harness/case.js';

/** scripting.registerContentScripts: what the registry keeps of each option, and what it refuses. */
export default defineCase('scripting/register-options', async (chrome, t) => {
  const matches = ['http://reg-options.test/*'];
  const js = ['content.js'];
  const clear = () => t.quiet(() => chrome.scripting.unregisterContentScripts());
  await clear();
  const ok = async (...scripts: any[]) => {
    await t.attempt(() => chrome.scripting.registerContentScripts(scripts));
    await chrome.scripting.getRegisteredContentScripts();
    await clear();
  };

  // Each option, with its default and its other values.
  await ok({ id: 'css', matches, css: ['style.css'] });
  await ok({ id: 'both', matches, js, css: ['style.css'] });
  await ok({ id: 'emptyCss', matches, js, css: [] });
  await ok({ id: 'emptyJs', matches, js: [], css: ['style.css'] });
  await ok({ id: 'exclude', matches, js, excludeMatches: ['http://reg-options.test/no*', 'https://*/*'] });
  await ok({ id: 'emptyExclude', matches, js, excludeMatches: [] });
  for (const allFrames of [true, false]) await ok({ id: 'frames', matches, js, allFrames });
  for (const matchOriginAsFallback of [true, false]) await ok({ id: 'fallback', matches, js, matchOriginAsFallback });
  for (const persistAcrossSessions of [true, false]) await ok({ id: 'persist', matches, js, persistAcrossSessions });
  for (const runAt of ['document_start', 'document_end', 'document_idle']) await ok({ id: 'runAt', matches, js, runAt });
  for (const world of ['ISOLATED', 'MAIN']) await ok({ id: 'world', matches, js, world });
  // How matches, files and the order of scripts come back.
  await ok({ id: 'b', matches: ['https://b.test/*', '*://a.test/x', 'https://b.test/*'], js: ['content.js', 'content.js'] }, { id: 'a', matches: ['<all_urls>'], js: ['/content.js'] });
  await ok();

  // Refused.
  await ok({ id: '', matches, js });
  await ok({ id: 'noMatches', js });
  await ok({ id: 'emptyMatches', matches: [], js });
  await ok({ id: 'badMatch', matches: ['http://reg-options.test'], js });
  await ok({ id: 'badScheme', matches: [...matches, 'nope://x/*'], js });
  await ok({ id: 'badExclude', matches, js, excludeMatches: ['http://ok.test/*', 'bad'] });
  await ok({ id: 'fallbackPath', matches: ['http://reg-options.test/path'], js, matchOriginAsFallback: true });
  await ok({ id: 'missingJs', matches, js: ['content.js', 'missing.js'] });
  await ok({ id: 'missingCss', matches, css: ['missing.css'] });
  await ok({ id: 'jsIsCss', matches, js: ['style.css'] });
  await ok({ id: 'cssIsJs', matches, css: ['content.js'] });
  await ok({ id: 'emptyBoth', matches, js: [], css: [] });
  await ok({ id: 'badRunAt', matches, js, runAt: 'document_later' });
  await ok({ id: 'badWorld', matches, js, world: 'USER_SCRIPT' });
  await ok({ matches, js });

  // Which error comes first, and whether a refused list leaves anything registered.
  await ok({ id: 'twice', matches, js }, { id: 'twice', matches, js });
  await ok({ id: 'good', matches, js }, { id: 'bad', matches, js: ['missing.js'] });
  await ok({ id: 'missingFirst', matches, js: ['missing.js'] }, { id: '_bad', matches, js });
  await ok({ id: 'missingThenMatch', matches, js: ['missing.js'] }, { id: 'badMatch', matches: ['bad'], js });
  await ok({ id: '_x', matches: ['bad'] });
  await ok({ id: 'noFilesBadMatch', matches: ['bad'] });
  await ok({ id: 'noFilesNoMatches' });
  await ok({ id: 'excludeAndMatch', matches: ['bad'], js, excludeMatches: ['worse'] });
  await ok({ id: 'missingBoth', matches, js: ['missing.js'], css: ['missing.css'] });
  await ok({ id: 'twice', matches: ['bad'], js }, { id: 'twice', matches, js });
  await ok({ id: '_x', matches, js }, { id: '_x', matches, js });
  await ok({ id: 'noFiles', matches }, { id: '_bad', matches, js });
  await ok({ id: 'noFiles', matches }, { id: 'noMatches', js });
  await ok({ id: 'badMatch', matches: ['bad'], js }, { id: 'noFiles', matches });
  await ok({ id: 'noFilesEmptyMatches', matches: [] });
  await ok({ id: 'noFilesBadExclude', matches, excludeMatches: ['bad'] });
  await ok({ id: 'fallbackBadExclude', matches: ['http://reg-options.test/path'], js, excludeMatches: ['bad'], matchOriginAsFallback: true });
  await ok({ id: 'fallbackBadMatch', matches: ['http://reg-options.test/path', 'bad'], js, matchOriginAsFallback: true });
  await ok({ id: 'fallbackMissing', matches: ['http://reg-options.test/path'], js: ['missing.js'], matchOriginAsFallback: true });
  await ok({ id: 'emptyBadExclude', matches: [], js, excludeMatches: ['bad'] });
  await ok({ id: 'css1', matches, css: ['missing.css'] }, { id: 'js2', matches, js: ['missing.js'] });
  await t.quiet(() => chrome.scripting.registerContentScripts([{ id: 'taken', matches, js }]));
  await ok({ id: 'new', matches: ['bad'], js }, { id: 'taken', matches, js });
  await t.quiet(() => chrome.scripting.registerContentScripts([{ id: 'taken', matches, js }]));
  await ok({ id: 'taken', matches, js }, { id: '_bad', matches, js });

  // How Chrome reads and rewrites a match pattern, and a file's path.
  for (const pattern of [
    '', 'http:/x.test/*', 'http://', 'http:///*', 'http://*x.test/*', 'http://x.*/*', 'http://a.*.test/*', 'http://*.x.test/*', 'http://*./*',
    'http://x.test:80/*', 'http://x.test:*/*', 'http://x.test:99999/*', 'http://x.test:/*', 'http://X.Test/Path', 'HTTP://x.test/*', '*://*/*', 'http://*/*',
    'http://x.test/a?b#c', 'http://x y.test/*', 'http://b\u00fccher.test/*', 'http://[::1]/*', 'http://user@x.test/*', '*', 'about:blank', 'data:*', 'javascript:*',
    'file:///*', 'file://x/*', 'ftp://x.test/*', 'ws://x.test/*', 'chrome://settings/*', 'chrome-extension://*/*', 'urn:*', 'uuid-in-package:*', '*://x.test', ' http://x.test/*',
    'http://*:81/*', 'http://x.*:bad/*', 'http://*.X.test:0080/*', 'https://x.test:443/*', '*://x.test:80/*', 'file://x', 'file:///a/b.html', 'file:/a', 'http://%/*',
  ]) await ok({ id: 'p', matches: [pattern], js });
  await ok({ id: 'sorted', matches: ['http://b.test/*', 'http://a.test/b', 'http://a.test/B', 'http://*.a.test/*', '<all_urls>', 'http://a.test:80/*', 'http://a.test/*'], js, excludeMatches: ['http://z.test/*', 'http://a.test/*', 'http://z.test/*'] });
  for (const file of ['./content.js', 'rules/../content.js', '../content.js', 'content.js?x', '//content.js', 'CONTENT.JS', '', 'rules']) await ok({ id: 'f', matches, js: [file] });
  await ok({ id: 'cssPath', matches, css: ['/style.css', './style.css'] });
});
