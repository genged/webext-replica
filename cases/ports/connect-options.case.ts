import { defineCase } from '../../harness/case.js';

/**
 * runtime.connect's extensionId and includeTlsChannelId: the extension's own ID opens the same
 * port as no ID, IDs that no installed extension has, and arguments Chrome refuses. The page's
 * port responder (harness/port-responder.ts) answers, and its log says what it received.
 */
export default defineCase('ports/connect-options', async (chrome, t) => {
  await t.openPage();
  const own = chrome.runtime.id;
  const connect = async (label: string, ...args: unknown[]) => {
    await t.attempt(async () => {
      const port = t.port((chrome.runtime.connect as any)(...args), label);
      t.record('port', { name: port.port.name, sender: port.port.sender ?? null });
      await t.wait(300);
      port.postMessage('hello');
      await t.wait(300);
      port.disconnect();
      await t.wait(300);
    });
    t.record('the page saw', await t.quiet(() => chrome.runtime.sendMessage({ op: 'portLog' })));
  };

  await connect('own id', own);
  await connect('own id and name', own, { name: 'echo' });
  await connect('own id and true', own, { name: 'echo', includeTlsChannelId: true });
  await connect('false', { name: 'echo', includeTlsChannelId: false });
  await connect('true', { name: 'echo', includeTlsChannelId: true });
  await connect('empty info', {});
  await connect('nothing');
  await connect('null id', null, { name: 'echo' });
  await connect('undefined id', undefined, { name: 'echo' });
  await connect('null info', own, null);

  await connect('nobody', 'ponmlkjihgfedcbaponmlkjihgfedcba', { name: 'echo' });
  await connect('nobody, true', 'ponmlkjihgfedcbaponmlkjihgfedcba', { name: 'echo', includeTlsChannelId: true });
  await connect('invalid id', 'not-an-id', { name: 'echo' });
  await connect('empty id', '', { name: 'echo' });

  await connect('nobody, in capitals', 'PONMLKJIHGFEDCBAPONMLKJIHGFEDCBA', { name: 'echo' });
  await connect('33 letters', 'abcdefghijklmnopabcdefghijklmnopa', { name: 'echo' });

  await connect('string flag', { includeTlsChannelId: 'yes' });
  await connect('unknown property', own, { frameId: 0 });
  await connect('number id', 5, { name: 'echo' });
  await connect('info first', { name: 'echo' }, own);
  await connect('three', own, { name: 'echo' }, {});
});
