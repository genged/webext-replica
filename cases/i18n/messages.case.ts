import { defineCase } from '../../harness/case.js';

/** chrome.i18n with the recorder's _locales (en default, de partial); the browser runs in en-US. */
export default defineCase('i18n/messages', async (chrome, t) => {
  const c = chrome as any;
  t.record('hello', chrome.i18n.getMessage('hello'));
  t.record('greet', chrome.i18n.getMessage('greet', ['Ada', '3']));
  t.record('greet one arg', chrome.i18n.getMessage('greet', 'Ada'));
  t.record('greet no args', chrome.i18n.getMessage('greet'));
  t.record('dollar', chrome.i18n.getMessage('dollar', ['x']));
  t.record('missing', chrome.i18n.getMessage('nope'));
  t.record('case-insensitive', chrome.i18n.getMessage('HELLO'));
  t.record('@@extension_id', chrome.i18n.getMessage('@@extension_id'));
  t.record('@@ui_locale', chrome.i18n.getMessage('@@ui_locale'));
  t.record('@@bidi_dir', chrome.i18n.getMessage('@@bidi_dir'));
  t.record('@@bidi_start_edge', chrome.i18n.getMessage('@@bidi_start_edge'));
  t.record('getUILanguage', chrome.i18n.getUILanguage());
  await chrome.i18n.getAcceptLanguages();
  t.record('too many substitutions', chrome.i18n.getMessage('hello', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']));
  await t.attempt(() => c.i18n.getMessage(5));
});
