# Replica

**webext-replica** is an in-memory replica of the Chrome extension APIs for unit tests.
Every behavior it supports is verified against real Chrome. Tests run in milliseconds,
with no browser.

```ts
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

## Why

Extension code calls a global `chrome` that only exists inside a browser. Until now there
were two options:

- **Stub libraries** (jest-chrome, sinon-chrome) copy the API's shape but have no
  behavior, so every test hand-writes its own results.
- **Real-browser tests** (Playwright) are faithful, but slow and flaky.

Bugs around tab indexes, event order and the MV3 service worker lifecycle slip through
both. webext-replica combines the speed of a fake with the trust of a real browser. Real
Chrome is the judge: every case runs in Chrome and against the replica, and the two traces
must match byte for byte.

## Install

```bash
npm i -D webext-replica vitest @types/chrome
```

```ts
// vitest.config.ts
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

### With Jest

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
same as the vitest plugin and takes the same options. Each test gets a fresh instance of
your background script (`jest.isolateModules`). CommonJS transforms (ts-jest, babel-jest)
and Jest's native ESM mode (`jest.config.mjs`, `--experimental-vm-modules`) both work.
`examples/tab-tidy-jest` runs the demo extension's tests this way.

## Two objects, never mixed

| Object | What it is | Who uses it |
| --- | --- | --- |
| `chrome` | The extension API exactly as Chrome exposes it | Your extension code and your assertions |
| `replica` | Controls for seeding state and simulating the user and browser | Tests only |

`chrome` has only what Chrome has, so your code can't come to depend on test-only
features.

| Namespace | Does |
| --- | --- |
| `replica.seed` | `window(tabs, opts)`, `tab(windowId, tab)`, `storage({ local, sync, session })`, `topSites(sites)`, `readingList(entries)`. Starting state, no events fired. |
| `replica.user` | `openTab`, `closeTab`, `closeWindow`, `activateTab`, `dragTab`, `navigate`, `reload`, `focusWindow`, `clickAction`, `clickNotification`, `closeNotification`, `clickMenuItem`, `pressCommand`, `gesture`, `setIdleState`, `grantSite`, `pinAction`, `sortBookmarks`, `disableExtension`, `enableExtension`, `omnibox.type`, `omnibox.key` |
| `replica.inPage(tabId)` | `pushState`, `replaceState`, `setHash`, `open`: what the page's own script does (webNavigation events). |
| `replica.external` | `sendMessage`, `connect`: another extension messaging yours. |
| `replica.admin` | `setPolicy(values)`: an enterprise policy (`chrome.storage.managed`), checked against your managed schema. |
| `replica.worker` | `start`, `idle`, `crash`, `wake`, `state`, `run`. Controls the MV3 service worker. |
| `replica.restartBrowser()` | Quit the browser and start it again on the same profile: `runtime.onStartup`, windows and session state gone, local storage and alarms kept. |
| `replica.publishUpdate({ version })` | Publish a new version on the extension's update server. `chrome.runtime.requestUpdateCheck()` finds it (`onUpdateAvailable`), and `chrome.runtime.reload()` or a restart installs it (`onInstalled` with `reason: 'update'`). |
| `replica.clock` | `tick('5m')`, `now`, `set`. Virtual time (from 2026-01-01) for alarms, history, cookies and the like. Times you pass to `chrome` (`browsingData`'s `since`, `history.search`'s `startTime`) are in this clock: use `replica.clock.now()`, not `Date.now()`. |
| `replica.permissions` | `grant`, `revoke`, `answerPrompt`, `requests`, `has` |
| `replica.notifications` | `shown()`, `active()`. What the user would see. |
| `replica.page(name)` | Run code as an extension page (`popup`, `options`). |
| `replica.content.contexts(tabId)` | The content scripts running in a tab, to run code in. |
| `replica.user.gesture(fn)` | Run code as if the user just clicked (`permissions.request` needs it). |
| `replica.settle()` | Wait for page loads, woken workers and listener chains. |
| `replica.events()` | Every event the replica dispatched, in order. |
| `replica.takeBlocked()` | The calls the replica blocked (`UnverifiedError`, `UnsupportedError`), which it then forgets. A test that blocked one fails unless it takes it. |

## The service worker lifecycle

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

## Content scripts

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

## Manifest V3 only

An MV2 manifest, or an MV2 API, fails the test with what to use instead:

```
ManifestV2Error: chrome.tabs.executeScript is a Manifest V2 API. Chrome removed it in Manifest V3, and webext-replica supports MV3 only.
  Use chrome.scripting.executeScript instead.
```

## Unverified behavior fails loudly

```
✗ chrome.action.onClicked is not verified in webext-replica (Chrome 159.0.8154.107)
  Status: unverified — see SPEC.md#action.onClicked
  Allow with: replica({ allowUnverified: ['action.onClicked'] })
```

