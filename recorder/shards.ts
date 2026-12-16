/** What the recorder's shards (run.ts) and what runs after them (finish.ts) agree on. */

/** run.ts's exit code when it finished but some cases were unstable. Any other failure is a crash. */
export const UNSTABLE = 10;

/** In .recorder-raw: the version of the Chrome that recorded. */
export const VERSION_OUT = 'chrome-version.txt';

export const selectCases = (names: string[], filters: string[]) =>
  [...names].sort().filter((n) => !filters.length || filters.some((f) => n.startsWith(f)));

/**
 * Roughly how many seconds the slowest cases take (3 runs). Only used to share the work out
 * evenly: a missing or outdated number makes a full run slower, not wrong.
 */
const SECONDS: Record<string, number> = {
  'omnibox/edges': 113, 'declarativeNetRequest/redirects': 91, 'idle/goes-idle': 79, 'omnibox/input': 76,
  'downloads/query-states': 68, 'downloads/query-dates': 54, 'downloads/query-limit': 52, 'downloads/query-order': 51,
  'downloads/query-filters': 45, 'downloads/query-terms': 39, 'alarms/fire': 34, 'browsingData/basics': 31,
};
const OTHERS = 8;

/**
 * One shard's cases. The slowest are dealt first, each to the shard with the least to do.
 * The same cases always run in the same shards, in the same order. Cases in `together` go
 * to one shard as a block: the 'packed' extension's cases, because the force-install policy
 * they write is the whole machine's, and one shard removing it would uninstall the
 * extension from another's browser.
 */
export function casesInShard(names: string[], filters: string[], shard: number, shards: number, together: string[] = []) {
  const seconds = (n: string) => SECONDS[n] ?? OTHERS;
  const selected = selectCases(names, filters);
  const block = selected.filter((n) => together.includes(n));
  const units = selected.filter((n) => !together.includes(n)).map((n) => [n]);
  if (block.length) units.push(block);
  const unitSeconds = (u: string[]) => u.reduce((t, n) => t + seconds(n), 0);
  const load = Array.from({ length: shards }, () => ({ total: 0, names: [] as string[] }));
  for (const u of units.sort((a, b) => unitSeconds(b) - unitSeconds(a))) {
    const least = load.reduce((x, y) => (y.total < x.total ? y : x));
    least.total += unitSeconds(u);
    least.names.push(...u);
  }
  return load[shard].names.sort();
}
