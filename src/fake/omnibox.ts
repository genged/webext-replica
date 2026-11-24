/**
 * chrome.omnibox: the user typing the extension's keyword in the address bar.
 *
 * omnibox/input and omnibox/edges recorded real key presses, step by step:
 *  - Typing "rx " enters keyword mode, but nothing fires until the first character after it:
 *    then onInputStarted, then onInputChanged(text, suggest). Each later edit: onInputChanged
 *    (backspacing to an empty input too: onInputChanged('')).
 *  - Backspace on an empty input leaves keyword mode (onInputCancelled); the text is then
 *    "rx " as plain text, so a further Backspace and a space enter keyword mode again.
 *  - Enter: onInputCancelled, then onInputEntered(text, 'currentTab'); Alt+Enter gives
 *    'newForegroundTab'. On "rx " alone, nothing. Either way the address bar loses focus:
 *    a second Enter, or typing, does nothing until Ctrl+L.
 *  - Escape ends the session (onInputCancelled) but keeps the text and keyword mode: typing
 *    on starts a new session with the whole text ('a' then 'b' gives 'ab'). Escape outside a
 *    session reverts the address bar (no event).
 *  - Down ends the session (onInputCancelled) and moves to the extension's next suggestion,
 *    if there is one; Enter then enters that suggestion's content, or else the typed text.
 *  - Suggestions belong to one keystroke: each onInputChanged drops the previous ones, a
 *    suggest callback from an earlier keystroke is ignored, and a list with a description
 *    that isn't valid XML is ignored as a whole.
 *  - Shift+Delete on a deletable suggestion: onDeleteSuggestion(its description without markup).
 */
import type { Browser } from './browser.js';

interface Suggestion {
  content: string;
  description: string;
  deletable?: boolean;
}

export class Omnibox {
  /** The address bar has keyboard focus (Ctrl+L). */
  focused = false;
  /** The address bar's text: in keyword mode, what follows the keyword chip. */
  private text = '';
  private keywordMode = false;
  /** An input session is open: onInputStarted fired, nothing ended it yet. */
  private session = false;
  private suggestions: Suggestion[] = [];
  /** Which onInputChanged the current suggestions answer. */
  private request = 0;
  /** 0: the default (typed) suggestion; n: the extension's n-th suggestion. */
  private selected = 0;

  constructor(private b: Browser) {}

  private get keyword(): string | undefined {
    return (this.b.manifest.omnibox as { keyword?: string } | undefined)?.keyword;
  }

  private changed() {
    if (!this.session) {
      if (!this.text) return; // omnibox/input: "rx " alone fires nothing
      this.session = true;
      this.b.event('omnibox.onInputStarted').dispatch();
    }
    this.suggestions = [];
    this.selected = 0;
    const id = ++this.request;
    const suggest = (list: Suggestion[]) => {
      if (id !== this.request) return; // omnibox/edges: a stale callback is ignored
      if (list.some((s) => xmlError(s.description))) return; // omnibox/edges: the whole list
      this.suggestions = list.map((s) => ({ ...s }));
    };
    this.b.event('omnibox.onInputChanged').dispatch(this.text, suggest);
  }

  private end() {
    if (!this.session) return;
    this.session = false;
    this.b.event('omnibox.onInputCancelled').dispatch();
  }

  private reset() {
    this.text = '';
    this.keywordMode = false;
    this.suggestions = [];
    this.selected = 0;
  }

  /** Ctrl+L: focus the address bar, its text selected (typing replaces it). */
  focus() {
    this.end();
    this.reset();
    this.focused = true;
  }

  type(text: string) {
    if (!this.focused) return;
    for (const ch of text) {
      if (this.keywordMode) {
        this.text += ch;
        this.changed();
      } else if (ch === ' ' && this.keyword && this.text === this.keyword) {
        this.keywordMode = true;
        this.text = '';
      } else this.text += ch;
    }
  }

