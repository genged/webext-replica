/**
 * chrome.i18n, measured by cases/i18n/messages: messages come from the extension's
 * _locales (BrowserOptions.messages, or extensionRoot/_locales/<locale>/messages.json),
 * looked up in the UI locale, its language, then the manifest's default_locale.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser } from './browser.js';

interface Message {
  message: string;
  placeholders?: Record<string, { content: string }>;
}
type Catalog = Record<string, Message>;

function loadCatalog(b: Browser, locale: string): Catalog | undefined {
  const given = b.options.messages?.[locale];
  if (given) return given;
  if (!b.options.extensionRoot) return undefined;
  const file = join(b.options.extensionRoot, '_locales', locale, 'messages.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Catalog) : undefined;
}

/** Message names are case-insensitive (i18n/messages: 'HELLO' finds "hello"). */
function lookup(catalog: Catalog | undefined, name: string): Message | undefined {
  if (!catalog) return undefined;
  const key = Object.keys(catalog).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : catalog[key];
}

/** "$1".."$9" are substitutions and "$$" is a dollar sign; a missing substitution is empty. */
function substitute(text: string, subs: string[]): string {
  return text.replace(/\$(\$|[1-9])/g, (_m, d: string) => (d === '$' ? '$' : (subs[Number(d) - 1] ?? '')));
}

export function createI18nApi(b: Browser) {
  const locales = () => {
    const ui = b.uiLocale.replace('-', '_');
    const lang = ui.split('_')[0];
    const dflt = b.manifest.default_locale as string | undefined;
    return [...new Set([ui, lang, ...(dflt ? [dflt] : [])])];
  };
  const find = (name: string) => {
    for (const l of locales()) {
      const m = lookup(loadCatalog(b, l), name);
      if (m) return m;
    }
    return undefined;
  };
  const predefined = (name: string): string | undefined => {
    const rtl = /^(ar|fa|he|ur)\b/.test(b.uiLocale);
    switch (name.toLowerCase()) {
      case '@@extension_id':
        return b.extensionId;
      case '@@ui_locale':
        return b.uiLocale.replace('-', '_');
      case '@@bidi_dir':
        return rtl ? 'rtl' : 'ltr';
      case '@@bidi_reversed_dir':
        return rtl ? 'ltr' : 'rtl';
      case '@@bidi_start_edge':
        return rtl ? 'right' : 'left';
      case '@@bidi_end_edge':
        return rtl ? 'left' : 'right';
      default:
        return undefined;
    }
  };
  return {
    getMessage: b.api(
      'i18n',
      'getMessage',
      (name: string, substitutions?: unknown, options?: { escapeLt?: boolean }) => {
        // i18n/escape-lt: a substitution is a string or a list (whose items are made strings);
        // any other value, like a number or an object, substitutes nothing.
        const subs = Array.isArray(substitutions) ? substitutions.map(String) : typeof substitutions === 'string' ? [substitutions] : [];
        // i18n/messages: more than nine substitutions returns undefined.
        if (subs.length > 9) return undefined;
        const pre = predefined(name);
        if (pre !== undefined) return pre;
        const m = find(name);
        if (!m) return ''; // i18n/messages: an unknown message is ''
        const placeholders = Object.fromEntries(Object.entries(m.placeholders ?? {}).map(([k, v]) => [k.toLowerCase(), v.content]));
        // $NAME$ placeholders expand to their content, then $1..$9 and $$ apply to the whole.
        const expanded = m.message.replace(/\$([A-Za-z0-9_@]+)\$/g, (whole, p: string) => placeholders[p.toLowerCase()] ?? whole);
        // i18n/escape-lt: escapeLt turns "<" into "&lt;" in the message and in what its
        // placeholders hold, but not in the substitutions.
        return substitute(options?.escapeLt ? expanded.replace(/</g, '&lt;') : expanded, subs);
      },
      { sync: true },
    ),
    getUILanguage: b.api('i18n', 'getUILanguage', () => b.uiLocale, { sync: true }),
    getAcceptLanguages: b.api('i18n', 'getAcceptLanguages', () => [b.uiLocale, b.uiLocale.split('-')[0]].filter((x, i, a) => a.indexOf(x) === i)),
  };
}
