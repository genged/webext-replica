import { defineCase } from '../../harness/case.js';

/** scripting.updateContentScripts checks a script as registerContentScripts does (scripting/register-options). */
export default defineCase('scripting/update-validates', async (chrome, t) => {
  const matches = ['http://upd.test/*'];
  const js = ['content.js'];
  await t.quiet(() => chrome.scripting.unregisterContentScripts());
  await t.quiet(() => chrome.scripting.registerContentScripts([{ id: 'u', matches, js }, { id: 'v', matches: ['http://upd.test/path'], js }]));
  const update = async (...scripts: any[]) => {
    await t.attempt(() => chrome.scripting.updateContentScripts(scripts));
    await chrome.scripting.getRegisteredContentScripts();
  };
  await update({ id: 'u', matches: ['bad'] });
  await update({ id: 'u', matches: [] });
  await update({ id: 'u', excludeMatches: ['bad'] });
  await update({ id: 'u', js: [] });
  await update({ id: 'u', js: ['missing.js'] });
  await update({ id: 'u', css: ['missing.css'] });
  await update({ id: 'v', matchOriginAsFallback: true });
  await update({ id: '' });
  await update({ id: '_u' });
  await update({ id: 'u', matches: ['bad'] }, { id: 'nope' });
  await update({ id: 'u', allFrames: true }, { id: 'u', allFrames: false });
  await update({ id: 'u', allFrames: true }, { id: 'v', js: ['missing.js'] });
  await update({ id: 'u', matches: ['http://z.test/*', 'http://UPD.test/*'], excludeMatches: ['http://z.test/no', 'http://a.test/*'], js: ['/content.js'] });
  await update({ id: 'u', excludeMatches: [], css: ['style.css'], js: [] });
  await t.quiet(() => chrome.scripting.unregisterContentScripts());
});
