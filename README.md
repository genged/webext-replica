# webext-replica

**Unit-test Chrome extensions without a browser.** webext-replica is an in-memory replica of
the Chrome extension APIs (`chrome.tabs`, `chrome.storage`, `chrome.runtime` and more than 30
other namespaces) for Vitest and Jest. It is built for Manifest V3. Every behavior it supports is
verified against real Chrome, and tests run in milliseconds.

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

[Why](#why-webext-replica) · [Quick start](#quick-start) · [Jest](#use-it-with-jest) ·
[Writing tests](#writing-tests-chrome-and-replica) ·
[Service worker lifecycle](#test-the-mv3-service-worker-lifecycle) ·
[Content scripts](#test-content-scripts-offscreen-documents-and-i18n) · [Options](#options) ·
[Supported APIs](#supported-chrome-apis) · [Unverified behavior](#unverified-behavior-fails-loudly) ·
[What needs a real browser](#what-still-needs-a-real-browser) · [FAQ](#faq) ·
[For AI agents](#for-ai-coding-agents) · [How it's verified](#how-its-verified)

## Why webext-replica

Extension code calls a global `chrome` that only exists inside a browser. Stub libraries
(jest-chrome, sinon-chrome) copy the API's shape but have no behavior. Real-browser tests
(Playwright, Puppeteer) are faithful, but slow. Bugs around tab indexes, event order and the
MV3 service worker lifecycle slip through both.

| | Stub libraries | Real-browser tests | webext-replica |
| --- | --- | --- | --- |
| Speed | Milliseconds | Seconds, and can be flaky | Milliseconds |
| What `chrome.tabs.query()` returns | What the test stubbed | What Chrome returns | What Chrome returns |
| Events, tab indexes, quotas, permissions | Hand-written in each test | Real | Modeled, and recorded from Chrome |
| Service worker stopping and waking | Not modeled | Real, but stopping it takes CDP | `replica.worker.idle()` and `wake()` |
| Evidence | None | It is Chrome | Recordings of Chrome, matched byte for byte |

## Quick start

You need Node 18 or later and a Manifest V3 extension.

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
```

**4. Run it.**

```bash
npx vitest run
```

If TypeScript doesn't know `chrome`, add `"types": ["chrome"]` to `compilerOptions` in
`tsconfig.json`.

[examples/tab-tidy](examples/tab-tidy) is a complete demo extension with its tests.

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

`replica(options, config)` returns your Jest config with the setup file added. It does the
same as the Vitest plugin and takes the same [options](#options). Each test gets a fresh
instance of your background script (`jest.isolateModules`). CommonJS transforms (ts-jest,
babel-jest) and Jest's native ESM mode (`jest.config.mjs`, `--experimental-vm-modules`) both
work. [examples/tab-tidy-jest](examples/tab-tidy-jest) runs the demo extension's tests this way.

## Other test runners

The package works without a plugin. Before each test call `resetReplica(options)` and
`installChrome()`. After it, `await replica.settle()` and check that `replica.listenerErrors()`
and `replica.takeBlocked()` are empty, as the plugins do. `resetReplica` takes loaders, not
paths: `background: () => import(…)` must return a fresh module instance on each call.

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
| `replica.user` | `openTab`, `closeTab`, `closeWindow`, `activateTab`, `dragTab`, `navigate`, `reload`, `focusWindow`, `clickAction`, `clickNotification`, `closeNotification`, `blockNotifications`, `clickMenuItem`, `pressCommand`, `pressKeys`, `gesture`, `setIdleState`, `grantSite`, `pinAction`, `sortBookmarks`, `disableExtension`, `enableExtension`, `omnibox.type`, `omnibox.key`, `omnibox.focus` |
| `replica.user.gesture(fn)` | Run code as if the user just clicked (`permissions.request` needs it). |
| `replica.inPage(tabId)` | `pushState`, `replaceState`, `setHash`, `open`: what the page's own script does (webNavigation events). |
| `replica.external` | `sendMessage`, `connect`: another extension messaging yours. |
| `replica.page(name)` | Run code as an extension page (`popup`, `options`). |
| `replica.content.contexts(tabId)` | The content scripts running in a tab, to run code in. |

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

Release 0.2 is verified against **Chrome for Testing 159.0.8154.107**: more than 480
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

What changed in each release is in [CHANGELOG.md](CHANGELOG.md).

## Unverified behavior fails loudly

Every behavior in [SPEC.md](SPEC.md) is **verified** (backed by a recording from a named
Chrome version), **unverified** (implemented, not yet verified), or **unsupported**. A test that
touches anything but verified behavior fails with a pointer to its SPEC.md entry, unless
you opt in:

```
✗ chrome.action.onClicked is not verified in webext-replica (Chrome 159.0.8154.107)
  Status: unverified — see SPEC.md#action.onClicked
  Allow with: replica({ allowUnverified: ['action.onClicked'] })
```

`allowUnverified` takes names (`'action.onClicked'`), namespaces (`'action'`) or
`'*'`. Today nothing is unverified. The gate stays for whatever a new Chrome version adds.

Options are checked too. A verified function can have options no recording uses yet: they're
listed in [`untested-options.json`](https://github.com/genged/webext-replica/blob/main/untested-options.json).
A call that uses one fails before it changes anything:

```
✗ chrome.windows.create is verified in webext-replica (Chrome 159.0.8154.107), but not with this option: state=maximized
  No recording shows what Chrome does with it, so the replica's answer may be wrong. See https://github.com/genged/webext-replica/blob/main/untested-options.json
  Allow with: replica({ allowUnverified: ['windows.create:state=maximized'] })
```

An option's name allows what is inside it (`'windows.create:state'` allows every state).
Allowing one doesn't make the answer right: if your test depends on it, check it in Chrome.
[SPEC.md](SPEC.md#verified-functions-untested-options) says what counts as using an option.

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

[ARCHITECTURE.md](ARCHITECTURE.md) explains where the line is and why.

## FAQ

### How do I mock `chrome.storage`, `chrome.tabs` or `chrome.runtime.sendMessage` in Vitest or Jest?

You don't write mocks. Add the plugin ([Quick start](#quick-start)) and `chrome` is a working
in-memory browser: `chrome.storage.local.set` stores, `get` reads it back, `onChanged` fires,
and quotas apply. Set up state with `replica.seed`, and assert through `chrome`.

### Can it replace jest-chrome or sinon-chrome?

Yes, for Manifest V3 extensions. It gives you the same thing, a `chrome` global in Node, with
behavior behind it. The stubbed return values in your tests go away, because calls return
what Chrome would.

### Which Chrome version does it match, and do I need Chrome installed?

You don't need Chrome: tests run in Node. Each release is recorded from one Chrome for
Testing version, this one from Chrome 159.0.8154.107, and a daily job re-records when Chrome
stable changes.

### Does it support Firefox, `browser.*` or Manifest V2?

No. It replicates Chrome's Manifest V3 APIs and installs `globalThis.chrome` only.
`globalThis.browser` is left alone, and MV2 APIs throw `ManifestV2Error` naming their
replacement.

### Can I use fake timers?

Yes, for your own code. `vi.useFakeTimers()` doesn't affect the replica, and alarms and other
browser time follow `replica.clock`: `await replica.clock.tick('5m')`.

## For AI coding agents

If you are writing tests for an extension with webext-replica:

- **Don't mock `chrome`.** No `vi.mock`, no `jest.fn()` stubs, no hand-written `chrome`
  object. The plugin installs a working one. Import the controls:
  `import { replica } from 'webext-replica'`.
- **Seed, act, assert.** Seed with `replica.seed.*`, act through the extension's code or
  `replica.user.*`, assert through `chrome.*` or `replica.events()`.
- **Every test starts clean**: a new browser with no windows, and a fresh background script.
  Seed a window before anything that needs a tab, such as `replica.user.clickAction()`.
- **Expect what Chrome reports.** URLs are canonical (`https://a.com/`), and a tab has no
  `url` or `title` unless the manifest has the `tabs` permission or a matching host permission.
- **Time and waiting.** Use `replica.clock.tick('5m')` and `replica.clock.now()` for browser
  time, and `await replica.settle()` instead of sleeps. `replica.user.*` already waits.
- **Don't catch `UnverifiedError` or `UnsupportedError`.** The test fails anyway. The message
  names the exact `allowUnverified` entry. Add it only when the user accepts an answer Chrome
  hasn't confirmed, and say so.
- **Look things up locally.** `node_modules/webext-replica/SPEC.md` has every behavior and
  what Chrome was measured to do. `npx webext-replica report src` lists the APIs the
  extension uses.

If you are changing webext-replica itself, read [AGENTS.md](AGENTS.md) first.

## How it's verified

Real Chrome is the judge. Each behavior has a **case**: a script that calls the API and
listens to events. The recorder runs it three times in Chrome for Testing and keeps the trace
only if all runs agree. The replica must then reproduce that trace byte for byte. Four gates
check this on every push (match, recordings, coverage, types), and a daily job re-records
every case when Chrome stable changes.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has the commands and the verification pipeline in detail.
[AGENTS.md](AGENTS.md) has the rules, and [ARCHITECTURE.md](ARCHITECTURE.md) says what belongs
in the replica and what belongs in a browser test.

## License

[MIT](LICENSE)
