/**
 * What chrome.downloads.search() and erase() find. Both use this: in every recorded query
 * they pick the same downloads, in the same order (cases/downloads/query-*).
 */
import type { DownloadFixture } from './browser.js';

export interface DownloadItem {
  id: number;
  url: string;
  finalUrl: string;
  filename: string;
  mime: string;
  state: 'in_progress' | 'interrupted' | 'complete';
  paused: boolean;
  danger: 'safe' | NonNullable<DownloadFixture['danger']>;
  bytesReceived: number;
  totalBytes: number;
  fileSize: number;
  exists: boolean;
  startTime: string;
  endTime?: string;
  error?: string;
}

export type DownloadQuery = Record<string, unknown>;

/** downloads/query-limit: without a limit, at most 1000. Limit 0 is no limit. */
const DEFAULT_LIMIT = 1000;

/** downloads/query-dates: a download that hasn't ended counts as ended at Chrome's zero time. */
const endTime = (d: DownloadItem) => d.endTime ?? '1601-01-01T00:00:00.000Z';

/** downloads/query-states: a cancelled download is a state of its own in filters and sorting. */
const cancelled = (d: DownloadItem) => d.error === 'USER_CANCELED';
const stateRank = (d: DownloadItem) => (d.state === 'in_progress' ? 0 : d.state === 'complete' ? 1 : cancelled(d) ? 2 : 3);
const STATE_RANK: Record<string, number> = { in_progress: 0, complete: 1, interrupted: 2 };

/** The keys orderBy takes (downloads/query-order; dangerous ones come first in query-states). */
const SORT_KEYS: Record<string, (d: DownloadItem) => string | number> = {
  bytesReceived: (d) => d.bytesReceived,
  danger: (d) => (d.danger === 'safe' ? 1 : 0),
  endTime,
  exists: (d) => Number(d.exists),
  filename: (d) => d.filename,
  finalUrl: (d) => d.finalUrl,
  mime: (d) => d.mime,
  paused: (d) => Number(d.paused),
  startTime: (d) => d.startTime,
  state: stateRank,
  totalBytes: (d) => d.totalBytes,
  url: (d) => d.url,
};

type Filter = (d: DownloadItem, value: never) => boolean;

/**
 * Filters that compare a value. The dates compare as strings, whatever the format
 * (downloads/query-dates). `fileSize` and `error` are missing on purpose: Chrome accepts them
 * and filters nothing (downloads/query-filters, query-states).
 */
const FILTERS: Record<string, Filter> = {
  id: (d, v: number) => d.id === v,
  url: (d, v: string) => d.url === v,
  finalUrl: (d, v: string) => d.finalUrl === v,
  filename: (d, v: string) => d.filename === v,
  mime: (d, v: string) => d.mime === v,
  bytesReceived: (d, v: number) => d.bytesReceived === v,
  totalBytes: (d, v: number) => d.totalBytes === v,
  totalBytesGreater: (d, v: number) => d.totalBytes > v,
  totalBytesLess: (d, v: number) => d.totalBytes < v,
  startTime: (d, v: string) => d.startTime === v,
  startedAfter: (d, v: string) => d.startTime > v,
  startedBefore: (d, v: string) => d.startTime < v,
  endTime: (d, v: string) => endTime(d) === v,
  endedAfter: (d, v: string) => endTime(d) > v,
  endedBefore: (d, v: string) => endTime(d) < v,
  paused: (d, v: boolean) => d.paused === v,
  exists: (d, v: boolean) => d.exists === v,
  // downloads/query-states: 'interrupted' finds cancelled downloads, not failed ones.
  state: (d, v: string) => stateRank(d) === STATE_RANK[v],
  // downloads/query-states: 'safe' finds none of the downloads that report danger: 'safe'.
  danger: (d, v: string) => v !== 'safe' && d.danger === v,
};

const REGEX_FILTERS = {
  filenameRegex: (d: DownloadItem) => d.filename,
  urlRegex: (d: DownloadItem) => d.url,
  finalUrlRegex: (d: DownloadItem) => d.finalUrl,
};

