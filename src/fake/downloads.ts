/**
 * chrome.downloads, measured by cases/downloads/*. What search() and erase() find is in
 * download-query.ts. The fake's server answers every http(s) URL with the same small HTML
 * page it loads in tabs (BrowserOptions.downloads can give other answers), and a download
 * finishes on the next network task.
 */
import type { Browser, DownloadFixture } from './browser.js';
import { queryDownloads, type DownloadItem as Item, type DownloadQuery } from './download-query.js';
import { failingHostError } from './network.js';

/** A 1x1 transparent PNG: what getFileIcon answers (Chrome's is the OS's icon for the file type). */
const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** The body the fake's server sends (the same page tabs load). */
const PAGE: DownloadFixture = { body: '<!doctype html>', mime: 'text/html' };

/** Chrome makes the extension match the MIME type (downloads/basics: .txt served as HTML is saved as .html). */
const EXTENSIONS: Record<string, string[]> = { 'text/html': ['html', 'htm'], 'text/plain': ['txt'], 'application/json': ['json'] };

/** downloads/query-states: a download that never got a response takes its type from its name. */
const mimeFromName = (path: string) => {
  const ext = path.split('/').pop()!.split('.').slice(1).pop()?.toLowerCase();
  return Object.keys(EXTENSIONS).find((mime) => ext && EXTENSIONS[mime].includes(ext)) ?? '';
};

/** downloads/query-states: paused downloads and these failures can be resumed. */
const RESUMABLE = ['SERVER_FAILED', 'NETWORK_FAILED'];

/**
 * downloads/download-options: the request headers downloads.download refuses. A name that
 * isn't an HTTP token is invalid; these are unsafe, as are proxy-* and sec-*, and a method
 * override naming CONNECT, TRACE or TRACK; a value can't hold NUL, CR or LF.
 */
