# webext-replica

**Unit-test Chrome extensions without a browser.** webext-replica is an in-memory replica of
the Chrome extension APIs (`chrome.tabs`, `chrome.storage`, `chrome.runtime` and more than 30
other namespaces) for Vitest and Jest: a fake `chrome` with real behavior, so you don't write
mocks. It is built for Manifest V3 browser extensions. Every behavior it supports is verified
against real Chrome, and tests run in milliseconds.

[![npm version](https://img.shields.io/npm/v/webext-replica.svg)](https://www.npmjs.com/package/webext-replica)
[![CI](https://github.com/genged/webext-replica/actions/workflows/ci.yml/badge.svg)](https://github.com/genged/webext-replica/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/npm/l/webext-replica.svg)](LICENSE)

```ts
import { expect, test } from 'vitest';
import { replica } from 'webext-replica';
import { closeDuplicateTabs } from '../src/background'; // your extension's code

test('closes duplicate tabs, keeps the active one', async () => {
  const win = await replica.seed.window([
    { url: 'https://a.com' },
    { url: 'https://a.com', active: true },
    { url: 'https://b.com' },
  ]);

  await closeDuplicateTabs();

  const tabs = await chrome.tabs.query({ windowId: win.id });
  expect(tabs).toMatchObject([
    { url: 'https://a.com/', active: true, index: 0 },
    { url: 'https://b.com/', index: 1 },
  ]);
});
```

Note `https://a.com/`: Chrome canonicalizes URLs, so the replica does too. Indexes shift
when tabs close, events fire in Chrome's order, storage quotas throw, and a service worker
that goes idle loses its memory.

- **A working `chrome`, not stubs.** Calls return what Chrome returns, from shared in-memory
  state. You don't write a mock for each call.
- **The MV3 service worker lifecycle.** Stop, crash and wake the worker, restart the browser,
  and install an update, each in one line.
- **Verified against real Chrome.** Every case runs in Chrome and in the replica, and the two
  traces must match byte for byte.
- **No silent guesses.** A test that touches behavior no recording covers fails, and the error
  says what to do.
- **Vitest and Jest**, with types from `@types/chrome`.

## Contents

- [Why webext-replica](#why-webext-replica)
  - [How fast is it?](#how-fast-is-it)
- [Quick start](#quick-start)
- [Use it with Jest](#use-it-with-jest)
- [Other test runners](#other-test-runners)
- [Writing tests: `chrome` and `replica`](#writing-tests-chrome-and-replica)
- [Test the MV3 service worker lifecycle](#test-the-mv3-service-worker-lifecycle)
- [Test content scripts, offscreen documents and i18n](#test-content-scripts-offscreen-documents-and-i18n)
- [Options](#options)
- [Supported Chrome APIs](#supported-chrome-apis)
- [Unverified behavior fails loudly](#unverified-behavior-fails-loudly)
- [Manifest V3 only](#manifest-v3-only)
- [What still needs a real browser](#what-still-needs-a-real-browser)
- [FAQ](#faq)
- [For AI coding agents](#for-ai-coding-agents)
- [How it's verified](#how-its-verified)
- [Contributing](#contributing)

## Why webext-replica

Extension code calls a global `chrome` that only exists inside a browser. Until now there
were two ways to test it:

- **Stub libraries** (jest-chrome, sinon-chrome) copy the API's shape but have no
  behavior, so every test hand-writes its own results.
- **Real-browser tests** (Playwright, Puppeteer) are faithful, but slow, and can be flaky.

Bugs around tab indexes, event order and the MV3 service worker lifecycle slip through
both. webext-replica combines the speed of a fake with the trust of a real browser.

| | Stub libraries | Real-browser tests | webext-replica |
| --- | --- | --- | --- |
| Runs in | Node | Chrome | Node |
| Speed | Milliseconds | Seconds, and can be flaky | Milliseconds |
| What `chrome.tabs.query()` returns | What the test stubbed | What Chrome returns | What Chrome returns |
| Events, tab indexes, quotas, permissions | Hand-written in each test | Real | Modeled, and recorded from Chrome |
| Service worker stopping and waking | Not modeled | Real, but stopping it takes CDP | `replica.worker.idle()` and `wake()` |
| Evidence | None | It is Chrome | Recordings of Chrome, matched byte for byte |

Real Chrome is the judge: see [How it's verified](#how-its-verified).

### How fast is it?

**16× to 38× faster per test than Playwright**, on the same 6 tests of the
[example extension](https://github.com/genged/webext-replica/tree/main/examples/tab-tidy):

| | Per test | Whole run, with startup |
| --- | --- | --- |
| **webext-replica** (Vitest) | **18 ms** | **0.8 s** |
| Playwright, one Chrome for all tests | 294 ms (16×) | 2.2 s (2.7×) |
| Playwright, a fresh Chrome per test | 695 ms (38×) | 4.7 s (5.6×) |

The replica gives every test a clean browser, so the last row is the closest comparison. In a
suite this small, most of the replica's run is Vitest starting up. That happens once, so the
gap grows as you add tests.

These are medians of 7 runs on a 2-CPU Linux VM with headless Chrome 159, and pages served from
memory. The replica's time per test includes its setup and teardown but not Vitest's startup;
Playwright's includes launching and closing Chrome. Your times will differ. To measure them, clone
this repo and run `npm ci`, `npx playwright install chromium` and `npm run bench`
([source](https://github.com/genged/webext-replica/tree/main/bench)).

## Quick start

You need Node 18 or later, Vitest 1 or later, and a Manifest V3 extension.

**1. Install.**

```bash
npm i -D webext-replica vitest @types/chrome
```

**2. Add the plugin** to `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';
import { replica } from 'webext-replica/vitest';

export default defineConfig({
  plugins: [
    replica({
      manifest: './manifest.json',        // permissions are enforced as in Chrome
      background: './src/background.ts', // started before each test, restartable
      chrome: 'stable',
    }),
  ],
});
```

Before each test the plugin creates a fresh browser, installs `globalThis.chrome`, and
starts your background script. After each test it fails the test if a `chrome` event
listener threw.

**3. Write a test.** Say this is your background script, and the manifest has the `storage`
permission and an `action`:

```ts
// src/background.ts: counts clicks on the toolbar button and shows the count on its badge.
chrome.action.onClicked.addListener(async () => {
  const { clicks = 0 } = await chrome.storage.local.get<{ clicks?: number }>('clicks');
  await chrome.storage.local.set({ clicks: clicks + 1 });
  await chrome.action.setBadgeText({ text: String(clicks + 1) });
});
```

```ts
// test/background.test.ts
import { beforeEach, expect, test } from 'vitest';
import { replica } from 'webext-replica';

beforeEach(async () => {
  // A fresh browser has no windows. Seeding creates state without firing events.
  await replica.seed.window([{ url: 'https://example.com' }]);
});

test('counts clicks on the toolbar button', async () => {
  await replica.user.clickAction();
  await replica.user.clickAction();

  expect(await chrome.storage.local.get('clicks')).toEqual({ clicks: 2 });
  expect(await chrome.action.getBadgeText({})).toBe('2');
});

test('the count survives a service worker restart', async () => {
  await replica.user.clickAction();
  await replica.worker.idle(); // MV3: the worker stops and loses its memory
  await replica.user.clickAction(); // the click wakes it, as in Chrome

  expect(await chrome.storage.local.get('clicks')).toEqual({ clicks: 2 });
});
```

**4. Run it.**

```bash
npx vitest run
```

If TypeScript doesn't know `chrome`, add `"types": ["chrome"]` to `compilerOptions` in
`tsconfig.json`.

[examples/tab-tidy](https://github.com/genged/webext-replica/tree/main/examples/tab-tidy) is a complete demo extension with its tests.

## Use it with Jest

```bash
npm i -D webext-replica jest ts-jest @types/chrome
```

```js
// jest.config.js
const { replica } = require('webext-replica/jest');

module.exports = replica(
  { manifest: './manifest.json', background: './src/background.ts', chrome: 'stable' },
  { preset: 'ts-jest', testEnvironment: 'node' }, // the rest of your Jest config
);
```

`replica(options, config)` returns your Jest config with the setup file added. It needs Jest
29.6 or later, does the same as the Vitest plugin, and takes the same [options](#options).
Paths resolve against the config's `rootDir` (or a `rootDir` option), else the working directory. Each test gets a fresh
instance of your background script (`jest.isolateModules`). CommonJS transforms (ts-jest,
babel-jest) and Jest's native ESM mode (`jest.config.mjs`, `--experimental-vm-modules`) both
work. [examples/tab-tidy-jest](https://github.com/genged/webext-replica/tree/main/examples/tab-tidy-jest) runs the demo extension's tests this way.

## Other test runners

The package works without a plugin. Create a browser and install `chrome` before each test,
and do the plugins' checks after it. With `node:test`:

```js
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installChrome, replica, resetReplica } from 'webext-replica';

const manifest = JSON.parse(readFileSync('./manifest.json', 'utf8'));

beforeEach(() => {
  resetReplica({ manifest }); // a fresh browser
  installChrome();            // globalThis.chrome
});

afterEach(async () => {
  await replica.settle();
  assert.deepEqual(replica.listenerErrors(), []); // a chrome event listener threw
  assert.deepEqual(replica.takeBlocked(), []);    // an unverified or unsupported call
});

test('storage round-trips', async () => {
  await chrome.storage.local.set({ a: 1 });
  assert.deepEqual(await chrome.storage.local.get('a'), { a: 1 });
});
```

`resetReplica` takes loaders, not paths: `background: () => import(…)` must return a fresh
module instance on each call. The plugins do that for you.

## Writing tests: `chrome` and `replica`

There are two objects, and they are never mixed:

| Object | What it is | Who uses it |
| --- | --- | --- |
| `chrome` | The extension API exactly as Chrome exposes it | Your extension code and your assertions |
| `replica` | Controls for seeding state and simulating the user and browser | Tests only |

`chrome` is a global. `replica` is imported: `import { replica } from 'webext-replica'`.
`chrome` has only what Chrome has, so your code can't come to depend on test-only features.

A test usually has three steps: seed state with `replica.seed`, act through your own code or
`replica.user`, then assert through `chrome`. The test body runs as an extension page.

**Starting state**

| Control | Does |
| --- | --- |
| `replica.seed` | `window(tabs, opts)`, `tab(windowId, tab)`, `storage({ local, sync, session, managed })`, `topSites(sites)`, `readingList(entries)`. Starting state, no events fired. |
| `replica.admin` | `setPolicy(values)`: an enterprise policy (`chrome.storage.managed`), checked against your managed schema. |
| `replica.permissions` | `grant`, `revoke`, `answerPrompt`, `requests`, `has` |

**The user, pages and other extensions**

| Control | Does |
| --- | --- |
| `replica.user`: tabs and windows | `openTab({ url, windowId, active, index, openerTabId })`, `closeTab(tabId)`, `activateTab(tabId)`, `dragTab(tabId, { index, windowId })`, `navigate(tabId, url)`, `reload(tabId)`, `closeWindow(windowId)`, `focusWindow(windowId)` |
| `replica.user`: toolbar, menus, keys | `clickAction()`, `pinAction(pinned)`, `clickMenuItem(id, { linkUrl, tabId })`, `pressCommand(name)`, `pressKeys('Ctrl+Shift+Y')` |
| `replica.user`: notifications | `clickNotification(id, buttonIndex?)`, `closeNotification(id)`, `blockNotifications(blocked?)` |
| `replica.user`: the extension's settings | `grantSite(origin)`, `disableExtension()`, `enableExtension()` |
| `replica.user`: the rest | `setIdleState(state)`, `sortBookmarks(folderId)`, `omnibox.type(text)`, `omnibox.key(key)`, `omnibox.focus()` |
| `replica.user.gesture(fn)` | Run code as if the user just clicked (`permissions.request` needs it). |
| `replica.inPage(tabId)` | `pushState`, `replaceState`, `setHash`, `open`: what the page's own script does (webNavigation events). |
| `replica.external` | `sendMessage`, `connect`: another extension messaging yours. |
| `replica.page(name)` | An extension page (`popup`, `options`). `page.run(fn)` runs code as that page. |
| `replica.content.contexts(tabId)` | The content scripts running in a tab. `context.run(fn)` runs code as one. |

**The browser, the worker and time**

| Control | Does |
| --- | --- |
| `replica.worker` | `start`, `idle`, `crash`, `wake`, `state`, `run`. Controls the MV3 service worker. |
| `replica.restartBrowser()` | Quit the browser and start it again on the same profile: `runtime.onStartup`, windows and session state gone, local storage and alarms kept. |
| `replica.publishUpdate({ version })` | Publish a new version on the extension's update server. `chrome.runtime.requestUpdateCheck()` finds it (`onUpdateAvailable`), and `chrome.runtime.reload()` or a restart installs it (`onInstalled` with `reason: 'update'`). |
| `replica.clock` | `tick('5m')`, `now`, `set`. Virtual time (from 2026-01-01) for alarms, history, cookies and the like. Times you pass to `chrome` (`browsingData`'s `since`, `history.search`'s `startTime`) are in this clock: use `replica.clock.now()`, not `Date.now()`. |
| `replica.settle()` | Wait for page loads, woken workers and listener chains. |

**What happened**

| Control | Does |
| --- | --- |
| `replica.events()` | Every event the replica dispatched, in order. `replica.events('tabs')` filters by namespace or event. |
| `replica.notifications` | `shown()`, `active()`. What the user would see. |
| `replica.action` | `badgeText(tabId?)`, `title(tabId?)`. What the toolbar button shows. |
| `replica.takeBlocked()` | The calls the replica blocked (`UnverifiedError`, `UnsupportedError`), which it then forgets. A test that blocked one fails unless it takes it. |

`replica.page` and `replica.content.contexts` return contexts. Code passed to `run` makes its
`chrome` calls as that page or content script, and the listeners it adds belong to it. When
the action has a popup, `replica.user.clickAction()` opens it and returns its page.

```ts
test('the popup asks the worker for the count', async () => {
  await replica.seed.storage({ local: { clicks: 3 } });
  const popup = replica.page('popup');
  const reply = await popup.run(() => chrome.runtime.sendMessage({ type: 'get-clicks' }));
  expect(reply).toEqual({ clicks: 3 });
});
```

## Test the MV3 service worker lifecycle

```ts
test('survives service worker restart', async () => {
  await chrome.runtime.sendMessage({ type: 'save-session' });
  await replica.worker.idle(); // worker shuts down: its listeners and globals are gone
  await replica.worker.wake();
  expect(await chrome.storage.session.get('session')).toBeDefined();
});
```

While the worker is stopped, events it listened to wake it, as in Chrome. A message,
a tab event or an alarm re-runs your background script from scratch and delivers the
event to the fresh instance. A response the worker promised but never sent rejects the
sender, with Chrome's message. Code started by `replica.worker` runs in the worker's
context. The test body runs as an extension page. As in Chrome, a context never receives
its own `runtime.sendMessage`.

All of this is recorded in real Chrome: the recorder stops its own service worker over
CDP and wakes it with an event (`cases/worker/*`).

Browser restarts, reloads and updates work the same way:

```ts
test('migrates storage when an update is installed', async () => {
  replica.publishUpdate({ version: '2.0.0' });
  await replica.worker.run(() => chrome.runtime.requestUpdateCheck()); // update_available, then onUpdateAvailable
  await replica.worker.run(() => chrome.runtime.reload()); // onInstalled({ reason: 'update', previousVersion })
  await replica.settle();
  expect(await chrome.storage.local.get('schema')).toEqual({ schema: 2 });
});

test('restores its state at startup', async () => {
  await replica.restartBrowser(); // onStartup in a new worker instance; storage.session is empty
  expect(await chrome.storage.local.get('restored')).toEqual({ restored: true });
});
```

They are recorded with the recorder's extension installed for real, from a packed `.crx`
force-installed by policy (`cases/runtime/startup`, `reload`, `update-*`).

## Test content scripts, offscreen documents and i18n

```ts
replica({
  manifest: './manifest.json', // content_scripts: [{ matches: ['https://*/*'], js: ['content.js'] }]
  contentScripts: { 'content.js': './src/content.ts' },
});
```

When a page matching the manifest's `content_scripts` finishes loading, the replica runs
a fresh instance of your content script for that document. `tabs.sendMessage` reaches it,
and its `runtime.sendMessage` reaches the worker, with the `tab`, `frameId` and
`documentId` Chrome reports. Navigating away tears it down. Scripts registered with
`scripting.registerContentScripts` inject the same way, and `scripting.executeScript`
runs its function in the tab's content-script context.

```ts
test('the content script answers, and its messages reach the worker', async () => {
  const win = await replica.seed.window();
  const tab = await replica.user.openTab({ windowId: win.id, url: 'https://example.com/' });

  // The test body is an extension page: it can message the content script.
  expect(await chrome.tabs.sendMessage(tab.id!, { type: 'ping' })).toBe('pong');

  // Run code as the content script: its message reaches the worker, with sender.tab.
  const [content] = replica.content.contexts(tab.id!);
  const reply = await content.run(() => chrome.runtime.sendMessage({ type: 'get-clicks' }));
  expect(reply).toEqual({ clicks: 0 });
});
```

Offscreen documents work like content scripts: give a module per page, and
`offscreen.createDocument` runs it as an extension page that receives runtime messages.

```ts
replica({ manifest: './manifest.json', pages: { 'offscreen.html': './src/offscreen.ts' } });
```

`chrome.i18n` reads `_locales` next to the manifest (or `extensionRoot`), in the UI
locale `en-US` unless `uiLocale` says otherwise.

## Options

The Vitest plugin (`replica(options)`) and the Jest helper (`replica(options, jestConfig)`)
take the same options. Paths are relative to the project root.

| Option | Does |
| --- | --- |
| `manifest` | Path to `manifest.json`, or the manifest itself. Its permissions are enforced as in Chrome: without `tabs`, a tab has no `url`. Without a manifest, every permission is granted. |
| `background` | The service worker's source module. A fresh instance starts before each test. |
| `startWorker` | Whether to start the worker before each test. Default: `true` when `background` is set. |
| `contentScripts` | Source modules by the `js` path in the manifest's `content_scripts`: `{ 'content.js': './src/content.ts' }`. |
| `pages` | Extension page modules by path: `{ 'offscreen.html': './src/offscreen.ts' }`. |
| `chrome` | The Chrome your tests assume. `'stable'` accepts the version this release was verified against. A major version number fails if the release was recorded with another. |
| `allowUnverified` | Behaviors to allow although no recording covers them: names, namespaces or `'*'`. See [Unverified behavior fails loudly](#unverified-behavior-fails-loudly). |
| `extensionRoot` | The extension's directory, for `_locales` and files. Default: the manifest's directory. |
| `uiLocale` | The browser's UI language for `chrome.i18n`. Default `'en-US'`. |
| `failingHosts` | Hosts whose pages fail to load, with the error: `{ 'down.test': 'net::ERR_CONNECTION_REFUSED' }`. |
| `userScriptsEnabled` | The user turned on "Allow User Scripts". `chrome.userScripts` exists only then. |

`createReplica(options)` and `resetReplica(options)` take a few more (`ReplicaOptions`):
`downloads` (what downloaded URLs answer), `downloadsDir`, `authHosts` (hosts that answer 401
until `webRequest.onAuthRequired` gives credentials), `extensions` (other installed extensions,
for `chrome.management`) and `messages` (i18n messages, instead of `_locales`). The plugins
don't pass these. A test that needs one creates its own browser first:
`resetReplica({ manifest, downloads: { 'https://a.test/x.json': { body: '{}', mime: 'application/json' } } })`.

## Supported Chrome APIs

Release 0.3 is verified against **Chrome for Testing 159.0.8154.107**: more than 480
behaviors in 34 namespaces. [SPEC.md](SPEC.md#behaviors) lists every function and event with
its status and the case that measured it.

| API | What works |
| --- | --- |
| `chrome.tabs` | create, get, query, update, move, remove, duplicate, highlight, reload, sendMessage, and every tab-strip event. Pinned regions, multi-selection, openers, permission gating of `url`/`title`, and Chrome's exact argument-validation messages. Also discard, back/forward history, zoom, captureVisibleTab, detectLanguage. |
| `chrome.windows` | create, get, getAll, getCurrent, getLastFocused, update, remove, focus. |
| `chrome.storage` | local, sync, session and managed: get/set/remove/clear/getKeys/getBytesInUse, `onChanged`, value conversion, quotas, and session storage's heap-byte accounting. |
| `chrome.runtime` | One-time messages and long-lived ports (`runtime.connect`, `tabs.connect`) between the worker, pages and content scripts. onInstalled, onStartup, reload, update checks, getURL, getManifest, id, lastError. |
| The service worker lifecycle | What survives a restart, waking on events, and promised responses that never arrive. |
| `chrome.tabGroups` | With `tabs.group` and `ungroup`. |
| `chrome.webNavigation` | The events of every load. Failed loads via `failingHosts`. |
| `chrome.webRequest` | The events of a page load: redirects, errors, and `onAuthRequired` on `authHosts`. |
| `chrome.declarativeNetRequest` | Dynamic, session and static rules, `testMatchOutcome`, matched rules. |
| `chrome.scripting` | executeScript, CSS, registered content scripts. |
| `chrome.userScripts` | register, update, execute, and world configuration. |
| `chrome.i18n`, `chrome.contextMenus`, `chrome.commands`, `chrome.sidePanel`, `chrome.offscreen` | Covered. |
| `chrome.alarms`, `chrome.notifications`, `chrome.action`, `chrome.permissions`, `chrome.idle` | Covered, including what the user does: clicks, permission prompts, going idle (`replica.user`, `replica.permissions`). |
| `chrome.bookmarks` | The tree, search, and every change with its event. |
| `chrome.cookies` | get, getAll, set, remove, `onChanged`, cookie stores and partition keys. |
| `chrome.history` | search, getVisits, addUrl, and deleting, with their events. |
| `chrome.sessions` | Recently closed tabs and windows, and restoring them. |
| `chrome.identity` | Auth tokens, accounts, `launchWebAuthFlow`, `getRedirectURL`. |
| `chrome.management` | getSelf, other installed extensions (`ReplicaOptions.extensions`), enabling and disabling them, and the install prompt's permission warnings for any manifest. |
| `chrome.topSites` | Chrome's prepopulated list, or the sites a test seeds. |
| `chrome.downloads` | Every `search` and `erase` filter, checked against Chrome, which ignores some (`error`, `fileSize`) and treats others unlike its docs. URLs can answer with a body, redirect, stall, fail or be dangerous (`ReplicaOptions.downloads`). |
| `chrome.browsingData` | Removing cookies, history and downloads, with their events. |
| `chrome.omnibox` | A keyword input session from typing in the address bar (`replica.user.omnibox`). |
| `chrome.readingList`, `chrome.contentSettings`, `chrome.privacy` | Reading list entries, per-site rules and their precedence, and every privacy setting with `onChange`. |

Everything else Chrome exposes exists too, under the same permission rules as Chrome, so
feature detection works: every other namespace (`tts`, `proxy`, …). Calling any of it throws
`UnsupportedError` pointing at SPEC.md. SPEC.md also records what surprised us. For example,
`storage.session.getBytesInUse({k: 'v'})` is `0`.

To list every API your extension calls and its status:

```bash
npx webext-replica report src
```

```
webext-replica report — verified against Chrome 159.0.8154.107

  ✓ chrome.action.onClicked      verified (Chrome 159.0.8154.107) src/background.ts
  ✓ chrome.action.setBadgeText   verified (Chrome 159.0.8154.107) src/background.ts
  ✓ chrome.storage.local.get     verified (Chrome 159.0.8154.107) src/background.ts
  ✓ chrome.storage.local.set     verified (Chrome 159.0.8154.107) src/background.ts

  4 verified · 0 unverified (fail unless allowUnverified) · 0 unsupported or unknown
```

What changed in each release is in [CHANGELOG.md](https://github.com/genged/webext-replica/blob/main/CHANGELOG.md).

## Unverified behavior fails loudly

Every behavior in [SPEC.md](SPEC.md) is **verified** (backed by a recording from a named
Chrome version), **unverified** (implemented, not yet verified), or **unsupported**. A test that
touches anything but verified behavior fails with a pointer to its SPEC.md entry:

```
UnsupportedError: chrome.tts.speak is not supported by webext-replica
  Status: unsupported — see SPEC.md#tts.speak
```

Unverified behavior fails the same way with `UnverifiedError`, unless you opt in.
`allowUnverified` takes names (`'tabs.query'`), namespaces (`'tabs'`) or `'*'`. It can't make
an unsupported function work.

Today no function or event is unverified: every behavior desktop Chrome lets the recorder
produce is recorded, including what only a person does. Real key presses and clicks go through
the X server (XTEST): shortcuts, the toolbar button, context menus, notification popups. The
recorder also acts in Chrome's own pages (site access and pinning on chrome://extensions, the
bookmark manager, policies), clicks extension pages for user gestures, messages from another
extension, and runs a page's own script. The gate stays for whatever a new Chrome version adds.

Options are checked too. A verified function can have options no recording uses yet: they're
listed in [`untested-options.json`](https://github.com/genged/webext-replica/blob/main/untested-options.json).
A call that uses one fails before it changes anything:

```
✗ chrome.windows.create is verified in webext-replica (Chrome 159.0.8154.107), but not with this option: state=maximized
  No recording shows what Chrome does with it, so the replica's answer may be wrong. See https://github.com/genged/webext-replica/blob/main/untested-options.json
  Allow with: replica({ allowUnverified: ['windows.create:state=maximized'] })
```

An option's name allows what is inside it (`'windows.create:state'` allows every state), and a
function's name allows all its options. Allowing one doesn't make the answer right: if your test
depends on it, check it in Chrome. What counts as using an option, and what isn't checked
(combinations, numbers, URLs, `addListener` filters), is in
[SPEC.md](SPEC.md#verified-functions-untested-options).

`declarativeNetRequest` regexes need opting in as well. Chrome refuses a regex that is over 2KB
once compiled, and the replica can't tell which ones are. Check yours in Chrome, then use
`allowUnverified: ['declarativeNetRequest.regexFilter']`.

A blocked call fails the test even when your code catches the error. A test that expects one
takes it with `replica.takeBlocked()`.

## Manifest V3 only

An MV2 manifest, or an MV2 API, fails the test with what to use instead:

```
ManifestV2Error: chrome.tabs.executeScript is a Manifest V2 API. Chrome removed it in Manifest V3, and webext-replica supports MV3 only.
  Use chrome.scripting.executeScript instead.
```

## What still needs a real browser

The replica answers what an extension can observe through `chrome.*`. It has no renderer, no
page and no network, so keep a few browser tests (Playwright, Puppeteer) for:

- **Pixels.** `tabs.captureVisibleTab` returns a one-pixel image in the right format.
- **The DOM and CSS.** `scripting.insertCSS` succeeds or fails as in Chrome, but there is no
  page to restyle. Content scripts run as modules in Node, with Chrome's messaging.
- **Page scripts.** The replica runs none. A test says what the page did with
  `replica.inPage(tabId)`.
- **The network.** Page loads, `webRequest` events and downloads follow recorded sequences
  and fixtures. Nothing is fetched.

[ARCHITECTURE.md](https://github.com/genged/webext-replica/blob/main/ARCHITECTURE.md) explains where the line is and why.

## FAQ

### How do I mock `chrome.storage`, `chrome.tabs` or `chrome.runtime.sendMessage` in Vitest or Jest?

You don't write mocks. Add the plugin ([Quick start](#quick-start)) and `chrome` is a working
in-memory browser: `chrome.storage.local.set` stores, `get` reads it back, `onChanged` fires,
and quotas apply. Set up state with `replica.seed`, and assert through `chrome`.

### Can it replace jest-chrome or sinon-chrome?

Yes, for Manifest V3 extensions. It gives you the same thing, a `chrome` global in Node, with
behavior behind it. The stubbed return values in your tests go away, because calls return
what Chrome would.

### Does it replace Playwright or Puppeteer end-to-end tests?

Not all of them. Logic that goes through `chrome.*` is faster and steadier to test here. Keep
browser tests for [what needs a real browser](#what-still-needs-a-real-browser).

### How do I test an MV3 service worker going idle?

`await replica.worker.idle()` stops it, and the next event wakes it with fresh memory, as in
Chrome. See [Test the MV3 service worker lifecycle](#test-the-mv3-service-worker-lifecycle).

### Do I need Chrome installed?

No. Tests run in Node. Chrome is only needed to record new behavior when contributing.

### Which Chrome version does it match?

Each release is recorded from one Chrome for Testing version: this one from
Chrome 159.0.8154.107. A daily job re-records when Chrome stable changes. A major version
number in the `chrome` option fails the run if the installed release was recorded with another.

### Does it support Firefox, `browser.*` or Manifest V2?

No. It replicates Chrome's Manifest V3 APIs and installs `globalThis.chrome` only.
`globalThis.browser` is left alone, and MV2 APIs throw `ManifestV2Error` naming their
replacement.

### What happens when my extension uses an API the replica doesn't cover?

The test fails with `UnverifiedError` or `UnsupportedError`, and the message names the
behavior and what to do. Run `npx webext-replica report src` to see every API your extension
uses before you start.

### Can I use fake timers?

Yes, for your own code. `vi.useFakeTimers()` doesn't affect the replica, and alarms and other
browser time follow `replica.clock`: `await replica.clock.tick('5m')`.

## For AI coding agents

If you are writing tests for an extension with webext-replica:

- **Don't mock `chrome`.** No `vi.mock`, no `jest.fn()` stubs, no hand-written `chrome`
  object. The plugin installs a working one before each test. Import the controls:
  `import { replica } from 'webext-replica'`.
- **Seed, act, assert.** Seed with `replica.seed.*` (no events fire), act through the
  extension's code or `replica.user.*`, assert through `chrome.*` or `replica.events()`.
- **A fresh browser has no windows.** Seed one with `replica.seed.window([...])` before
  anything that needs a tab, such as `replica.user.clickAction()`.
- **Every test starts clean.** A new browser, and a fresh instance of the background script.
  State that must survive a worker restart belongs in `chrome.storage`.
- **Expect what Chrome reports.** URLs are canonical (`https://a.com/`), and a tab has no
  `url` or `title` unless the manifest has the `tabs` permission or a matching host permission.
- **Use `replica.clock` for time**: `await replica.clock.tick('5m')`, and `replica.clock.now()`
  for timestamps you pass to `chrome`.
- **Wait with `await replica.settle()`**, not with sleeps, when a `chrome` call sets off
  listeners. `replica.user.*` already waits.
- **Don't catch `UnverifiedError` or `UnsupportedError`.** The test fails anyway. Read the
  message: it names the behavior and the exact `allowUnverified` entry. Add that entry only
  when the user accepts an answer Chrome hasn't confirmed, and say so. `'*'` hides every gap.
- **Look things up locally.** The package ships this file, `dist` and `SPEC.md`
  (`node_modules/webext-replica/SPEC.md`: every behavior, its status, and what Chrome was
  measured to do). The controls' types are in
  `node_modules/webext-replica/dist/control/index.d.ts`.
  `npx webext-replica report src` lists the APIs the extension uses.

If you are changing webext-replica itself, read [AGENTS.md](https://github.com/genged/webext-replica/blob/main/AGENTS.md) first. The short
version: never edit `recordings/`, and measure Chrome before you implement.

## How it's verified

```
cases/        one script per behavior, runs in both worlds
recorder/      real Chrome: MV3 extensions driven by Playwright
recordings/      normalized traces + chrome-version.json (Chrome version + hash)
src/fake/     the replica
tools/gates/  match · recordings · coverage · types (no browser)
```

1. A **case** calls the API through a recording proxy and listens to events.
2. The **recorder** runs every case 3× in Chrome for Testing (headed under Xvfb). A recording
   is written only if all runs agree after normalization: IDs become `$tab1`, timestamps
   and display geometry are dropped.
3. **Match** runs every case against the replica and requires the same bytes.
4. A fast-check **generator** adds random tab-strip call sequences. Its first run found
   a dozen behaviors no hand-written case covered, such as Chromium's `FixOpeners` and
   `ForgetAllOpeners`, the index-based selection model, and how `tabs.move` places
   several tabs.

Four gates run on every push, without a browser:

| Gate | Blocks |
| --- | --- |
| Match | Any behavior drift in the replica |
| Recordings | Editing expected results to make tests pass |
| Coverage | Silent gaps between Chromium's API schema, SPEC.md and the evidence, including each function's options |
| Types | Drift between the replica's surface and `@types/chrome` |

A daily workflow (`chrome-update.yml`) re-records every case when Chrome stable changes, and opens a pull request
such as "Chrome 154 changed 3 behaviors", with the trace diffs. A maintainer hands that PR
to an agent: `@codex` on the PR, or `codex` locally. The agent follows
[AGENTS.md](https://github.com/genged/webext-replica/blob/main/AGENTS.md), and the gates stop it from editing expected results.

## Contributing

```bash
npm test               # unit tests + the fake checked against every recording
npm run check          # the four CI gates
npm run record        # re-record recordings in real Chrome (needs xvfb on Linux)
npm run record -- tabs/move   # one prefix
JOBS=1 npm run record  # in one Chrome, not one per CPU core (at most 4; about 500 MB each)
npm run show -- tabs/move      # compact view of a recording
npm run options        # which options of verified functions no recording tests
npm run bench          # time the example's tests against Playwright in real Chrome
npm run gen            # regenerate cases/index.ts, schemas, SPEC.md table, status
```

To add a behavior: write a case in `cases/`, run the recorder, make the match gate pass, then run
`npm run gen`. The SPEC.md row promotes itself to verified.

The rules are in [AGENTS.md](https://github.com/genged/webext-replica/blob/main/AGENTS.md), for people as much as for agents. What belongs in the
replica, and what belongs in a browser test, is in [ARCHITECTURE.md](https://github.com/genged/webext-replica/blob/main/ARCHITECTURE.md).

## License

[MIT](LICENSE)