export function queryDownloads(items: Iterable<DownloadItem>, q: DownloadQuery): DownloadItem[] {
  // Errors in Chrome's order (downloads/query-order).
  const limit = (q.limit as number | undefined) ?? DEFAULT_LIMIT;
  if (limit < 0) throw new Error('Invalid query limit');
  // downloads/query-order: empty keys are skipped.
  const sorters = ((q.orderBy as string[] | undefined) ?? []).filter(Boolean).map((key) => {
    const descending = key.startsWith('-');
    const name = descending ? key.slice(1) : key;
    if (!Object.hasOwn(SORT_KEYS, name)) throw new Error('Invalid orderBy field');
    return { value: SORT_KEYS[name], sign: descending ? -1 : 1 };
  });
  const tests: Array<(d: DownloadItem) => boolean> = [];
  for (const [name, text] of Object.entries(REGEX_FILTERS)) {
    if (q[name] === undefined) continue;
    const regex = compileDownloadRegex(q[name] as string);
    if (!regex) throw new Error('Invalid query filter');
    tests.push((d) => regex.test(text(d)));
  }
  for (const [name, filter] of Object.entries(FILTERS)) {
    if (q[name] !== undefined) tests.push((d) => filter(d, q[name] as never));
  }
  for (const term of (q.query as string[] | undefined) ?? []) {
    tests.push((d) => [d.filename, d.url, formatUrl(d.url), d.finalUrl, formatUrl(d.finalUrl)].some((text) => containsText(text, term)));
  }

  const found = [...items].filter((d) => tests.every((test) => test(d)));
  // Ties go by ID, ascending even for "-" keys (downloads/query-order). Without orderBy,
  // Chrome's order changes from run to run; the replica keeps the order they were started in.
  if (sorters.length) {
    found.sort((a, b) => {
      for (const { value, sign } of sorters) {
        const order = compare(value(a), value(b));
        if (order) return order * sign;
      }
      return a.id - b.id;
    });
  }
  return limit === 0 ? found : found.slice(0, limit);
}

/** Strings sort by their UTF-8 bytes, not alphabetically (downloads/query-terms). */
const compare = (a: string | number, b: string | number) =>
  typeof a === 'string' ? Buffer.compare(Buffer.from(a), Buffer.from(b as string)) : a - (b as number);

// ------------------------------------------------------------------ query terms

/** (encodeURIComponent leaves !'()*. alone.) */
const percentEncode = (c: string) => [...Buffer.from(c)].map((x) => `%${x.toString(16).padStart(2, '0')}`).join('');

/**
 * A URL as Chrome displays it, for `query` terms: these escapes are decoded, and others
 * ("/", "&", "!") are kept (downloads/query-terms, every ASCII symbol). Beyond ASCII only
 * letters, marks and digits are decoded (a "ü" is recorded).
 */
