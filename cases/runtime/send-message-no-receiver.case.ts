import { defineCase } from '../../harness/case.js';

export default defineCase('runtime/send-message-no-receiver', async (chrome, t) => {
  t.listen(chrome.runtime.onMessage);
  await t.attempt(() => chrome.runtime.sendMessage({ hello: 1 }));
});
