# SPEC

The source of truth for every behavior webext-replica supports: what it is, the evidence
behind it, and its status. `tools/gen-status.ts` compiles the behavior table below into
the status the fake checks at runtime.

| Status | Meaning | At test time |
| --- | --- | --- |
| **verified** | A recording from real Chrome backs it, and the fake reproduces it byte for byte. | Allowed. |
| **unverified** | Implemented from Chrome's docs or by analogy, but no recording covers it yet. | Throws `UnverifiedError` unless allowed with `allowUnverified`. |
| **unsupported** | Not implemented. The function or event still exists, so feature detection behaves as in Chrome. | Throws `UnsupportedError` unless allowed. Even if allowed, unsupported functions still throw and unsupported events never fire. |

Verified against **Chrome for Testing 153.0.8010.12** (see `recordings/chrome-version.json`).

## How evidence is produced

1. A case (`cases/**/*.case.ts`) is written once. It receives either real `chrome` or
   the fake, calls the API, and listens to events. The harness records every call's
   arguments and result or error, and the events that fire.
2. The recorder (`recorder/run.ts`) loads two extensions into Chrome for Testing
   (headed, under Xvfb on Linux):
   `full` (tabs, storage, alarms) and `minimal` (storage, plus a host permission for
   `http://a.test/*`). It runs each case 3 times. A recording is written only if all runs
   normalize to identical bytes. Otherwise the case is reported as unstable.
3. The match gate runs every case against the fake and requires byte-identical output.

### Normalization

Normalization is shared by both worlds (`harness/normalize.ts`). Each rule claims that
the data it changes is not observable behavior:

- Tab and window IDs become `$tab1`, `$win1`, … in order of first appearance. Negative
  sentinels (`-1`, `-2`) are kept. IDs inside error messages are mapped the same way.
- Extension IDs become `$ext`. Random UUIDs (generated notification IDs) become `$uuid1`, …
- `lastAccessed` is dropped from tabs (a timestamp). An alarm's `scheduledTime` becomes
  `$time`, and so does the `when` passed to `alarms.create`. Cases that care about
  times record them relative to `t.now()`.
- Window `left/top/width/height` and tab `width/height` are dropped. They depend on the
  host display: headless Chrome reports 800×600 for a new window, then resizes it.
- Strings over 200 characters are recorded as length plus FNV-1a hash.
- `tabs.onHighlighted` `tabIds` are sorted. Chrome's order varies between runs
  (`tabs/highlight`).
- **Event grouping:** events attach to the most recently started call. Their order
  relative to each other is a firm guarantee; whether an event arrives just before or
  just after the call's promise resolves is not.
- **Per-tab ordering:** a case may declare `ordering.perTab: ['tabs.onUpdated']`. Those
  events keep their order per tab, but are grouped by tab, because parallel page loads
  finish in a random order (`tabs/create-events`).

## What the recorder measured

Chrome behaviors that are easy to get wrong, each backed by a named case:

**Tabs**
- `tabs.query` returns tabs in window order, then index order. Measured stable
  (`tabs/query-order`), which settles the spec's open question; tests can still sort.
- `tabs.create` resolves before the page commits: `status: 'loading'`, `url: ''`,
  `pendingUrl` set, `title: ''` (`'New Tab'` for the New Tab page). Tabs go at the end
  unless `index` is given, even with `openerTabId` (`tabs/create`, `tabs/create-opener`).
- A page load fires `onUpdated` twice: `{status:'loading', url}` (title already set),
  then `{status:'complete'}`. A page without a `<title>` gets its URL minus the scheme,
  and minus a lone trailing `/`, as its title. A reload fires `{status:'loading'}` without
  `url` (`tabs/on-updated-load`).
- Removing the active tab activates its right neighbor, or its left neighbor if it was
  last (`tabs/remove-active`). Removing the last tab with `tabs.remove` reports
  `isWindowClosing: false`, then fires `windows.onRemoved`
  (`tabs/remove-last-closes-window`). `windows.remove` removes tabs last to first with
  `isWindowClosing: true` (`windows/create-remove`).
- `tabs.remove([...])` removes in order and stops at the first missing ID. The tabs
  before it stay removed (`tabs/remove-multiple`).
- Pinning moves the tab to the end of the pinned region. `onUpdated {pinned}` reports the
  new index, then `onMoved` fires. Unpinning moves it to the start of the unpinned region.
  `tabs.move` and `tabs.create` clamp indexes into the tab's region (`tabs/pin-events`,
  `tabs/update-pinned`).
