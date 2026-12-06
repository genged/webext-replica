import { defineCase } from '../../harness/case.js';

/** downloads.download with saveAs: false, conflictAction, method, body and headers. */
export default defineCase('downloads/download-options', async (chrome, t) => {
  const d = chrome.downloads as any;
  const clear = () =>
    t.quiet(async () => {
      for (const i of await d.search({ limit: 0 })) if (i.state === 'complete' && i.exists) await d.removeFile(i.id).catch(() => {});
      await d.erase({ limit: 0 });
    });
  await clear();
  const url = t.url('files.test', '/apple.txt');
  const finish = async (id: number) => {
    for (let i = 0; i < 500; i++) {
      await t.wait(5);
      const [item] = (await t.quiet(() => d.search({ id }))) as any[];
      if (item.state !== 'in_progress') return;
    }
  };
  const download = async (label: string, options: Record<string, unknown>) => {
    const id = await d.download({ url, ...options });
    await finish(id);
    const [item] = (await t.quiet(() => d.search({ id }))) as any[];
    t.record(label, { state: item.state, file: String(item.filename).split('/').pop(), bytes: item.totalBytes, error: item.error ?? null });
  };
  await download('saveAs false', { filename: 'opts.txt', saveAs: false });
  await download('uniquify', { filename: 'opts.txt', conflictAction: 'uniquify' });
  await download('uniquify again', { filename: 'opts.txt', conflictAction: 'uniquify' });
  await download('GET', { filename: 'get.txt', method: 'GET' });
  await download('POST with a body', { filename: 'post.txt', method: 'POST', body: 'a=1' });
  await download('headers', { filename: 'headers.txt', headers: [{ name: 'X-Replica', value: '1' }] });
  await t.attempt(() => d.download({ url, headers: [{ name: 'Cookie', value: 'a=1' }] }));
  await t.attempt(() => d.download({ url, headers: [{ name: 'bad name', value: '1' }] }));
  // Which header names and values Chrome refuses, and with what (one note).
  const refused: Record<string, string> = {};
  const headers: Array<[string, string]> = [
    ...['accept', 'accept-charset', 'Accept-Encoding', 'access-control-request-headers', 'access-control-request-method', 'authorization', 'cache-control', 'connection', 'content-length', 'content-type', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'proxy-authorization', 'proxy-x', 'referer', 'sec-fetch-mode', 'sec-x', 'set-cookie', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'user-agent', 'via', 'x-http-method-override', 'x-http-method', 'x-method-override', 'x-forwarded-for'].map((n): [string, string] => [n, '1']),
    ['x-http-method-override', 'GET'], ['x-http-method-override', 'connect'], ['x-http-method-override', 'CONNECT'], ['x-http-method-override', 'trace'], ['x-http-method-override', 'track'], ['x-http-method-override', 'get, connect'], ['x-http-method', 'connect'], ['x-method-override', 'trace'], ['x-a', ''], ['x-a', 'a\nb'], ['x-a', 'a\rb'], ['x-a', 'a\u0000b'], ['x-a', 'é'], ['', '1'], ['a:b', '1'], ['é', '1'], ['a(b', '1'], ["a!#$%&'*+-.^_`|~b", '1'],
  ];
  for (const [name, value] of headers) {
    await t.quiet(async () => {
      try {
        const id = await d.download({ url, filename: 'probe.txt', conflictAction: 'overwrite', headers: [{ name, value }] });
        await finish(id);
      } catch (e) {
        refused[`${name}: ${JSON.stringify(value)}`] = (e as Error).message;
      }
    });
  }
  t.record('refused headers', refused);
  await t.attempt(() => d.download({ url, method: 'PUT' }));
  await clear();
});
