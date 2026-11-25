import { defineCase } from '../../harness/case.js';

/**
 * Omnibox sequences beyond one clean session: typing again after Escape (no Ctrl+L), Enter
 * twice, Enter on "rx " alone, backspacing out of keyword mode, suggestions that go stale,
 * a stale suggest callback, and a suggestion whose description isn't valid XML.
 */
export default defineCase('omnibox/edges', async (chrome, t) => {
  let fired: unknown[] = [];
  let saved: ((s: chrome.omnibox.SuggestResult[]) => void) | undefined;
  const o = chrome.omnibox;
  o.onInputStarted.addListener(() => fired.push('started'));
  o.onInputChanged.addListener((text, suggest) => {
    fired.push(['changed', text]);
    if (text === 'a') suggest([{ content: 'sugA', description: 'For a' }]);
    if (text === 's') saved = suggest;
    if (text === 'q') suggest([{ content: 'bad', description: '<match>x' }, { content: 'good', description: 'ok' }]);
  });
  o.onInputEntered.addListener((text, disposition) => fired.push(['entered', text, disposition]));
  o.onInputCancelled.addListener(() => fired.push('cancelled'));
  const win = await t.createWindow({ host: 'omni.test' });
  const step = async (label: string, a: Parameters<typeof t.host>[0]) => {
    await t.host(a);
    await t.wait(300);
    t.record(label, fired);
    fired = [];
  };
  const ctrlL = { op: 'keys', keys: 'Control+l' } as const;
  const type = (text: string) => ({ op: 'type', text }) as const;
  const key = (keys: string) => ({ op: 'keys', keys }) as const;

  // Escape, then keep typing without Ctrl+L.
  await step('ctrl+l', ctrlL);
  await step('type rx a', type('rx a'));
  await step('escape', key('Escape'));
  await step('type b', type('b'));
  await step('escape', key('Escape'));
  await step('escape', key('Escape'));
  await step('escape', key('Escape'));
  // Enter twice.
  await step('ctrl+l', ctrlL);
  await step('type rx c', type('rx c'));
  await step('enter', key('Return'));
  await step('enter again', key('Return'));
  await step('type d', type('d'));
  await step('escape', key('Escape'));
  await step('escape', key('Escape'));
  // Backspace out of keyword mode, then back in.
  await step('ctrl+l', ctrlL);
  await step('type rx e', type('rx e'));
  await step('backspace', key('BackSpace'));
  await step('backspace', key('BackSpace'));
  await step('backspace', key('BackSpace'));
  await step('type space', type(' '));
  await step('type f', type('f'));
  await step('escape', key('Escape'));
  await step('escape', key('Escape'));
  // Stale suggestions: 'a' has one, 'az' has none.
  await step('ctrl+l', ctrlL);
  await step('type rx a', type('rx a'));
  await step('type z', type('z'));
  await step('down', key('Down'));
  await step('enter', key('Return'));
  // A suggest callback kept from an earlier keystroke.
  await step('ctrl+l', ctrlL);
  await step('type rx s', type('rx s'));
  await step('type t', type('t'));
  saved?.([{ content: 'STALE', description: 'stale' }]);
  await step('down', key('Down'));
  await step('enter', key('Return'));
  // A suggestion with invalid XML next to a good one.
  await step('ctrl+l', ctrlL);
  await step('type rx q', type('rx q'));
  await step('down', key('Down'));
  await step('enter', key('Return'));
  // Enter on the keyword and space alone.
  await step('ctrl+l', ctrlL);
  await step('type rx space', type('rx '));
  await step('enter', key('Return'));
  t.record('tab', (await t.quiet(() => chrome.tabs.query({ windowId: win.id! }))).map((x) => x.url));
  await t.quiet(() => chrome.windows.remove(win.id!));
}, { covers: ['omnibox.onInputStarted', 'omnibox.onInputChanged', 'omnibox.onInputEntered', 'omnibox.onInputCancelled'] });