  /** A key in the focused address bar: Return, Alt+Return, Escape, Down, BackSpace, Shift+Delete. */
  key(keys: string) {
    if (!this.focused) return;
    const k = keys.toLowerCase();
    if (k === 'backspace') {
      if (!this.keywordMode) this.text = this.text.slice(0, -1);
      else if (this.text) {
        this.text = this.text.slice(0, -1);
        if (this.session) this.changed();
      } else {
        this.end();
        this.keywordMode = false;
        this.text = `${this.keyword} `;
      }
    } else if (k === 'return' || k === 'enter' || k === 'alt+return' || k === 'alt+enter') {
      const disposition = k.startsWith('alt+') ? 'newForegroundTab' : 'currentTab';
      const entered = !this.keywordMode ? undefined : this.selected > 0 ? this.suggestions[this.selected - 1]?.content : this.text || undefined;
      this.end();
      this.reset();
      this.focused = false;
      if (entered !== undefined) this.b.event('omnibox.onInputEntered').dispatch(entered, disposition);
    } else if (k === 'escape') {
      if (this.session) this.end();
      else this.reset();
    } else if (k === 'down') {
      if (!this.keywordMode) return;
      this.end();
      if (this.selected < this.suggestions.length) this.selected++;
    } else if (k === 'shift+delete') {
      const s = this.suggestions[this.selected - 1];
      if (this.selected > 0 && s?.deletable) this.b.event('omnibox.onDeleteSuggestion').dispatch(stripMarkup(s.description));
    }
  }
}

const stripMarkup = (description: string) =>
  description
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

const ENTITIES = new Set(['lt', 'gt', 'amp', 'quot', 'apos']);

/**
 * A suggestion's description is XML (<match>, <url>, <dim>), parsed inside a <fragment>
 * element with libxml2's messages (omnibox/default-suggestion): a bare '&', a bare '<', an
 * undefined entity, and mismatched or unclosed elements.
 */
function xmlError(description: string): string | undefined {
  const doc = `<fragment>${description}</fragment>`;
  const fail = (kind: string, what: string) => `Invalid XML: ${kind}: Entity: line 1: parser error : ${what}\n${doc}`;
  const stack: string[] = [];
  const token = /<(\/?)([A-Za-z_][\w.-]*)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<|&(?:([A-Za-z_][\w.-]*);|#\d+;|#x[0-9a-fA-F]+;)?/g;
  for (let m = token.exec(doc); m; m = token.exec(doc)) {
    if (m[0] === '<') return fail('bad content', 'StartTag: invalid element name');
    if (m[0] === '&') return fail('unbalanced elements', 'xmlParseEntityRef: no name');
    if (m[0].startsWith('&')) {
      if (m[5] !== undefined && !ENTITIES.has(m[5])) return fail('bad content', `Entity '${m[5]}' not defined`);
      continue;
    }
    const [, close, name, , selfClosing] = m;
    if (selfClosing) continue;
    if (!close) stack.push(name);
    else {
      const open = stack.pop();
      if (open !== name) return fail('bad content', `Opening and ending tag mismatch: ${open} line 1 and ${name}`);
    }
  }
  return undefined;
}

export function createOmniboxApi(b: Browser) {
  b.omnibox = new Omnibox(b);
  return {
    setDefaultSuggestion: b.api('omnibox', 'setDefaultSuggestion', (s: { description: string }) => {
      const err = xmlError(s.description);
      if (err) throw new Error(err);
      return undefined;
    }),
    onInputStarted: b.event('omnibox.onInputStarted'),
    onInputChanged: b.event('omnibox.onInputChanged'),
    onInputEntered: b.event('omnibox.onInputEntered'),
    onInputCancelled: b.event('omnibox.onInputCancelled'),
    onDeleteSuggestion: b.event('omnibox.onDeleteSuggestion'),
  };
}
