/**
 * What http://files.test/ serves to downloads (cases/downloads/query-*, states). The recorder's
 * server sends these responses, and run-fake gives the replica the same outcomes through
 * BrowserOptions.downloads.
 */
import type { DownloadFixture } from '../src/fake/browser.js';

export interface DownloadFile {
  body: string;
  mime: string;
  /** HTTP status (default 200). */
  status?: number;
  /** The path this one redirects to. */
  redirect?: string;
  /** Send only this many bytes of the body, then nothing. */
  stallAfter?: number;
  /** What the replica is told Chrome makes of the response (downloads/states records it). */
  outcome?: Pick<DownloadFixture, 'error' | 'danger'>;
}

const text = (bytes: number, more: Partial<DownloadFile> = {}): DownloadFile => ({ body: 'x'.repeat(bytes), mime: 'text/plain', ...more });

/** Every printable ASCII character that isn't a letter or digit. */
export const PUNCTUATION = [...Array(95).keys()].map((i) => String.fromCharCode(32 + i)).filter((c) => !/[a-zA-Z0-9]/.test(c));
export const punctuationPath = `/${PUNCTUATION.map((c) => `x%${c.charCodeAt(0).toString(16).toUpperCase()}y`).join('')}.txt`;

export const DOWNLOAD_FILES: Record<string, DownloadFile> = {
  '/apple.txt': text(10),
  '/banana.txt': text(20),
  '/cherry.json': { body: JSON.stringify('x'.repeat(28)), mime: 'application/json' },
  '/moved.txt': text(10, { redirect: '/apple.txt' }),
  // Percent-escapes, for what `query` terms match: a space, "/", "ü" and "&".
  '/sp%20ace%2Fx%C3%BC%26.txt': text(10),
  [punctuationPath]: text(10),
  '/stall.txt': text(5000, { stallAfter: 2000 }),
  '/401.txt': text(10, { status: 401, outcome: { error: 'SERVER_UNAUTHORIZED' } }),
  '/403.txt': text(10, { status: 403, outcome: { error: 'SERVER_FORBIDDEN' } }),
  '/404.txt': text(10, { status: 404, outcome: { error: 'SERVER_BAD_CONTENT' } }),
  '/500.txt': text(10, { status: 500, outcome: { error: 'SERVER_FAILED' } }),
  // Chrome holds an extension back until the user keeps it.
  '/danger.crx': { body: 'crx', mime: 'application/x-chrome-extension', outcome: { danger: 'file' } },
};

/** The same files, as the replica takes them. */
export const downloadFixtures = (): Record<string, DownloadFixture> =>
  Object.fromEntries(
    Object.entries(DOWNLOAD_FILES).map(([path, f]) => [
      `http://files.test${path}`,
      { body: f.body, mime: f.mime, ...(f.redirect ? { finalUrl: `http://files.test${f.redirect}` } : {}), ...(f.stallAfter !== undefined ? { stallAfter: f.stallAfter } : {}), ...f.outcome },
    ]),
  );
