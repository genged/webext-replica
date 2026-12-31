import { defineCase } from '../../harness/case.js';

/**
 * runtime.sendMessage's optional arguments: which of extensionId, message and options each
 * argument is taken for, `includeTlsChannelId` between an extension's own contexts, IDs that no
 * installed extension has, and options Chrome refuses. The page (harness/responder.ts) echoes.
 */
export default defineCase('runtime/send-message-options', async (chrome, t) => {
  await t.openPage();
  const send = (...args: unknown[]) => t.attempt(() => (chrome.runtime.sendMessage as any)(...args));
  const own = chrome.runtime.id;
  const echo = (value: unknown) => ({ op: 'echo', value });

  // Options after the message, with and without the ID.
  await send(echo('empty options'), {});
  await send(echo('false'), { includeTlsChannelId: false });
  await send(echo('true'), { includeTlsChannelId: true });
  await send(own, echo('own id, empty options'), {});
  await send(own, echo('own id, true'), { includeTlsChannelId: true });
  await send(undefined, echo('undefined id'), { includeTlsChannelId: true });
  await send(null, echo('null id'), { includeTlsChannelId: false });
  await send(null, echo('null id, no options'));
  await send(undefined, echo('undefined id, no options'));
  await send(echo('null options'), null);
  await send(echo('undefined options'), undefined);
  await send(own, echo('own id, null options'), null);

  // Two arguments, the first a string: an ID and a message, or a message and options?
  await send('text', {});
  await send('text', { includeTlsChannelId: true });
  await send('text', echo('after a string'));
  await send('text', null);
  await send(own, {});
  await send(own, 'text');
  await send(own);

  // IDs of no installed extension, and strings that aren't IDs.
  await send('ponmlkjihgfedcbaponmlkjihgfedcba', echo('nobody'));
  await send('ponmlkjihgfedcbaponmlkjihgfedcba', echo('nobody'), { includeTlsChannelId: true });
  await send('not-an-id', echo('invalid'));
  await send('not-an-id', echo('invalid'), {});
  await send('', echo('empty id'));
  await send('', echo('empty id'), {});

  // What counts as an ID: its letters, their case and its length.
  // (The own ID in capitals would be a different string in every recording: only the outcome is kept.)
  t.record('own id in capitals', await t.quiet(() => chrome.runtime.sendMessage(own.toUpperCase(), echo('capitals')).then((response) => ({ response }), (e: Error) => ({ error: e.message }))));
  await send('PONMLKJIHGFEDCBAPONMLKJIHGFEDCBA', echo('nobody, in capitals'));
  await send('abcdefghijklmnopabcdefghijklmno', echo('31 letters'));
  await send('abcdefghijklmnopabcdefghijklmnopa', echo('33 letters'));
  await send('abcdefghijklmnopabcdefghijklmnoq', echo('a q'));
  // With a callback, an ID that isn't one still throws, and nobody listening is a lastError.
  const withCallback = (...args: unknown[]) =>
    t.attempt(async () => {
      const heard = new Promise((resolve) => (chrome.runtime.sendMessage as any)(...args, (r: unknown) => resolve({ response: r ?? null, lastError: chrome.runtime.lastError?.message ?? null })));
      t.record('callback', await heard);
    });
  await withCallback(echo('callback'), { includeTlsChannelId: true });
  await withCallback('not-an-id', echo('callback, invalid'));
  await withCallback('ponmlkjihgfedcbaponmlkjihgfedcba', echo('callback, nobody'), {});

  // Refused.
  await send();
  await send(echo('string'), { includeTlsChannelId: 'yes' });
  await send(echo('unknown'), { frameId: 0 });
  await send(echo('two objects'), echo('second'));
  await send(own, echo('string'), { includeTlsChannelId: 'yes' });
  await send(own, echo('unknown'), { frameId: 0 });
  await send(own, echo('number'), 5);
  await send(own, echo('array'), []);
  await send(5, echo('number id'), {});
  await send(5, echo('number id'));
  await send(own, echo('four'), {}, {});
});
