import { defineCase } from '../../harness/case.js';

/**
 * Typing the extension's keyword ("rx") in the address bar, then text: the input session's
 * events, step by step, from real key presses. Events are collected per step (onInputChanged's
 * second argument is a function, which t.listen can't record).
 */
export default defineCase('omnibox/input', async (chrome, t) => {
  let fired: unknown[] = [];
  const o = chrome.omnibox;
  o.onInputStarted.addListener(() => fired.push('started'));
  o.onInputChanged.addListener((text, suggest) => {
    fired.push(['changed', text, typeof suggest]);
    suggest([
      { content: 'one ' + text, description: 'First' },
      { content: 'two', description: 'Second <match>x</match>', deletable: true },
    ]);
  });
  o.onInputEntered.addListener((text, disposition) => fired.push(['entered', text, disposition]));
  o.onInputCancelled.addListener(() => fired.push('cancelled'));
  o.onDeleteSuggestion.addListener((text) => fired.push(['deleted', text]));
  await chrome.omnibox.setDefaultSuggestion({ description: 'Run <match>%s</match>' });
  const win = await t.createWindow({ host: 'omni.test' });
  const step = async (label: string, a: Parameters<typeof t.host>[0]) => {
    await t.host(a);
    await t.wait(300);
    t.record(label, fired);
    fired = [];
  };
  await step('ctrl+l', { op: 'keys', keys: 'Control+l' });
  await step('type r', { op: 'type', text: 'r' });
  await step('type x', { op: 'type', text: 'x' });
  await step('type space', { op: 'type', text: ' ' });
  await step('type a', { op: 'type', text: 'a' });
  await step('type b', { op: 'type', text: 'b' });
  await step('backspace', { op: 'keys', keys: 'BackSpace' });
  await step('enter', { op: 'keys', keys: 'Return' });
  t.record('tabs', (await t.quiet(() => chrome.tabs.query({ windowId: win.id! }))).map((x) => x.url));
  await step('ctrl+l', { op: 'keys', keys: 'Control+l' });
  await step('type rx q', { op: 'type', text: 'rx q' });
  await step('escape', { op: 'keys', keys: 'Escape' });
  await step('escape', { op: 'keys', keys: 'Escape' });
  await step('ctrl+l', { op: 'keys', keys: 'Control+l' });
  await step('type rx t', { op: 'type', text: 'rx t' });
  await step('down', { op: 'keys', keys: 'Down' });
  await step('enter', { op: 'keys', keys: 'Return' });
  await step('ctrl+l', { op: 'keys', keys: 'Control+l' });
  await step('type rx w', { op: 'type', text: 'rx w' });
  await step('alt+enter', { op: 'keys', keys: 'Alt+Return' });
  t.record('tabs', (await t.quiet(() => chrome.tabs.query({ windowId: win.id! }))).map((x) => x.url));
  await step('ctrl+l', { op: 'keys', keys: 'Control+l' });
  await step('type rx z', { op: 'type', text: 'rx z' });
  await step('down', { op: 'keys', keys: 'Down' });
  await step('down', { op: 'keys', keys: 'Down' });
  await step('shift+delete', { op: 'keys', keys: 'Shift+Delete' });
  await step('escape', { op: 'keys', keys: 'Escape' });
  await step('escape', { op: 'keys', keys: 'Escape' });
  await t.quiet(() => chrome.windows.remove(win.id!));
}, { covers: ['omnibox.onInputStarted', 'omnibox.onInputChanged', 'omnibox.onInputEntered', 'omnibox.onInputCancelled', 'omnibox.onDeleteSuggestion'] });