Every behavior in [SPEC.md](SPEC.md) is **verified** (backed by a recording from a named
Chrome version), **unverified** (implemented, not yet verified), or **unsupported**. A test that
touches anything but verified behavior fails with a pointer to its SPEC.md entry, unless
you opt in. `allowUnverified` takes names (`'action.onClicked'`), namespaces (`'action'`) or
`'*'`. Today nothing is unverified: every behavior desktop Chrome lets the recorder produce is
recorded, including what only a person does. Real key presses and clicks go through the X
server (XTEST): shortcuts, the toolbar button, context menus, notification popups. The recorder
also acts in Chrome's own pages (site access and pinning on chrome://extensions, the bookmark
manager, policies), clicks extension pages for user gestures, messages from another extension,
and runs a page's own script. The gate stays for whatever a new Chrome version adds.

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

To list every API your extension calls and its status:

```bash
npx webext-replica report src
```

```
  ✓ chrome.tabs.query            verified (Chrome 159.0.8154.107)  src/background.ts
  ✓ chrome.storage.local.set     verified (Chrome 159.0.8154.107)  src/background.ts
  ~ chrome.action.onClicked      unverified                       src/background.ts
```

## What's covered

Release 0.1 is verified against **Chrome for Testing 159.0.8154.107**:

- **tabs**: create, get, query, update, move, remove, duplicate, highlight, reload,
  sendMessage, and every tab-strip event. Includes pinned regions, multi-selection,
  openers, permission gating of `url`/`title`, and Chrome's exact argument-validation messages.
- **windows**: create, get, getAll, getCurrent, getLastFocused, update, remove, focus.
- **storage**: local, sync, session and managed: get/set/remove/clear/getKeys/getBytesInUse,
  `onChanged`, value conversion, quotas, and session storage's heap-byte accounting.
- **runtime**: one-time messages and long-lived ports (`runtime.connect`, `tabs.connect`)
  between the worker, pages and content scripts; onInstalled; getURL, getManifest, id,
  lastError.
- **The service worker lifecycle**: what survives a restart, waking on events, and
  promised responses that never arrive.
- **tabs** extras: discard, back/forward history, zoom, captureVisibleTab, detectLanguage.
- **tabGroups** (and `tabs.group`/`ungroup`), **webNavigation** (the events of every load,
  failed loads via `failingHosts`), **scripting** (executeScript, CSS, registered content
  scripts), **i18n**, **contextMenus**, **commands**, **sidePanel**, **offscreen**.
- **alarms**, **notifications**, **action**, **permissions**: everything that doesn't need a
  real user click.
- **management**: getSelf, other installed extensions (`ReplicaOptions.extensions`),
  enabling and disabling them, and the install prompt's permission warnings for any manifest.
- **topSites**: Chrome's prepopulated list, or the sites a test seeds.
- **downloads**: every `search` and `erase` filter, checked against Chrome, which ignores some
  (`error`, `fileSize`) and treats others unlike its docs. URLs can answer with a body, redirect,
  stall, fail or be dangerous (`ReplicaOptions.downloads`).
- **browsingData**: removing cookies, history and downloads, with their events.
- **omnibox**: a keyword input session from typing in the address bar (`replica.user.omnibox`).
- **readingList**, **contentSettings** (per-site rules and their precedence), **privacy** (every
  setting, with `onChange`).

Everything else Chrome exposes exists too, under the same permission rules as Chrome, so
feature detection works: every other namespace (`tts`, `proxy`, …). Calling any of it throws
`UnsupportedError` pointing at SPEC.md. See [SPEC.md](SPEC.md)
for each behavior, the case that measured it, and what surprised us. For example,
`storage.session.getBytesInUse({k: 'v'})` is `0`.

## How it's verified

```
cases/        one script per behavior, runs in both worlds
recorder/      real Chrome: an MV3 extension driven by Playwright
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
[AGENTS.md](AGENTS.md), and the gates stop it from editing expected results.

See [examples/tab-tidy](examples/tab-tidy) for a complete demo extension and its tests.

## Developing

```bash
npm test               # unit tests + the fake checked against every recording
npm run check          # the four CI gates
npm run record        # re-record recordings in real Chrome (needs xvfb on Linux)
npm run record -- tabs/move   # one prefix
JOBS=1 npm run record  # in one Chrome, not one per CPU core (at most 4; about 500 MB each)
npm run show -- tabs/move      # compact view of a recording
npm run options        # which options of verified functions no recording tests
npm run gen            # regenerate cases/index.ts, schemas, SPEC.md table, status
```

To add a behavior: write a case in `cases/`, run the recorder, make the match gate pass, then run
`npm run gen`. The SPEC.md row promotes itself to verified.

To release: set `version` in package.json, merge, then push the tag `v<version>`. The release
workflow runs every gate and, once a reviewer approves the `npm` environment, stages the version
on npm and creates the GitHub release. The version is public only after a maintainer approves the
staged package on npmjs.com with 2FA. There is no npm token: npm trusts the workflow itself
(trusted publishing), and its header comment lists what has to match npm's settings.

## License

MIT