- Moving a tab to another window fires `onDetached` and `onAttached`, not `onMoved`. The
  moved tab is not activated (`tabs/move-to-window`).
- `tabs.update({active:true})` resets the multi-selection. `tabs.update({highlighted:true})`
  adds to it and activates the tab. `tabs.highlight` activates the first listed index
  (`tabs/highlight`, `tabs/highlight-update`).
- `tabs.duplicate` inserts after the source, active, with the window's previously active
  tab as `openerTabId` (`tabs/duplicate`).
- `windows.create` with several URLs creates each tab active, so `onActivated` fires for
  each, then the first tab is activated again. Each tab's opener is the previous tab, and
  inserting a tab clears the previous tab's own opener. `windows.onCreated` reports
  `focused: false` although the result says `true` (`tabs/create-events`).
- Without the `tabs` permission, `url`, `title` and `favIconUrl` follow host access to the
  committed URL, and `pendingUrl` follows access to the pending URL. `onUpdated` omits
  `url` from `changeInfo` when the new URL isn't accessible. `url` and `title` query
  filters match only accessible tabs. Namespaces such as `chrome.alarms` are `undefined`
  without their permission (`tabs/no-tabs-permission`).
- The deprecated `selected` field mirrors `active`, not `highlighted` (`tabs/highlight`).

**Storage**
- `onChanged` doesn't fire when a value is set to a deep-equal value, or for removing a
  missing key, or for clearing an empty area. `storage.<area>.onChanged` fires before
  `storage.onChanged` (`storage/on-changed`).
- Values are converted like V8ValueConverter. `undefined`, functions, symbols, `NaN` and
  `±Infinity` are dropped from objects and become `null` in arrays. Dates, RegExps, Maps
  and Sets become `{}`. Class instances keep their own properties. Typed arrays and
  ArrayBuffers reject with `Cannot serialize value to JSON` (`storage/serialization`,
  `storage/edge-values`).
- `getBytesInUse` is the UTF-8 length of key plus JSON value for `local` and `sync`
  (`storage/bytes-in-use`). `storage.session` counts heap bytes instead: scalars and
  strings up to 22 bytes cost 0, longer strings `ceil((n+1)/16)*16`, each list element 32,
  each dict entry 64, plus nested allocations. So `{k: 'v'}` uses 0 bytes
  (`storage/session-bytes`).
- `storage.sync` rejects an item over 8192 bytes with `Resource::kQuotaBytesPerItem quota
  exceeded`. `storage.session` rejects over 10 MB with `Session storage quota bytes
  exceeded. Values were not stored.` (`storage/quota`). Sync's write-rate quota
  (`MAX_WRITE_OPERATIONS_PER_MINUTE`) is real: the recorder itself hit it.

**Runtime**
- A context never receives its own message. With no other receiver, `sendMessage` rejects
  with `Could not establish connection. Receiving end does not exist.`
  (`runtime/send-message-no-receiver`).
- A listener that throws, or returns a rejected promise, rejects the sender with
  `Uncaught Error: …`. Returning `true` keeps the channel open, and promise returns
  work. With no response, `sendMessage` resolves `undefined`. A message from a service
  worker has a sender with no `origin` (`runtime/messaging`).

**Argument validation** uses Chromium's own schemas (vendored in `schemas/`, compiled into
`src/generated/schemas.ts`). Messages match Chrome's bindings, including enum lists sorted
alphabetically and `null` treated as absent for optional properties (`tabs/validation`).

## Known limits of the evidence

- **Window focus needs a display.** In headless Chrome, focus flips to `WINDOW_ID_NONE`
  and `windows.getCurrent()` can return a window the extension never touched. So the
  recorder runs Chrome headed, under Xvfb on Linux (`npm run record`). Every other recording
  is byte-identical headed vs headless. Basic focus is verified (`windows/focus`): the
  created or updated window takes focus and fires `onFocusChanged`, `focused: false`
  doesn't take it, and `currentWindow` and `lastFocusedWindow` follow it. Anything that
  needs a window manager is not verified: which window gets focus after the focused one
  closes, and minimize or maximize (Xvfb has no window manager, so `state` changes are
  ignored).
- **The service worker lifecycle** (`replica.worker`) is modeled, not verified. The recorder extension
  runs cases inside its own worker, so it can't stop itself. A recorder driver that stops the
  worker over CDP is on the roadmap.
