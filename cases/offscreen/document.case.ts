import { defineCase } from '../../harness/case.js';

/** chrome.offscreen: one document at a time; it is an extension page that answers messages. */
export default defineCase('offscreen/document', async (chrome, t) => {
  const c = chrome as any;
  await chrome.offscreen.hasDocument();
  await chrome.offscreen.createDocument({ url: 'page.html', reasons: ['DOM_PARSER' as any], justification: 'test' });
  await chrome.offscreen.hasDocument();
  await t.wait(300);
  await t.attempt(() => chrome.offscreen.createDocument({ url: 'page.html', reasons: ['DOM_PARSER' as any], justification: 'again' }));
  await t.attempt(() => chrome.runtime.sendMessage({ op: 'echo', value: 'to offscreen' }));
  const contexts = await t.quiet(() => chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as any] }));
  t.record('offscreen contexts', contexts.map((x) => ({ type: x.contextType, url: x.documentUrl?.replace(chrome.runtime.id, '$ext'), tabId: x.tabId })));
  await chrome.offscreen.closeDocument();
  await t.attempt(() => chrome.offscreen.closeDocument());
  await chrome.offscreen.hasDocument();
  await t.attempt(() => c.offscreen.createDocument({ url: 'page.html', reasons: ['NOPE'], justification: 'x' }));
  await t.attempt(() => chrome.offscreen.createDocument({ url: 'https://example.test/', reasons: ['DOM_PARSER' as any], justification: 'x' }));
}, { covers: ['runtime.onMessage'] });