const UNSAFE_HEADERS = new Set(['accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method', 'connection', 'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'set-cookie', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'user-agent', 'via']);
const METHOD_OVERRIDES = new Set(['x-http-method', 'x-http-method-override', 'x-method-override']);

function checkHeader(name: string, value: string) {
  if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) throw new Error('Invalid request header name');
  const n = name.toLowerCase();
  const unsafeMethod = METHOD_OVERRIDES.has(n) && value.split(',').some((m) => ['connect', 'trace', 'track'].includes(m.trim().toLowerCase()));
  if (UNSAFE_HEADERS.has(n) || n.startsWith('proxy-') || n.startsWith('sec-') || unsafeMethod) throw new Error('Unsafe request header name');
  if (/[\0\r\n]/.test(value)) throw new Error('Invalid request header value');
}

export function createDownloadsApi(b: Browser) {
  const items = new Map<number, Item>();
  let next = 1;
  const dir = () => b.options.downloadsDir ?? '/home/user/Downloads';
  const iso = () => new Date(b.now).toISOString();
  const view = (d: Item, created = false) => ({
    ...(created ? {} : { byExtensionId: b.extensionId, byExtensionName: b.manifest.name }),
    bytesReceived: d.bytesReceived,
    canResume: d.paused ? d.state === 'in_progress' : RESUMABLE.includes(d.error ?? ''),
    danger: d.danger,
    ...(d.endTime ? { endTime: d.endTime } : {}),
    ...(d.error ? { error: d.error } : {}),
    exists: d.exists,
    fileSize: d.fileSize,
    filename: d.filename,
    finalUrl: d.finalUrl,
    id: d.id,
    incognito: false,
    mime: d.mime,
    paused: d.paused,
    referrer: '',
    startTime: d.startTime,
    state: d.state,
    totalBytes: d.totalBytes,
    url: d.url,
  });
  const changed = (d: Item, delta: Record<string, { current?: unknown; previous?: unknown }>) => b.event('downloads.onChanged').dispatch({ id: d.id, ...delta });
  // A failed or cancelled download reports exists: true but left no file.
  const taken = (path: string) => [...items.values()].some((x) => x.filename === path && x.exists && x.state !== 'interrupted');

  const finalName = (requested: string | undefined, url: URL, mime: string, conflict: string) => {
    let name = requested ?? (decodeURIComponent(url.pathname.split('/').pop() || '') || 'download');
    const exts = EXTENSIONS[mime];
    const m = /\.([^./]+)$/.exec(name);
    if (exts && !(m && exts.includes(m[1].toLowerCase()))) name = (m ? name.slice(0, -m[0].length) : name) + '.' + exts[0];
    let path = `${dir()}/${name}`;
    if (conflict !== 'overwrite') {
      for (let i = 1; taken(path); i++) path = `${dir()}/${name.replace(/(\.[^.]*)?$/, ` (${i})$1`)}`;
    }
    return path;
  };

  // browsingData/basics: removing downloads erases them (onErased), like downloads.erase.
  b.downloadStore = {
    eraseSince: (since) => {
      for (const d of [...items.values()]) {
        if (Date.parse(d.startTime) < since) continue;
        items.delete(d.id);
        b.event('downloads.onErased').dispatch(d.id);
      }
    },
  };
  return {
    download: b.api('downloads', 'download', (o: { url: string; filename?: string; conflictAction?: string; headers?: Array<{ name: string; value: string }> }) => {
      let url: URL;
      try {
        url = new URL(o.url);
      } catch {
        throw new Error('Invalid URL');
      }
      if (o.filename !== undefined && (o.filename.startsWith('/') || o.filename.split(/[\\/]/).some((p) => p === '..' || p === '.') || o.filename === '')) {
        throw new Error('Invalid filename');
      }
      for (const h of o.headers ?? []) checkHeader(h.name, h.value);
      const body = b.options.downloads?.[url.href] ?? PAGE;
      const d: Item = {
        id: next++,
        url: url.href,
        finalUrl: body.finalUrl ?? url.href,
        filename: '',
        mime: body.mime,
        state: 'in_progress',
        paused: false,
        danger: 'safe',
        bytesReceived: 0,
        totalBytes: 0,
        fileSize: 0,
        exists: true,
        startTime: iso(),
      };
      items.set(d.id, d);
      b.event('downloads.onCreated').dispatch(view(d, true));
      b.network(() => {
        if (d.state !== 'in_progress' || !items.has(d.id)) return;
        const failure = failingHostError(b, d.url);
        if (failure || body.error) {
          // downloads/query-states: a failed download has a name and its expected size (none
          // without a response), but no end time.
          if (failure) d.mime = mimeFromName(o.filename ?? url.pathname);
          d.filename = finalName(o.filename, url, d.mime, o.conflictAction ?? 'uniquify');
          if (!failure) d.totalBytes = d.fileSize = Buffer.byteLength(body.body);
          d.state = 'interrupted';
          d.error = failure ? 'NETWORK_FAILED' : body.error!;
          changed(d, { filename: { current: d.filename, previous: '' } });
          changed(d, { error: { current: d.error }, state: { current: 'interrupted', previous: 'in_progress' } });
          return;
        }
        let requested = o.filename;
        let conflict = o.conflictAction ?? 'uniquify';
        // downloads/extras: onDeterminingFilename listeners see the name Chrome would pick (no
        // folder) and may suggest another.
        const name = finalName(o.filename, url, d.mime, conflict).split('/').pop()!;
        b.event('downloads.onDeterminingFilename').dispatch({ ...view(d, true), filename: name }, (s?: { filename?: string; conflictAction?: string }) => {
          if (s?.filename) requested = s.filename;
          if (s?.conflictAction) conflict = s.conflictAction;
        });
        d.filename = finalName(requested, url, d.mime, conflict);
        changed(d, { filename: { current: d.filename, previous: '' } });
        const size = Buffer.byteLength(body.body);
        d.totalBytes = d.fileSize = size;
        d.bytesReceived = Math.min(size, body.stallAfter ?? size);
        changed(d, { fileSize: { current: size, previous: 0 }, totalBytes: { current: size, previous: 0 } });
        // downloads/query-states: a stalled download, and a dangerous one nobody has kept yet,
        // stay in progress.
        if (body.danger) {
          d.danger = body.danger;
          changed(d, { danger: { current: d.danger, previous: 'safe' } });
        }
        if (body.danger || body.stallAfter !== undefined) return;
        d.state = 'complete';
        d.endTime = iso();
        changed(d, { endTime: { current: d.endTime }, state: { current: 'complete', previous: 'in_progress' } });
      });
      return d.id;
    }),
    search: b.api('downloads', 'search', (q: DownloadQuery) => queryDownloads(items.values(), q).map((d) => view(d))),
    pause: b.api('downloads', 'pause', (id: number) => {
      const d = items.get(id);
      if (!d || d.state !== 'in_progress') throw new Error('Download must be in progress');
      d.paused = true;
      changed(d, { paused: { current: true, previous: false } });
      return undefined;
    }),
    // downloads/basics: resuming a finished download is a no-op.
    resume: b.api('downloads', 'resume', (id: number) => {
      const d = items.get(id);
      if (d?.paused) {
        d.paused = false;
        changed(d, { paused: { current: false, previous: true } });
      }
      return undefined;
    }),
    // downloads/basics: cancelling an unknown or finished download is not an error.
    cancel: b.api('downloads', 'cancel', (id: number) => {
      const d = items.get(id);
      if (d && d.state === 'in_progress') {
        d.state = 'interrupted';
        d.error = 'USER_CANCELED';
        d.bytesReceived = 0; // downloads/query-states
        changed(d, { error: { current: 'USER_CANCELED' }, state: { current: 'interrupted', previous: 'in_progress' } });
      }
      return undefined;
    }),
    erase: b.api('downloads', 'erase', (q: DownloadQuery) => {
      const hit = queryDownloads(items.values(), q);
      for (const d of hit) {
        items.delete(d.id);
        b.event('downloads.onErased').dispatch(d.id);
      }
      return hit.map((d) => d.id);
    }),
    removeFile: b.api('downloads', 'removeFile', (id: number) => {
      const d = items.get(id);
      if (!d) throw new Error('Invalid downloadId');
      if (!d.exists) throw new Error('Download file already deleted'); // downloads/extras
      if (d.state !== 'complete') throw new Error('Download must be complete');
      d.exists = false;
      changed(d, { exists: { current: false, previous: true } });
      return undefined;
    }),
    onCreated: b.event('downloads.onCreated'),
    onChanged: b.event('downloads.onChanged'),
    setUiOptions: b.api('downloads', 'setUiOptions', () => undefined),
    // downloads/show: these open the OS file manager; even an unknown id answers undefined.
    show: b.api('downloads', 'show', () => undefined),
    showDefaultFolder: b.api('downloads', 'showDefaultFolder', () => undefined),
    setShelfEnabled: b.api('downloads', 'setShelfEnabled', () => undefined),
    // downloads/extras: opening a file needs a user gesture.
    open: b.api('downloads', 'open', (id: number) => {
      if (!b.contexts.inGesture()) throw new Error('User gesture required');
      if (!items.has(id)) throw new Error('Invalid downloadId');
      return undefined;
    }),
    // downloads/extras: on a download that isn't dangerous, acceptDanger erases it.
    acceptDanger: b.api('downloads', 'acceptDanger', (id: number) => {
      if (items.get(id)?.danger !== 'safe' && items.has(id)) throw new Error('webext-replica does not model the prompt that asks the user to keep a dangerous download.');
      if (items.delete(id)) b.event('downloads.onErased').dispatch(id);
      return undefined;
    }),
    getFileIcon: b.api('downloads', 'getFileIcon', (id: number, o: { size?: number } = {}) => {
      if (o?.size !== undefined && o.size !== 16 && o.size !== 32) throw new Error('Invalid `size`. Must be either `16` or `32`.');
      if (!items.get(id)?.filename) throw new Error('Invalid downloadId');
      return ICON;
    }),
    onErased: b.event('downloads.onErased'),
    onDeterminingFilename: b.event('downloads.onDeterminingFilename'),
  };
}