function formatUrl(url: string): string {
  return url.replace(/(?:%[0-9a-f]{2})+/gi, (run) =>
    run.replace(/%[0-7][0-9a-f]|(?:%[89a-f][0-9a-f])+/gi, (escaped) => {
      try {
        return decodeURIComponent(escaped).replace(/./gsu, (c) => (/[ "<>_~a-zA-Z0-9-]|(?![\0-\x7f])[\p{L}\p{M}\p{N}]/u.test(c) ? c : percentEncode(c)));
      } catch {
        return escaped; // not UTF-8
      }
    }),
  );
}

const collator = new Intl.Collator('en', { usage: 'search', sensitivity: 'base' });
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const ASCII = /^[\0-\x7f]*$/;

/**
 * Is the term in the text, ignoring case and accents ("strasse" is in "Straße", "stras" isn't)?
 * Chrome uses ICU's text search; this compares whole characters with the same ICU collation.
 * A leading "-" is part of the term: it doesn't exclude anything (downloads/query-terms).
 */
function containsText(text: string, term: string): boolean {
  if (ASCII.test(text) && ASCII.test(term)) return text.toLowerCase().includes(term.toLowerCase());
  const chars = [...segmenter.segment(text)].map((s) => s.segment);
  if (term === '') return true;
  for (let from = 0; from < chars.length; from++) {
    let part = '';
    // A match can be shorter or longer than the term ("ß" is "ss"), but not by more than this.
    for (let to = from; to < chars.length && to - from < term.length * 2; to++) {
      part += chars[to];
      if (collator.compare(part, term) === 0) return true;
    }
  }
  return false;
}

// ------------------------------------------------------------------ regexes (RE2)

/**
 * RE2 refuses a program over its memory limit (8MB by default: .{1000} and [a-z]{200} pass,
 * \pL{1000} doesn't). This is far below it: a rough upper bound on the instructions.
 */
const MAX_COST = 100_000;
const MAX_REPEAT = 1000;
const MAX_DEPTH = 100;

const unsupported = (what: string) =>
  new Error(`webext-replica can't evaluate this downloads regex: ${what} isn't supported (Chrome uses RE2, not JavaScript regexes). See SPEC.md, "Known limits of the evidence".`);

class Refused extends Error {}

/**
 * The JavaScript regex for an RE2 pattern in filenameRegex, urlRegex or finalUrlRegex;
 * undefined when Chrome is recorded refusing such a pattern (downloads/query-regex). It's
 * case-sensitive and can match any part of the text.
 *
 * Only syntax recorded to mean the same is translated. Anything else throws, so a regex never
 * matches the wrong downloads. (dnr.ts's compileRegex is for declarativeNetRequest: ASCII URLs,
 * case-insensitive by default, a 2KB limit, and it passes on syntax it doesn't know.)
 */
export function compileDownloadRegex(source: string): RegExp | undefined {
  let at = 0;
  if (/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(source)) throw unsupported('half of a surrogate pair');
  const literal = (c: string) => (/[\\^$.*+?()[\]{}|/]/.test(c) ? `\\${c}` : c);
  /** The next whole character. */
  const next = () => {
    const c = String.fromCodePoint(source.codePointAt(at)!);
    at += c.length;
    return c;
  };

  /** After a backslash. A class escape (\d) can't be one end of a range. */
  const escape = (inClass: boolean): { js: string; isSet?: boolean; isAssertion?: boolean } => {
    if (at >= source.length) throw new Refused();
    const c = next();
    if (c > '\x7f' || 'cuk'.includes(c)) throw new Refused();
    if (/[1-9]/.test(c) && !inClass && !/[0-9]/.test(source[at] ?? '')) throw new Refused(); // a backreference
    if (/[dw]/.test(c)) return { js: `\\${c}`, isSet: true };
    // RE2's \s is ASCII only, without \v.
    if (c === 's') return { js: inClass ? '\\t\\n\\f\\r ' : '[\\t\\n\\f\\r ]', isSet: true };
    if (!inClass && /[DW]/.test(c)) return { js: `\\${c}` };
    if (!inClass && c === 'S') return { js: '[^\\t\\n\\f\\r ]' };
    if (!inClass && /[bB]/.test(c)) return { js: `\\${c}`, isAssertion: true };
    if (/[nrtfv]/.test(c)) return { js: `\\${c}` };
    const hex = c === 'x' && /^[0-9a-fA-F]{2}/.exec(source.slice(at));
    if (hex) {
      at += 2;
      return { js: `\\x${hex[0]}` };
    }
    if (/\w/.test(c)) throw unsupported(`\\${c}`);
    return { js: inClass && c === '-' ? '\\-' : literal(c) };
  };

  const charClass = (): string => {
    let js = '[';
    if (source[at] === '^') {
      js += '^';
      at++;
    }
    if (source[at] === ']') {
      // RE2 reads a leading ] as a literal, so "[]" never ends.
      if (!source.includes(']', at + 1)) throw new Refused();
      throw unsupported('a leading ] in a character class');
    }
    for (let first = true; ; first = false) {
      if (at >= source.length) throw new Refused();
      if (source[at] === ']') {
        at++;
        return `${js}]`;
      }
      if (source.startsWith('[:', at)) throw unsupported('[:class:]');
      const member = () => {
        const c = next();
        return c === '\\' ? escape(true) : { js: c === '-' ? '\\-' : literal(c), isSet: false };
      };
      const hyphen = source[at] === '-';
      const start = member();
      if (hyphen && !first && source[at] !== ']') throw unsupported('a - in the middle of a character class');
      if (source[at] !== '-' || source[at + 1] === ']') {
        js += start.js;
        continue;
      }
      if (at + 1 >= source.length) throw new Refused(); // never ends
      if (hyphen) throw unsupported('a range that starts with -');
      at++;
      if (source[at] === '-' || source.startsWith('[:', at)) throw unsupported('this character range');
      const end = member();
      if (start.isSet || end.isSet) throw unsupported('a range with a class such as \\d');
      try {
        new RegExp(`[${start.js}-${end.js}]`, 'u');
      } catch {
        throw new Refused(); // the wrong way round, [b-a]
      }
      js += `${start.js}-${end.js}`;
    }
  };

  interface Part {
    js: string;
    cost: number;
    /** Has a counted repeat: RE2 limits the product of nested ones. */
    counted: boolean;
  }

  const alternatives = (depth: number): Part => {
    if (depth > MAX_DEPTH) throw unsupported('this many nested groups');
    const out: Part = { js: '', cost: 1, counted: false };
    while (at < source.length && source[at] !== ')') {
      const rest = source.slice(at);
      if (/^([*+?]|\{\d+(,\d*)?\})/.test(rest)) throw new Refused(); // nothing to repeat, or a second repeat
      const c = next();
      if (c === '|') {
        out.js += '|';
        out.cost++;
        continue;
      }
      let atom: Part = { js: '', cost: 12, counted: false }; // a class of any Unicode range is a dozen instructions or so
      let isAssertion = false;
      if (c === '(') {
        if (/^\?(=|!|<=|<!)/.test(source.slice(at))) throw new Refused();
        if (source.startsWith('?:', at)) at += 2;
        else if (source[at] === '?') throw unsupported(`(${source.slice(at, at + 2)}`);
        const inner = alternatives(depth + 1);
        if (source[at] !== ')') throw new Refused();
        at++;
        atom = { ...inner, js: `(?:${inner.js})`, cost: inner.cost + 2 };
      } else if (c === '[') {
        const start = at;
        atom.js = charClass();
        atom.cost = 12 * (at - start);
      } else if (c === '\\') {
        const e = escape(false);
        atom.js = e.js;
        isAssertion = !!e.isAssertion;
      } else if (c === '^' || c === '$') {
        // Not "$": with the u flag, V8 misses matches of a fixed length that end in "$" when
        // [^a] takes a character outside the BMP (/[^a]$/u.test('😀') is false in Node 26).
        atom.js = c === '$' ? '(?![^])' : c;
        isAssertion = true;
      } else {
        atom.js = c === '.' ? '[^\\n]' : literal(c);
      }
      const repeat = /^(?:[*+?]|\{(\d+)(?:,(\d*))?\})\??/.exec(source.slice(at));
      if (repeat) {
        const [text, min, max] = repeat;
        if (min !== undefined) {
          if (Number(min) > MAX_REPEAT || Number(max ?? 0) > MAX_REPEAT || (max && Number(max) < Number(min))) throw new Refused();
          if (atom.counted) throw unsupported('a counted repeat inside another');
          atom.cost *= Math.max(Number(min), Number(max ?? 0)) + 1;
          atom.counted = true;
        }
        if (isAssertion) throw unsupported('a repeat of ^, $, \\b or \\B');
        at += text.length;
        atom.js += text;
      }
      out.js += atom.js;
      out.cost += atom.cost;
      out.counted ||= atom.counted;
      if (out.cost > MAX_COST) throw unsupported('a regex this large');
    }
    return out;
  };

  try {
    const { js } = alternatives(0);
    if (at < source.length) return undefined; // an unmatched )
    return new RegExp(js, 'u');
  } catch (e) {
    if (e instanceof Refused) return undefined;
    if (e instanceof SyntaxError) throw unsupported('this syntax');
    throw e;
  }
}
