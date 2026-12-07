import { defineCase } from '../../harness/case.js';
import { targets } from './targets.js';

/** Which contexts a right-click on an image, a video and an audio player shows, and what onClicked gets. */
export default defineCase('contextMenus/targets-media', async (chrome, t) => {
  await t.quiet(() => chrome.contextMenus.removeAll());
  await t.createWindow({ host: 'menu.test' });
  const m = targets(chrome, t);
  await m.each([
    { label: 'an image', on: { kind: 'image', src: 'http://images.test/a.png' } },
    { label: 'a video', on: { kind: 'video', src: 'http://media.test/v.webm' } },
    { label: 'an audio player', on: { kind: 'audio', src: 'http://media.test/a.wav' } },
  ]);
  // targetUrlPatterns are about the media's URL; documentUrlPatterns still the page's.
  const image = { label: 'an image', on: { kind: 'image', src: 'http://images.test/a.png' } } as const;
  const video = { label: 'a video', on: { kind: 'video', src: 'http://media.test/v.webm' } } as const;
  await m.item('target pattern for the image', { contexts: ['image'], targetUrlPatterns: ['http://images.test/*'] }, image);
  await m.item('target pattern for another URL', { contexts: ['image'], targetUrlPatterns: ['http://other.test/*'] }, image);
  await m.item('all contexts, target pattern for another URL', { contexts: ['all'], targetUrlPatterns: ['http://other.test/*'] }, image);
  await m.item('target pattern for the video', { contexts: ['video'], targetUrlPatterns: ['http://media.test/v.*'] }, video);
  await m.item('target pattern for another URL', { contexts: ['video'], targetUrlPatterns: ['http://images.test/*'] }, video);
  await m.item('document pattern for the image URL', { contexts: ['image'], documentUrlPatterns: ['http://images.test/*'] }, image);
  await t.quiet(() => chrome.contextMenus.removeAll());
}, { covers: ['contextMenus.create', 'contextMenus.onClicked'] });
