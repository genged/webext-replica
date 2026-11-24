/**
 * chrome.omnibox: the user typing the extension's keyword in the address bar.
 *
 * omnibox/input recorded real key presses, step by step:
 *  - "rx " enters keyword mode, but nothing fires until the first character after it:
 *    then onInputStarted, then onInputChanged(text, suggest). Each later edit: onInputChanged.
 *  - Enter: onInputCancelled, then onInputEntered(text, 'currentTab'); Alt+Enter gives
 *    'newForegroundTab'. Escape: onInputCancelled (a second Escape: nothing).
 *  - Down moves to the extension's first suggestion and ends the input session
 *    (onInputCancelled); Enter then enters that suggestion's content.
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
  private text = '';
  /** An input session is open: onInputStarted fired, nothing ended it yet. */
  private session = false;
  private suggestions: Suggestion[] = [];
  /** 0: the default (typed) suggestion; n: the extension's n-th suggestion. */
  private selected = 0;

  constructor(private b: Browser) {}

  private get keyword(): string | undefined {
    return (this.b.manifest.omnibox as { keyword?: string } | undefined)?.keyword;
  }

  /** The text after "keyword ", or undefined outside keyword mode. */
  private input(): string | undefined {
    const k = this.keyword;
    return k && this.text.startsWith(k + ' ') ? this.text.slice(k.length + 1) : undefined;
  }

  private changed() {
    const input = this.input();
    if (input === undefined) return;
    if (!this.session) {
      if (!input) return; // omnibox/input: "rx " alone fires nothing
      this.session = true;
      this.selected = 0;
      this.b.event('omnibox.onInputStarted').dispatch();
    }
    const suggest = (list: Suggestion[]) => {
      this.suggestions = list.map((s) => ({ ...s }));
    };
    this.b.event('omnibox.onInputChanged').dispatch(input, suggest);
  }

  private end() {
    if (!this.session) return;
    this.session = false;
    this.b.event('omnibox.onInputCancelled').dispatch();
  }

  /** Ctrl+L: focus the address bar, its text selected (typing replaces it). */
  focus() {
    this.end();
    this.focused = true;
    this.text = '';
    this.suggestions = [];
    this.selected = 0;
  }

  type(text: string) {
    for (const ch of text) {
      this.text += ch;
      this.changed();
    }
  }

  /** A key in the focused address bar: Return, Alt+Return, Escape, Down, BackSpace, Shift+Delete. */
  key(keys: string) {
    const k = keys.toLowerCase();
    if (k === 'backspace') {
      this.text = this.text.slice(0, -1);
      if (this.session) this.changed();
    } else if (k === 'return' || k === 'enter' || k === 'alt+return' || k === 'alt+enter') {
      const disposition = k.startsWith('alt+') ? 'newForegroundTab' : 'currentTab';
      const input = this.input();
      if (input === undefined) return;
      const entered = this.selected > 0 ? this.suggestions[this.selected - 1]?.content : input;
      this.end();
      this.focused = false;
      this.selected = 0;
      if (entered !== undefined) this.b.event('omnibox.onInputEntered').dispatch(entered, disposition);
    } else if (k === 'escape') {
      this.end();
    } else if (k === 'down') {
      if (this.input() === undefined || this.selected >= this.suggestions.length) return;
      this.selected++;
      this.end();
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
    .replace(/&amp;/g, '&');

/**
 * A suggestion's description is XML (<match>, <url>, <dim>). omnibox/default-suggestion
 * measured two errors: a bare '&', and an element left open.
 */
function xmlError(description: string): string | undefined {
  const doc = `<fragment>${description}</fragment>`;
  const fail = (kind: string, what: string) => `Invalid XML: ${kind}: Entity: line 1: parser error : ${what}\n${doc}`;
  const stack: string[] = [];
  const tag = /<(\/?)([A-Za-z_][\w.-]*)[^>]*?(\/?)>|&([A-Za-z_][\w.-]*;|#\d+;|#x[0-9a-fA-F]+;)?/g;
  for (let m = tag.exec(doc); m; m = tag.exec(doc)) {
    if (m[0].startsWith('&')) {
      if (!m[4]) return fail('unbalanced elements', 'xmlParseEntityRef: no name');
      continue;
    }
    const [, close, name, selfClosing] = m;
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
