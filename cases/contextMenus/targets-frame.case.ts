import { defineCase } from '../../harness/case.js';
import { targets } from './targets.js';

/** Which contexts a right-click in a frame shows, and what onClicked gets. */
export default defineCase('contextMenus/targets-frame', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const m = targets(chrome, t);
  const frame = { label: 'a frame', on: { kind: 'frame', src: 'http://frame.test/inner' } } as const;
  await m.each([frame]);
  // In a frame, documentUrlPatterns: the frame's URL or the page's?
  await m.item('document pattern for the frame', { contexts: ['frame'], documentUrlPatterns: ['http://frame.test/*'] }, frame);
  await m.item('document pattern for the page', { contexts: ['frame'], documentUrlPatterns: ['http://menu.test/*'] }, frame);
  await m.item('page context, document pattern for the frame', { contexts: ['page'], documentUrlPatterns: ['http://frame.test/*'] }, frame);
  await m.item('page context, document pattern for the page', { contexts: ['page'], documentUrlPatterns: ['http://menu.test/*'] }, frame);
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.onClicked'] });
