/** Helpers for the downloads/query-* cases: known downloads, and what a query finds and erases. */
import type { CaseContext } from '../../harness/case.js';

/** name (also the file name) -> path on files.test (harness/download-files.ts) or a whole URL */
export type Files = Record<string, string>;
export type Query = Record<string, unknown>;

/**
 * With `progress`, wait until the stalled downloads report the bytes they got. Chrome updates
 * those twice a second, so only the cases that look at them wait, once for all of them.
 */
export function library(chrome: typeof globalThis.chrome, t: CaseContext, files: Files, { progress = false } = {}) {
  const d = chrome.downloads as any;
  const names = new Map<number, string>();
  const ids = new Map<string, number>();
  const name = (id: number) => names.get(id) ?? 'unknown';
  let erased: string[] = [];
  const onErased = (id: number) => erased.push(name(id));

  /** limit 0: every download, not just 1000 (downloads/query-limit). */
  const everything = (): Promise<chrome.downloads.DownloadItem[]> => d.search({ limit: 0 });
  const clear = () =>
    t.quiet(async () => {
      for (const i of await everything()) {
        if (i.state === 'in_progress') await d.cancel(i.id);
        else if (i.state === 'complete' && i.exists) await d.removeFile(i.id).catch(() => {});
      }
      await d.erase({ limit: 0 });
      names.clear();
      ids.clear();
    });
  /**
   * Start one download and wait until it ends, or has its file if it won't. One at a time:
   * the cases depend on the order of the start and end times. (Called inside t.quiet.)
   */
  const add = async (as: string, from: string) => {
    const id: number = await d.download({ url: from.startsWith('http') ? from : t.url('files.test', from), filename: as, conflictAction: 'overwrite' });
    names.set(id, as);
    ids.set(as, id);
    for (let i = 0; i < 500; i++) {
      await t.wait(5); // keeps start times more than 1 ms apart, on the replica's clock too (query-dates)
      const [item] = await d.search({ id });
      // Failures back to back can crash the extension's worker (SPEC.md): leave a gap.
      if (item.state === 'interrupted') return t.wait(50);
      if (item.state !== 'in_progress' || (item.filename && (from === '/stall.txt' || item.danger !== 'safe'))) return;
    }
    throw new Error(`${as} did not finish`);
  };
  const fill = async () => {
    await clear();
    await t.quiet(async () => {
      for (const [as, from] of Object.entries(files)) await add(as, from);
      if (!progress) return;
      const waiting = async () => (await everything()).some((i) => i.state === 'in_progress' && i.danger === 'safe' && i.bytesReceived !== 2000);
      for (let i = 0; i < 500 && (await waiting()); i++) await t.wait(1);
      if (await waiting()) throw new Error('a stalled download did not report its bytes');
    });
  };
  const item = (as: string): Promise<chrome.downloads.DownloadItem> => t.quiet(async () => (await d.search({ id: ids.get(as) }))[0]);

  /** Without orderBy, Chrome's order changes from run to run: sort the names. */
  const listed = (q: Query, found: string[]) => ((q.orderBy as string[] | undefined)?.some((k) => k) ? found : [...found].sort());
  /** Chrome picks which ones a limit keeps the same way: without an order, record how many. */
  const outcome = (q: Query, found: string[]) => (q.limit && !(q.orderBy as string[] | undefined)?.some((k) => k) ? found.length : listed(q, found));

  const attempt = async (call: () => Promise<string[]>, q: Query) => {
    try {
      return outcome(q, await call());
    } catch (e) {
      return `error: ${(e as Error).message}`;
    }
  };
  const find = (q: Query) => attempt(async () => (await d.search(q)).map((i: { id: number }) => name(i.id)), q);
  return {
    d, fill, clear, item,
    id: (as: string) => ids.get(as)!,
    /** Record what search() finds. */
    async search(q: Query, label = JSON.stringify(q)) {
      t.record(`search ${label}`, await t.quiet(() => find(q)));
    },
    /**
     * Record what search() finds, then what erase() returns, the onErased events and what's
     * left. Starts again from the full set if anything was erased.
     */
    async both(q: Query, label = JSON.stringify(q), prepare?: () => Promise<unknown>) {
      erased = [];
      const { search, result, left } = await t.quiet(async () => {
        const search = await find(q);
        let count = 0;
        const result = await attempt(async () => {
          const gone: number[] = await d.erase(q);
          count = gone.length;
          return gone.map(name);
        }, q);
        for (let i = 0; i < 100 && erased.length < count; i++) await t.wait(1);
        await t.wait(1); // any event too many
        return { search, result, left: (await everything()).map((i) => name(i.id)).sort() };
      });
      t.record(label, { search, erase: result, onErased: outcome(q, erased), left: outcome({ limit: q.limit, orderBy: q.orderBy }, left) });
      if (left.length !== names.size) {
        await fill();
        await prepare?.();
      }
    },
    start: async () => {
      chrome.downloads.onErased.addListener(onErased);
      await fill();
    },
    finish: async () => {
      chrome.downloads.onErased.removeListener(onErased);
      await clear();
    },
  };
}

/** coversOptions for query options tried with both search() and erase() (their calls are quiet). */
export const coversQuery = (...options: string[]) => {
  const paths = options.map((o) => `query.${o}`);
  return { 'downloads.search': paths, 'downloads.erase': paths };
};