- **IDL-defined APIs** (`alarms`, `notifications`, `action`, `permissions`) have no
  vendored schema, so their arguments aren't validated, and every behavior is unverified.

## Behaviors

<!-- BEGIN BEHAVIORS (tools/spec-sync.ts) -->

### action

14 verified · 1 unverified · 3 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `action.disable` | verified | action/badge-title-popup |  |
| `action.enable` | verified | action/badge-title-popup |  |
| `action.getBadgeBackgroundColor` | verified | action/badge-title-popup |  |
| `action.getBadgeText` | verified | action/badge-title-popup |  |
| `action.getBadgeTextColor` | verified | action/badge-title-popup |  |
| `action.getPopup` | verified | action/badge-title-popup |  |
| `action.getTitle` | verified | action/badge-title-popup |  |
| `action.getUserSettings` | verified | action/badge-title-popup |  |
| `action.isEnabled` | verified | action/badge-title-popup |  |
| `action.onClicked` | unverified | — |  |
| `action.onUserSettingsChanged` | unsupported | — |  |
| `action.openPopup` | unsupported | — |  |
| `action.setBadgeBackgroundColor` | verified | action/badge-title-popup |  |
| `action.setBadgeText` | verified | action/badge-title-popup |  |
| `action.setBadgeTextColor` | verified | action/badge-title-popup |  |
| `action.setIcon` | unsupported | — |  |
| `action.setPopup` | verified | action/badge-title-popup |  |
| `action.setTitle` | verified | action/badge-title-popup |  |

### alarms

6 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `alarms.clear` | verified | alarms/create-get-clear, alarms/fire, alarms/validation |  |
| `alarms.clearAll` | verified | alarms/create-get-clear, alarms/validation |  |
| `alarms.create` | verified | alarms/create-get-clear, alarms/fire, alarms/validation |  |
| `alarms.get` | verified | alarms/create-get-clear, alarms/fire, alarms/validation |  |
| `alarms.getAll` | verified | alarms/create-get-clear, alarms/fire |  |
| `alarms.onAlarm` | verified | alarms/fire |  |

### notifications

6 verified · 2 unverified · 2 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `notifications.clear` | verified | notifications/lifecycle |  |
| `notifications.create` | verified | notifications/lifecycle |  |
| `notifications.getAll` | verified | notifications/lifecycle |  |
| `notifications.getPermissionLevel` | verified | notifications/lifecycle |  |
| `notifications.onButtonClicked` | unverified | — |  |
| `notifications.onClicked` | unverified | — |  |
| `notifications.onClosed` | verified | notifications/lifecycle |  |
| `notifications.onPermissionLevelChanged` | unsupported | — |  |
| `notifications.onShowSettings` | unsupported | — |  |
| `notifications.update` | verified | notifications/lifecycle |  |

### permissions

4 verified · 2 unverified · 2 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `permissions.addHostAccessRequest` | unsupported | — |  |
| `permissions.contains` | verified | permissions/basics |  |
| `permissions.getAll` | verified | permissions/basics |  |
| `permissions.onAdded` | unverified | — |  |
| `permissions.onRemoved` | unverified | — |  |
| `permissions.remove` | verified | permissions/basics |  |
| `permissions.removeHostAccessRequest` | unsupported | — |  |
| `permissions.request` | verified | permissions/basics |  |

### runtime

6 verified · 1 unverified · 24 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `runtime.connect` | unsupported | — |  |
| `runtime.connectNative` | unsupported | — |  |
| `runtime.getBackgroundPage` | unsupported | — |  |
| `runtime.getContexts` | unsupported | — |  |
| `runtime.getManifest` | verified | runtime/manifest |  |
| `runtime.getPackageDirectoryEntry` | unsupported | — |  |
| `runtime.getPlatformInfo` | verified | runtime/manifest |  |
| `runtime.getURL` | verified | runtime/manifest, tabs/validation |  |
| `runtime.getVersion` | unsupported | — |  |
| `runtime.onBrowserUpdateAvailable` | unsupported | — |  |
| `runtime.onConnect` | unsupported | — |  |
| `runtime.onConnectExternal` | unsupported | — |  |
| `runtime.onConnectNative` | unsupported | — |  |
| `runtime.onInstalled` | verified | runtime/on-installed |  |
| `runtime.onMessage` | verified | runtime/messaging |  |
| `runtime.onMessageExternal` | unverified | — |  |
| `runtime.onRestartRequired` | unsupported | — |  |
| `runtime.onStartup` | unsupported | — |  |
| `runtime.onSuspend` | unsupported | — |  |
| `runtime.onSuspendCanceled` | unsupported | — |  |
| `runtime.onUpdateAvailable` | unsupported | — |  |
| `runtime.onUserScriptConnect` | unsupported | — |  |
| `runtime.onUserScriptMessage` | unsupported | — |  |
| `runtime.openOptionsPage` | unsupported | — |  |
| `runtime.reload` | unsupported | — |  |
| `runtime.requestUpdateCheck` | unsupported | — |  |
| `runtime.restart` | unsupported | — |  |
| `runtime.restartAfterDelay` | unsupported | — |  |
| `runtime.sendMessage` | verified | runtime/messaging, runtime/send-message-no-receiver |  |
| `runtime.sendNativeMessage` | unsupported | — |  |
| `runtime.setUninstallURL` | unsupported | — |  |

