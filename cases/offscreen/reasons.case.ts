import { defineCase } from '../../harness/case.js';

/** offscreen.createDocument with each reason, and several together. */
export default defineCase('offscreen/reasons', async (chrome, t) => {
  const reasons = ['TESTING', 'AUDIO_PLAYBACK', 'IFRAME_SCRIPTING', 'DOM_SCRAPING', 'BLOBS', 'DOM_PARSER', 'USER_MEDIA', 'DISPLAY_MEDIA', 'WEB_RTC', 'CLIPBOARD', 'LOCAL_STORAGE', 'WORKERS', 'BATTERY_STATUS', 'MATCH_MEDIA', 'GEOLOCATION'];
  if (await t.quiet(() => chrome.offscreen.hasDocument())) await t.quiet(() => chrome.offscreen.closeDocument());
  const create = async (r: string[]) => {
    await t.attempt(() => chrome.offscreen.createDocument({ url: 'page.html', reasons: r as any, justification: 'test' }));
    await t.wait(200);
    if (await t.quiet(() => chrome.offscreen.hasDocument())) await chrome.offscreen.closeDocument();
  };
  for (const r of reasons) await create([r]);
  await create(['CLIPBOARD', 'DOM_PARSER']);
  await create(['CLIPBOARD', 'CLIPBOARD']);
  await create([]);
});
