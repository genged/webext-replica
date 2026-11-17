import { defineCase } from '../../harness/case.js';

/** webRequest: the events of a page load and a failed load, with URL and type filters. */
export default defineCase('webRequest/events', async (chrome, t) => {
  const win = await t.createWindow();
  const filter = { urls: ['http://wr.test/*', 'http://fail.test/*'], types: ['main_frame' as chrome.webRequest.ResourceType] };
  const wr = chrome.webRequest;
  for (const ev of [wr.onBeforeRequest, wr.onBeforeSendHeaders, wr.onSendHeaders, wr.onHeadersReceived, wr.onResponseStarted, wr.onCompleted, wr.onErrorOccurred, wr.onBeforeRedirect]) {
    t.listen(ev as any, filter);
  }
  const tab = await chrome.tabs.create({ windowId: win.id, url: t.url('wr.test', '/page'), active: false });
  await t.waitForLoad(tab.id!);
  await chrome.tabs.update(tab.id!, { url: t.url('fail.test') });
  await t.wait(1500);
  await chrome.tabs.create({ windowId: win.id, url: t.url('unfiltered.test'), active: false });
  await t.wait(800);
  t.record('MAX_HANDLER_BEHAVIOR_CHANGED_CALLS_PER_10_MINUTES', wr.MAX_HANDLER_BEHAVIOR_CHANGED_CALLS_PER_10_MINUTES);
  await wr.handlerBehaviorChanged();
  await t.attempt(() => (wr.onBeforeRequest as any).addListener(() => {}, { urls: ['not a pattern'] }));
  await t.attempt(() => (wr.onBeforeRequest as any).addListener(() => {}, { urls: ['<all_urls>'] }, ['blocking']));
});