### storage

32 verified · 1 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `storage.local.clear` | verified | storage/areas, storage/on-changed, storage/remove-clear |  |
| `storage.local.get` | verified | storage/areas, storage/edge-values, storage/get-keys, storage/remove-clear, storage/serialization, storage/set-get, tabs/validation |  |
| `storage.local.getBytesInUse` | verified | storage/areas, storage/bytes-in-use, storage/edge-values |  |
| `storage.local.getKeys` | verified | storage/areas, storage/get-keys |  |
| `storage.local.onChanged` | verified | storage/areas, storage/edge-values, storage/on-changed |  |
| `storage.local.remove` | verified | storage/areas, storage/on-changed, storage/remove-clear, tabs/validation |  |
| `storage.local.set` | verified | storage/areas, storage/bytes-in-use, storage/edge-values, storage/get-keys, storage/on-changed, storage/remove-clear, storage/serialization, storage/set-get, tabs/validation |  |
| `storage.local.setAccessLevel` | verified | storage/areas, storage/edge-values |  |
| `storage.managed.clear` | verified | storage/areas |  |
| `storage.managed.get` | verified | storage/areas, storage/edge-values |  |
| `storage.managed.getBytesInUse` | verified | storage/areas |  |
| `storage.managed.getKeys` | verified | storage/areas |  |
| `storage.managed.onChanged` | unverified | — |  |
| `storage.managed.remove` | verified | storage/areas |  |
| `storage.managed.set` | verified | storage/edge-values |  |
| `storage.managed.setAccessLevel` | verified | storage/areas |  |
| `storage.onChanged` | verified | storage/on-changed |  |
| `storage.session.clear` | verified | storage/areas |  |
| `storage.session.get` | verified | storage/areas |  |
| `storage.session.getBytesInUse` | verified | storage/areas, storage/bytes-in-use, storage/session-bytes |  |
| `storage.session.getKeys` | verified | storage/areas, storage/edge-values |  |
| `storage.session.onChanged` | verified | storage/areas, storage/on-changed |  |
| `storage.session.remove` | verified | storage/areas |  |
| `storage.session.set` | verified | storage/areas, storage/bytes-in-use, storage/edge-values, storage/on-changed, storage/quota |  |
| `storage.session.setAccessLevel` | verified | storage/areas, storage/edge-values |  |
| `storage.sync.clear` | verified | storage/areas |  |
| `storage.sync.get` | verified | storage/areas |  |
| `storage.sync.getBytesInUse` | verified | storage/areas, storage/bytes-in-use, storage/quota |  |
| `storage.sync.getKeys` | verified | storage/areas |  |
| `storage.sync.onChanged` | verified | storage/areas |  |
| `storage.sync.remove` | verified | storage/areas |  |
| `storage.sync.set` | verified | storage/areas, storage/bytes-in-use, storage/quota |  |
| `storage.sync.setAccessLevel` | verified | storage/areas |  |

### tabs

18 verified · 0 unverified · 24 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `tabs.captureVisibleTab` | unsupported | — |  |
| `tabs.connect` | unsupported | — |  |
| `tabs.create` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/create, tabs/create-events, tabs/create-opener, tabs/default-urls, tabs/on-updated-load, tabs/pin-events, tabs/validation |  |
| `tabs.detectLanguage` | unsupported | — |  |
| `tabs.discard` | unsupported | — |  |
| `tabs.duplicate` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/duplicate |  |
| `tabs.executeScript` | unsupported | — |  |
| `tabs.get` | verified | tabs/default-urls, tabs/get-errors, tabs/no-tabs-permission, tabs/on-updated-load, tabs/update-url, tabs/validation |  |
| `tabs.getAllInWindow` | unsupported | — |  |
| `tabs.getCurrent` | verified | runtime/manifest |  |
| `tabs.getSelected` | unsupported | — |  |
| `tabs.getZoom` | unsupported | — |  |
| `tabs.getZoomSettings` | unsupported | — |  |
| `tabs.goBack` | unsupported | — |  |
| `tabs.goForward` | unsupported | — |  |
| `tabs.group` | unsupported | — |  |
| `tabs.highlight` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-6, tabs/highlight, tabs/highlight-update, tabs/validation |  |
| `tabs.insertCSS` | unsupported | — |  |
| `tabs.move` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/move-errors, tabs/move-multiple, tabs/move-reindexes, tabs/move-to-window, tabs/pin-events, tabs/update-pinned, tabs/validation |  |
| `tabs.onActivated` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/create, tabs/create-events, tabs/duplicate, tabs/highlight, tabs/highlight-update, tabs/remove-active, tabs/remove-multiple, tabs/update-active |  |
| `tabs.onActiveChanged` | unsupported | — |  |
| `tabs.onAttached` | verified | generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/move-to-window |  |
| `tabs.onCreated` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/create, tabs/create-events, tabs/duplicate |  |
| `tabs.onDetached` | verified | generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/move-to-window |  |
| `tabs.onHighlightChanged` | unsupported | — |  |
| `tabs.onHighlighted` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/create, tabs/create-events, tabs/highlight, tabs/highlight-update, tabs/remove-active, tabs/update-active |  |
| `tabs.onMoved` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/move-multiple, tabs/move-reindexes, tabs/pin-events, tabs/update-pinned |  |
| `tabs.onRemoved` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/remove-active, tabs/remove-last-closes-window, tabs/remove-multiple, tabs/remove-reindexes, windows/create-remove |  |
| `tabs.onReplaced` | unsupported | — |  |
| `tabs.onSelectionChanged` | unsupported | — |  |
| `tabs.onUpdated` | verified | tabs/create-events, tabs/no-tabs-permission, tabs/on-updated-load, tabs/pin-events |  |
| `tabs.onZoomChange` | unsupported | — |  |
| `tabs.query` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/create, tabs/create-opener, tabs/duplicate, tabs/highlight, tabs/highlight-update, tabs/move-multiple, tabs/move-reindexes, tabs/move-to-window, tabs/no-tabs-permission, tabs/pin-events, tabs/query-filters, tabs/remove-active, tabs/remove-multiple, tabs/remove-reindexes, tabs/update-active, tabs/update-pinned, tabs/validation, windows/focus |  |
| `tabs.reload` | verified | tabs/on-updated-load |  |
| `tabs.remove` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/get-errors, tabs/remove-active, tabs/remove-last-closes-window, tabs/remove-multiple, tabs/remove-reindexes, tabs/validation |  |
| `tabs.removeCSS` | unsupported | — |  |
| `tabs.sendMessage` | unsupported | — |  |
| `tabs.sendRequest` | unsupported | — |  |
| `tabs.setZoom` | unsupported | — |  |
| `tabs.setZoomSettings` | unsupported | — |  |
| `tabs.ungroup` | unsupported | — |  |
| `tabs.update` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/get-errors, tabs/highlight-update, tabs/no-tabs-permission, tabs/on-updated-load, tabs/pin-events, tabs/remove-active, tabs/update-active, tabs/update-pinned, tabs/update-url, tabs/validation |  |

### windows

10 verified · 0 unverified · 1 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `windows.create` | verified | tabs/create-events, tabs/default-urls, tabs/validation, windows/create-remove, windows/focus |  |
| `windows.get` | verified | tabs/default-urls, tabs/remove-last-closes-window, tabs/validation, windows/create-remove |  |
| `windows.getAll` | verified | windows/focus-state |  |
| `windows.getCurrent` | verified | windows/focus |  |
| `windows.getLastFocused` | verified | windows/focus |  |
| `windows.onBoundsChanged` | unsupported | — |  |
| `windows.onCreated` | verified | tabs/create-events, windows/create-remove |  |
| `windows.onFocusChanged` | verified | windows/focus |  |
| `windows.onRemoved` | verified | tabs/remove-last-closes-window, windows/create-remove |  |
| `windows.remove` | verified | windows/create-remove |  |
| `windows.update` | verified | windows/focus, windows/focus-state |  |

<!-- END BEHAVIORS -->
