# SPEC

The source of truth for every behavior webext-replica supports: what it is, the evidence
behind it, and its status. `tools/gen-status.ts` compiles the behavior table below into
the status the fake checks at runtime.

| Status | Meaning | At test time |
| --- | --- | --- |
| **verified** | A recording from real Chrome backs it, and the fake reproduces it byte for byte. | Allowed. |
| **unverified** | Implemented from Chrome's docs or by analogy, but no recording covers it yet. | Throws `UnverifiedError` unless allowed with `allowUnverified`. |
| **unsupported** | Not implemented. The function or event still exists, so feature detection behaves as in Chrome. | Throws `UnsupportedError` unless allowed. Even if allowed, unsupported functions still throw and unsupported events never fire. |

Verified against **Chrome for Testing 159.0.8154.112** (see `recordings/chrome-version.json`).

## How evidence is produced

1. A case (`cases/**/*.case.ts`) is written once. It receives either real `chrome` or
   the fake, calls the API, and listens to events. The harness records every call's
   arguments and result or error, and the events that fire.
2. The recorder (`recorder/run.ts`) loads two extensions into Chrome for Testing
   (headed, under Xvfb on Linux):
   `full` (tabs, storage, alarms) and `minimal` (storage, plus a host permission for
   `http://a.test/*`). A third, `packed` (storage, alarms, declarativeNetRequest), is
   really installed for the cases that restart the browser, reload the extension or
   update it: see "Installed for real" below. It runs each case 3 times. A recording is written only if all runs
   normalize to identical bytes. Otherwise the case is reported as unstable.
   Under Xvfb the cases are split between several Chromes (`JOBS`, by default one per
   CPU core, at most 4), each with its own X display, profile, home directory and copy of the extensions. A case's 3 runs stay
   together, in a row in one Chrome, so a case that leaves something behind still shows.
3. The match gate runs every case against the fake and requires byte-identical output.

### Verified functions, untested options

"Verified" is per function: a recording calls it, and the fake reproduces that recording. It
doesn't mean every option was recorded. `untested-options.json` lists each option and enum
value that no successful recorded call uses. `npm run options` shows the totals, and
`npm run options -- tabs.query` shows one function's. The coverage gate fails when an untested
option isn't in the file, or when the file lists one that is now tested.

**A call that uses an untested option fails** with `UnverifiedError`, before it changes
anything, unless `allowUnverified` allows it. The error names each option and the opt-in to
copy:

```
chrome.windows.create is verified in webext-replica (Chrome 159.0.8154.112), but not with this option: state=maximized
  No recording shows what Chrome does with it, so the replica's answer may be wrong. See https://github.com/genged/webext-replica/blob/main/untested-options.json
  Allow with: replica({ allowUnverified: ['windows.create:state=maximized'] })
```

- **Names:** the function as the code called it, a colon, and the option's path without `[]`
  or the parameter's name: `windows.create:width`,
  `declarativeNetRequest.updateDynamicRules:addRules.condition.tabIds`, and `=value` for an
  enum value. When the rest would read as another parameter, the parameter's name stays
  (`alarms.create:alarmInfo.name`). The full path `npm run options` prints works too
  (`windows.create:createData.width`).
- **What a name allows:** an option allows the options and values inside it
  (`windows.create:type` allows every type). A function allows all its options, a namespace
  (`'windows'`, `'windows.*'`) all of its functions, and `'*'` everything. The error names the
  outermost untested option. A function shared by several objects is named as called:
  `storage.local.get` and `storage.sync.get`, or `privacy.network.networkPredictionEnabled.set`,
  are allowed separately. `declarativeNetRequest.regexFilter` allows a regex in any rule
  (the regex opt-in, below).
- **What counts as using an option:** any value that is present, `false`, defaults, `{}` and
  `[]` included. An empty object or array uses the option, not what could be inside it.
  `null` and `undefined` are absent. Where Chrome keeps a `null` (`storage` values,
  `contextMenus.update`), it is still treated as absent.
- **Order:** Chrome's argument errors come first (`TypeError`), then this check, then the
  function. So a call Chrome would refuse later, for a reason a recording shows, still needs the
  opt-in when it uses an untested option.
- **The replica's own calls** (setup, and `replica.*` controls acting as the browser) aren't
  checked. Extension code a control runs, such as a listener or `replica.user.gesture(fn)`, is.
- **Options the replica is known to ignore** (`src/fake/ignored-options.ts`) fail with
  `UnsupportedError` whatever `allowUnverified` says: opting in can't make the replica honor
  them. The list is empty: each entry needs evidence, and must be an untested option.
- **Blocked calls fail the test** in the Vitest and Jest setups even when the code caught the
  error, as unverified functions and events and unsupported APIs do.
  `replica.takeBlocked()` returns them and forgets them, for a test that expects one.

Not checked, so never blocked: combinations of options, values other than enum values (a
number, or a string such as a URL), numeric limits, and arguments to `addListener`
(`webRequest` filters), none of which the list tracks. `npx webext-replica report` lists the
functions a project calls, not their options: the options are checked when tests run.

### Normalization

Normalization is shared by both worlds (`harness/normalize.ts`). Each rule claims that
the data it changes is not observable behavior:

- Tab, window and tab group IDs become `$tab1`, `$win1`, `$group1`, … in order of first appearance. Negative
  sentinels (`-1`, `-2`) are kept. IDs inside error messages are mapped the same way.
- Extension IDs become `$ext1`, `$ext2`, … in order of first appearance, in values and in
  error messages, so which extension is meant stays checkable (`management/others`). Random UUIDs (generated notification IDs) become `$uuid1`, …,
  and document IDs (`documentId` and `parentDocumentId`, 32 hex digits, new for every
  document) become placeholders such as `$doc1`. In `scripting/execute` Chrome assigns different IDs on each run.
  Target lists (`documentIds` in `scripting` and `userScripts` calls: `userScripts/targets` got
  different IDs on each run too) and missing-document errors reuse the placeholder for a
  previously observed ID.
- Split view IDs (`tabs.createSplit`, `splitViewId`) become `$split1`, … like tab IDs (`tabs/split`).
  `splitWithTabId` (`tabs.create`) is a tab ID like `openerTabId`: the recorder's runs of
  `tabs/create-split-with` disagreed until it was named.
- Bookmark IDs and session IDs (numeric strings that keep counting up across runs in one
  profile) become `$bm1`, `$session1`, … (`bookmarks/tree`, `sessions/recently-closed`).
  An ID of `0` is kept: it is never a real ID, and Chrome reports closed tabs with
  `windowId: 0` and `groupId: 0`.
- webRequest `requestId`s and download IDs (browser-wide counters) become `$req1`, `$dl1`, ….
  A download's `startTime`/`endTime` (ISO times) become `$time`, and its absolute `filename`
  becomes `$downloads/<name>`: the downloads folder is a user setting (`downloads/basics`).
  The recorder undoes Playwright's download interception before each case, so Chrome
  picks the file names itself.
- Wall-clock times become `$time`: bookmark `dateAdded`/`dateGroupModified`/`dateLastUsed`,
  history `lastVisitTime`/`visitTime`, a session's `lastModified`, and a cookie's
  `expirationDate` (Chrome caps it at 400 days from now; `cookies/basics` records the cap).
- Event details' `timeStamp` (wall-clock milliseconds) becomes `$time`, and `processId`
  (the renderer's process ID, assigned by the OS) becomes `$process`
  (`webNavigation/events`).
- `lastAccessed` is dropped from tabs (a timestamp). An alarm's `scheduledTime` becomes
  `$time`, and so do the `when` passed to `alarms.create`, browsingData's `since`
  (except `0`), and a reading list entry's `creationTime` and `lastUpdateTime`. Cases that care about times record them relative to `t.now()`.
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
- `tabs.create({ splitWithTabId })` puts the new tab in a split view with that tab, right
  after it (or before it, when `index` is the tab's own index), pinned if that tab is.
  `onUpdated` reports `splitViewId` for both tabs in tab order, and when the new tab is
  active both tabs are highlighted. It fails for a tab in another window than the new
  tab's (`Cannot create split view with tabs of mismatching 'windowId' states.`), a tab that
  is already split (`Tab ID … is already in a split view.`), and an `index` that isn't next
  to the tab (`Cannot create split view with non-adjacent tabs.`) (`tabs/create-split-with`).
- `tabs.setZoom` fails in zoom mode `disabled` (`Cannot zoom a tab in disabled mode.`), and
  switching to that mode puts the zoom back to 1. `setZoomSettings` fires `onZoomChange`
  only when the mode or scope changes. `defaultZoomFactor` is accepted and ignored
  (`tabs/zoom-modes`).

**Windows and tab groups**
- `windowTypes` filters `windows.get`, `getCurrent` and `getLastFocused`, as it does
  `getAll`. `get` fails with `No window with id` for a window of another type. `getCurrent`
  and `getLastFocused` give the window of a listed type that had focus most recently, even
  while a window of another type has focus, and fail with `No current window` and
  `No last-focused window` when there is none. An empty list is no filter
  (`windows/window-types`).
- `windows.create({ incognito: true })`, from an extension that isn't allowed in incognito,
  opens the window but resolves with `null`. No `windows.onCreated` or tab event fires, and
  `getAll` and `tabs.query` don't list it. The extension sees only focus leave:
  `onFocusChanged(-1)`, twice when focus was in a window it can see, once when it was already
  in an incognito window. When focus comes back, `onFocusChanged(id)` is followed by one more
  `-1`, though the window stays focused. With `tabId` it fails: `Tabs can only be moved
  between windows in the same profile.` (`windows/create-incognito`).
- `tabGroups.move` with another window's `windowId` doesn't fire `tabGroups.onMoved` or
  `tabs.onMoved`: the group is removed (`onRemoved`) and made again with the same ID, title
  and color (`onCreated`, `onUpdated`). Its tabs are detached last to first, each first
  reported with `groupId: -1` in a tab of no window (`index: -1`), then attached first to
  last. A tab that was active in the old window is active in the new one. A popup window
  fails with `Tabs can only be moved to and from normal windows.`, and a move to where the
  group already is fires nothing (`tabGroups/move-window`).
- `tabs.group` makes a new group in the current window unless `createProperties.windowId`
  names one, and moves the tabs there, even when they were all in another window. A popup
  fails with `Grouping is not supported by tabs in this window.` `tabGroups.query` lists the
  groups of the most recently focused window first (`tabs/group-window`). No group is ever
  `shared` here, so `tabGroups.query({ shared: true })` is empty (`tabGroups/query-shared`).
- A new group takes the first color that no other group in its window uses, in the order
  blue, purple, pink, red, orange, yellow, green, cyan, grey, and blue when all are in use.
  A color given up by `tabGroups.update` or by a removed group is free again. Before
  Chrome 159 the order began with grey (`tabGroups/colors`).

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
- A listener that throws, or returns a rejected promise, rejects the sender with the
  error's own message (Chrome 153 prefixed it with `Uncaught Error: `). Returning `true`
  keeps the channel open, and promise returns
  work. With no response, `sendMessage` resolves `undefined`. A message from a service
  worker has a sender with no `origin` (`runtime/messaging`).

**Service worker lifecycle**

Lifecycle cases (`cases/worker/*`) run in phases. Between phases the recorder stops the
worker over CDP (`Target.closeTarget`) and wakes it with an event. Both worlds run the
same top-level worker script (`harness/worker-script.ts`).
- After a restart: module state is gone, and `storage.session`, `storage.local` and alarms
  survive. The waking event (a new tab's `tabs.onCreated`) reaches the new instance's
  top-level listener. `runtime.onStartup` does not fire (`worker/restart-state`).
- If a worker promised a response (its listener returned `true`) and then stops, the
  sender's `sendMessage` rejects with `A listener indicated an asynchronous response by
  returning true, but the message channel closed before a response was received`
  (`worker/pending-response`).

**Installed for real: browser restart, reload and updates**

`--load-extension` reinstalls an extension at every launch, and Chrome leaves one disabled
after it reloads itself. So cases with `extension: 'packed'` run in an extension that is
installed the way an extension from a store or an administrator is: the recorder packs it to
a `.crx` with a fixed key (`recorder/extension/packed-key.pem`, whose public key is the
manifest's `key`), serves it with an update manifest from `http://updates.test/` (its
`update_url`), and force-installs it by policy (`ExtensionInstallForcelist`, with
`DeveloperToolsAvailability: 1`: DevTools may not attach to a force-installed extension
otherwise). Each run gets a new profile. The policy is the machine's, so these cases all
run in one Chrome. The `publishUpdate` host action packs the same extension at a new version
and offers that.
- A browser restart on the same profile (`runtime/startup`): the new worker gets
  `runtime.onStartup`, then `tabs.onCreated` for the startup window's tab (before it has a
  URL), then `runtime.onExtensionLoaded({ reason: 'startup' })`, and no `onInstalled`.
  `storage.local` and alarms survive; `storage.session` and session DNR rules don't.
- `runtime.reload()` (`runtime/reload`): the new worker gets
  `runtime.onExtensionLoaded({ reason: 'reload' })` and no `onInstalled`. `storage.session`
  is gone; `storage.local`, alarms and session DNR rules survive.
- `runtime.requestUpdateCheck()` answers the first call `no_update` (nothing newer
  published) or `update_available` with the new version, and every later call `throttled`.
  The throttle survives a reload (`runtime/reload`) and starts over with the browser
  (`runtime/startup`). After `update_available` Chrome downloads and unpacks the new
  version, and only then fires `runtime.onUpdateAvailable` with its manifest. It doesn't
  install it under the running extension (`runtime/update-available`).
- A reload installs the found update: the new worker gets `onInstalled` and
  `onExtensionLoaded`, both `{ previousVersion, reason: 'update' }`, and runs the new version.
  Alarms are gone, along with `storage.session`; `storage.local` and session DNR rules survive
  (`runtime/update-available`).
- A browser restart installs it too, with the same events and no `onStartup`; alarms survive
  this time (`runtime/update-on-restart`). A worker the recorder stops and wakes
  (`Target.closeTarget`) still runs the old version (`runtime/update-on-stop`).

**Content scripts**
- `tabs.sendMessage` reaches only that tab's content scripts. A tab or frame without one,
  or a tab that doesn't exist, rejects with `Could not establish connection. Receiving end
  does not exist.` (`content/send-message`).
- `tabs.sendMessage` and `tabs.connect` with a `documentId` reach that document's content
  script in whatever tab it is: the `tabId` only has to name a tab that exists. With a
  `frameId` as well, the document must be that frame of that tab. The ID matches in either
  letter case, and `''` counts as none. An unknown, malformed or former document's ID, or a
  document without a content script, has no receiving end; a `documentId` that isn't a
  string is an invocation error (`content/document-id`).
- A content script's message to the extension arrives with `tab`, `frameId: 0`,
  `documentId`, `documentLifecycle: 'active'`, the page's `url` and `origin`. A message
  from the worker to a content script carries the worker's `url` *and* `origin`, unlike
  a worker-to-page message. Navigating away removes the content script, and coming back
  injects a fresh one (`content/sender-and-navigation`).
- Content-script match patterns appear in `permissions.getAll().origins`
  (`permissions/basics`).

**Registered user scripts**
- `userScripts.update` accepts `includeGlobs` and `excludeGlobs` and ignores them: no error, but
  `getScripts` and the pages the script runs in keep the globs it was registered with. To change
  them, unregister the script and register it again. Every other option replaces the script's
  value, and an option left out (or `null`) keeps it (`userScripts/update-options`,
  `userScripts/update-injects`).
- `worldId: ''` takes the script back to the default world. A `worldId`, even `''`, is refused in
  the same call as `world: 'MAIN'`, and so is `MAIN` for a script that has a `worldId`. One may
  not start with `_` or be longer than 256 characters.
- `matches` is required and can't be empty, even beside `includeGlobs`. Match patterns come back
  normalized, sorted and without duplicates, and empty lists are dropped. The whole list's IDs are
  checked first, then each script, then that the files exist; one mistake and nothing changes
  (`userScripts/update-options`).
- An update doesn't touch pages already open. An updated script moves after the ones that weren't.
  `getScripts` lists the scripts of one `register` or `update` call in the call's order, but with
  the same `runAt` they run sorted by ID (`userScripts/update-injects`).

**Browsing data**
- `browsingData.remove` and its shortcuts remove cookies (only with `originTypes.unprotectedWeb`,
  the default), history (whatever `originTypes` say) and downloads, created or visited at or
  after `since`. An origin in `origins`/`excludeOrigins` covers its whole registrable domain
  and any scheme: `http://sub.bd1.test/` removes `bd1.test`'s cookies and its subdomains'.
  Sites follow the Public Suffix List, private section included: `sub.a.co.uk` covers
  `a.co.uk` but not `b.co.uk`, and `x.alice.github.io` covers `alice.github.io` but not
  `bob.github.io` (`browsingData/public-suffix`). A cookie
  overwritten with a new value is created anew; with the same value it keeps its creation
  time. `since` is in the replica's clock (`replica.clock.now()`, starting 2026-01-01), not
  `Date.now()`. Whether a cookie's `onChanged` or `history.onVisitRemoved` comes first in
  one `remove()` varies between runs in Chrome.
  Filtering history by origin fails with `At least one data type doesn't support filtering by
  origin.`; both lists at once fail too (`browsingData/basics`).
- Every `remove*` shortcut takes the filters as `remove()` does with its one data type
  (`browsingData/filters-each`). `origins` and `excludeOrigins` fail for history, downloads and
  form data only: the deprecated types (`appcache`, `pluginData`, `serverBoundCertificates`, and
  `passwords` through `remove()`) take them and remove nothing. A `false` data type doesn't
  count. An origin may carry a port and a path (it still covers its whole site), and a `file:`
  URL is an origin that covers no cookie; `about:`, `data:`, `http://` and a bare host are
  refused with `'…' is not a valid origin.`. `excludeOrigins: []` is accepted (and excludes
  nothing); `origins: []` is not.
- `originTypes` decide only for cookies, which need `unprotectedWeb`: `originTypes: {}`
  removes none. History and downloads ignore `originTypes` and honor `since`
  (`browsingData/filters-effects`).

**Downloads: `search` and `erase`**
- Both take the same query and pick the same downloads in every recorded query. `erase`
  returns their IDs, fires `onErased` for each, and leaves the files on disk and every other
  download alone (`downloads/query-*`).
- **`error` and `fileSize` filter nothing.** `erase({ error: 'SERVER_FORBIDDEN' })` erases every
  download, up to the limit (`downloads/query-filters`, `downloads/query-states`).
- **`state: 'interrupted'` finds cancelled downloads only.** Failed ones report
  `state: 'interrupted'` too, but no `state` filter finds them. `orderBy: ['state']` sorts in
  progress, complete, cancelled, failed (`downloads/query-states`).
- **`danger: 'safe'` finds nothing**, though downloads report it. `'file'` finds a held-back
  `.crx`, which stays in progress (`downloads/query-states`).
- **Without a `limit` you get at most 1000**, and `erase({})` erases at most 1000. `limit: 0` is
  no limit (`downloads/query-limit`). A negative one is `Invalid query limit`. The limit counts
  matches, after sorting (`downloads/query-order`).
- **Without `orderBy` the order changes from run to run**, and so does which downloads a `limit`
  keeps. Give `orderBy` whenever you give `limit`. Its keys are `bytesReceived`, `danger`,
  `endTime`, `exists`, `filename`, `finalUrl`, `mime`, `paused`, `startTime`, `state`,
  `totalBytes` and `url`, with `-` for descending. Any other is `Invalid orderBy field`,
  including `id`, `error` and `fileSize`. Empty keys are skipped. Ties go by ID, ascending even for
  `-` keys. Strings sort by character code: `S` before `a` (`downloads/query-order`,
  `downloads/query-terms`).
- **Dates compare as strings** with the times downloads report (`2026-01-31T12:00:00.000Z`).
  Nothing is invalid. Only that exact format is reliable: milliseconds since 1970, which the docs
  list, are wrong (`startedAfter: String(Date.now())` finds every download). After and before
  leave out the exact time. A download that hasn't ended counts as ended at
  `1601-01-01T00:00:00.000Z`, so `endedBefore` usually finds it (`downloads/query-dates`).
- **A leading `-` in a `query` term doesn't exclude anything**, although the docs say so: `-one`
  looks for the text "-one". Every term must be in the file's whole path (its folders too), the
  URL or the final URL. Case and accents don't matter ("strasse" finds "Straße"). URLs match as
  written and as displayed, where only some escapes are decoded: "ü", and of the ASCII symbols
  the space and `" - < > _ ~` (`downloads/query-terms`).
- **Regexes are RE2**, case-sensitive, and match any part of the text. `filenameRegex` and
  `filename` are about the whole path. A bad one is `Invalid query filter`: lookaround,
  backreferences, repeats over 1000. `declarativeNetRequest`'s 2KB limit doesn't apply
  (`[a-z]{200}` is fine) (`downloads/query-regex`). `\pL{1000}` is refused, as RE2's
  default memory limit would explain (tried in Chrome, not in a case).
- Errors are checked in this order: `limit`, `orderBy`, then regexes (`downloads/query-order`).
- A failed download has no `endTime`. After an HTTP error it has its name and expected size, but
  `bytesReceived: 0`. Cancelling resets `bytesReceived` to 0. `canResume` is true for a paused
  download, `SERVER_FAILED` (500) and `NETWORK_FAILED` (`downloads/query-states`).

**Reading list, content settings, privacy**
- `readingList` keeps one entry per URL (http and https only), listed in URL-string order.
  Adding an entry as read fires `onEntryAdded` with `hasBeenRead: false`, then
  `onEntryUpdated` (`readingList/basics`).
- `contentSettings`: the most specific matching rule wins, whatever order the rules were set
  in. Host comes first (an exact host, then a longer `*.domain`, then a shorter one, then
  `*`), then an explicit port over none, then an explicit scheme over `*`. `<all_urls>` and
  `*://*/*` are the same rule. A wildcard scheme covers `file://` but not `chrome://`. Only
  `cookies` takes a secondary pattern (`contentSettings/patterns`, `contentSettings/basics`).
- A content setting value outside its type's enum, or a `privacy` value of the wrong type,
  fails synchronously in the binding: `Invalid invocation: Error at property 'setting': …`
  for content settings, a bare `Invalid invocation` for privacy.
- `privacy` settings report `controllable_by_this_extension` until set, then
  `controlled_by_this_extension`. `onChange` fires whenever the value *or* the level of
  control changes, so setting the current value fires once and setting it again doesn't.
  Without incognito access, `set` with an incognito scope and `get({incognito: true})`
  fail, while `clear` with one succeeds, here and in `contentSettings` (`privacy/basics`).
- The replica keeps content settings and privacy settings but doesn't apply them to pages,
  cookies or notifications.

**Management**
- Without the `management` permission a worker sees only `getSelf`,
  `getPermissionWarningsByManifest`, `uninstallSelf` and the enums (`management/self-minimal`).
- `ExtensionInfo` comes from the manifest: `shortName` falls back to `name`, `versionName` and
  `homepageUrl` to `''`, `optionsUrl` follows `options_ui.page` or `options_page`, and `icons`
  are `chrome://extension-icon/<id>/<size>/0` sorted by size. `permissions` are sorted;
  `hostPermissions` are the explicit host permissions, without content-script matches. A
  disabled extension adds `disabledReason: 'unknown'` and `mayEnable: true`
  (`management/self`, `management/others`).
- `setEnabled` to the current state fires nothing; otherwise `onDisabled`/`onEnabled` get the
  new `ExtensionInfo` (`management/others`).
- Permission warnings follow one fixed order and absorb each other: `history` absorbs `tabs`,
  `sessions`, `webNavigation`, `topSites` and `favicon`; all-hosts access (`<all_urls>`, `*`
  hosts, `*.com`, or `debugger`, `pageCapture`, `tabCapture`, `proxy`,
  `webAuthenticationProxy`) absorbs everything that reads history except `history`. Only
  `tabs` with `sessions` reads history "on all your signed-in devices". Hosts (from
  `host_permissions` and content-script matches; `file://` and `chrome://` don't count) are
  listed up to three, `*.x` first as "all x sites"; four or more are "a number of websites"
  (`management/permission-warnings`).
- `getPermissionWarningsByManifest` reports JSON errors with serde_json's messages and
  positions (`EOF while parsing an object at line 1 column 1`), a non-object with `Failed to
  parse manifest.`, and a manifest missing `name`, `version` or `manifest_version` (or with
  non-array `permissions`) with `Failed to create extension from manifest.`
  (`management/permission-warnings`).

**Public suffixes**
- The replica uses the Public Suffix List (the `tldts` package). Chrome uses it three ways:
  a site (browsingData's origin filters, partition keys) counts the list's private section,
  so `alice.github.io` is a site of its own; a domain cookie can't be set on any suffix,
  ICANN, private, or an unlisted TLD like `test`; and in permission warnings only an ICANN
  suffix makes a wildcard mean every website (`*.co.uk` does, `*.github.io` doesn't)
  (`cookies/public-suffix`, `browsingData/public-suffix`, `management/permission-warnings`).
- `cookies.getPartitionKey` on an `http://` page under a listed suffix (`example.com`,
  `a.co.uk`) fails with `PartitionKey requested is not serializable.`; `localhost` and
  unlisted TLDs (`.test`) give the site. `https://` pages can't be recorded (the recorder's
  server is plain HTTP); the replica gives the site for them, which is not measured.
- A page without a `<title>` shows its URL without a leading `www.` (`cookies/public-suffix`).

**Cookie `sameSite`**

- `cookies.set` stores `unspecified`, `lax` and `strict` as given, on `http://` and `https://`;
  leaving `sameSite` out, or passing `null`, is `unspecified`. `no_restriction` (SameSite=None)
  needs `secure: true`, also on an `https://` URL: without it the call fails with `Failed to
  parse or set cookie named "<name>".` and the cookie that was there stays (`cookies/same-site`).
- Setting a cookie again with the same value and another `sameSite` fires `overwrite` then
  `explicit`, and the cookie keeps its place in `getAll` (its creation time is kept), while
  `browsingData` removes it as the newest in the store (`cookies/same-site`, `browsingData/basics`).
- A string outside the enum is `Value must be one of lax, no_restriction, strict, unspecified.`;
  a non-string is `Invalid type: expected cookies.SameSiteStatus, found integer.`: a property
  declared as a named enum reports the type's name (`cookies/same-site`).

**Partitioned cookies and cookie stores**
- A cookie set with `partitionKey.topLevelSite` is a different cookie from the unpartitioned
  one with the same name, and from the same name under another site; each overwrites (and
  expires) only itself. The key is stored as a site: scheme and registrable domain, without
  port or path. The cookie must be `secure`. `hasCrossSiteAncestor` defaults to `false` when
  the URL is on the key's site and to `true` otherwise; `false` for another site's key is an
  error, and with the URL's own site both values can exist side by side (`cookies/partitioned`).
- No `partitionKey`, `{}` (except in `getAll`) and an empty `topLevelSite` all mean
  unpartitioned cookies. `get` finds only the cookie in the partition asked for. `getAll`
  without a key returns unpartitioned cookies only, with `{}` every cookie, and with a key
  that partition's only (either `hasCrossSiteAncestor`, unless given).
- `remove` with a key removes the partition's cookie **and the unpartitioned one**, and
  without a key only the unpartitioned one. It removes every cookie with the name that the
  URL matches, on any path, not just the one `get` would return. Its missing
  `hasCrossSiteAncestor` means `true`, also for the URL's own site.
- `get` and `set`'s result compare `topLevelSite` as written: `https://top.test/` or
  `https://www.top.test` sets the cookie under `https://top.test` (onChanged shows it) but
  `set` answers `null`, and `get` finds nothing. `getAll` and `remove` reduce it to the site.
- `storeId` must be `"0"` or `""`; results repeat it as written (`""` stays `""`, while
  `onChanged` says `"0"`). Anything else, `"1"` included, fails with
  `Invalid cookie store id: "1".` An invalid URL is reported before the store, and the store
  before an invalid partition key (`cookies/store-id`).

**Ports (`runtime.connect`, `tabs.connect`)**
- `connect()` returns the port at once. Messages posted before the far end exists are
  delivered, in order, once it does. With no `onConnect` listener on the other side, the
  port's `onDisconnect` fires with `runtime.lastError` set to `Could not establish
  connection. Receiving end does not exist.` The same happens for `tabs.connect` to a tab,
  frame or tab ID without a content script (`ports/no-receiver`, `ports/content-script`).
- Each receiving context gets its own port, whose `sender` follows the message-sender
  rules. An extension page open in a tab also reports `tab`, `frameId` and `documentId`
  (`ports/page-to-worker`).
- `disconnect()` fires the other end's `onDisconnect`, never your own, and calling it
  twice is harmless. Messages sent just before a disconnect still arrive first. After a
  disconnect, `postMessage` on either end throws `Attempting to use a disconnected port
  object` (`ports/worker-to-page`).
- When the service worker stops, the ports it held disconnect: the page's
  `onDisconnect` fires with no `lastError` (`worker/open-port`).

**Alarms, notifications, action, permissions**
- Alarms default to `persistAcrossSessions: true`. `clearAll()` resolves `undefined`
  (Chrome 153 resolved `true`). A due or past alarm fires on a later task, not inside `create()`. An
  alarm without `when`, `delayInMinutes` or `periodInMinutes` rejects with `Must set at
  least one of when, delayInMinutes, or periodInMinutes.` Unpacked extensions may use
  delays under 30 seconds (`alarms/*`). The name is the first argument or `alarmInfo.name`:
  giving both, even the same or an empty one, rejects with `Cannot set alarm name in both
  separate argument and object form.` (`alarms/name-in-info`).
- A notification missing its icon or message, a `list` without items, or out-of-range
  `progress` still resolves with its ID, but it is never shown or listed. Generated IDs are
  UUIDs. `clear()` fires `onClosed` with `byUser: false` (`notifications/lifecycle`).
- What a notification's type allows is the same on `create` and `update`: a `priority` below
  0 (Chrome's docs say -2 and -1 "result in an error" on Windows, Linux and Mac), a picture
  on anything but an `image`, `progress` on anything but a `progress` (or outside 0–100), and
  items on anything but a `list`. `create` then resolves with the ID and shows nothing;
  `update` resolves `false` and changes nothing, not even the `type` given in the same call.
  A priority above 2 is accepted. An empty `items` list counts as no items. An `image`
  notification needs its picture on `create`; a `progress` one doesn't need `progress`.
  `update` may change the type without bringing what `create` requires for it
  (`notifications/priority`, `notifications/update-fields`). `getAll()` lists IDs in sorted order.
- Chrome loads a notification's images first: `iconUrl`, `imageUrl`, `appIconMaskUrl` and each
  button's `iconUrl`. A file that isn't in the extension, one that isn't an image, or a `data:`
  URL that isn't one rejects `create` and `update` with `Unable to download all specified
  images.`, even an `update` of a notification that doesn't exist. An empty URL is no image.
  The replica checks files when it knows the extension's folder (`extensionRoot`)
  (`notifications/image-urls`).
- `action.openPopup({windowId})` needs that window to exist (`No window with id: N.`) and to
  have the focus (`Cannot show popup for an inactive window. …`), whether or not its tab has
  a popup; then its active tab needs one. `WINDOW_ID_CURRENT` works, -1 is no window
  (`action/open-popup-window`).
- `i18n.getMessage(name, substitutions, {escapeLt: true})` writes `<` as `&lt;` in the message
  and in what its `$PLACEHOLDERS$` hold, but not in the substitutions (Chrome's docs say "not
  in the placeholders"). A substitution that is neither a string nor a list (a number, an
  object) substitutes nothing (`i18n/escape-lt`).
- Host access requests (`permissions.addHostAccessRequest`): exactly one of `tabId` and
  `documentId`, and either finds the tab's one request. Removing with a `pattern` needs the
  very pattern the request was made with (not one that matches the same site, and not when
  it was made without); removing without a pattern removes any. Adding again replaces the
  request and its pattern. An extension can change its request in a tab once a second: sooner
  rejects with `… due to rate limiting.`, though a request that isn't there is reported
  first. A pattern has to overlap the manifest's host permissions; one that doesn't match the
  tab's site resolves, and drops the request that was there. On a site the manifest doesn't
  ask for, adding resolves and there is no request. A request stays while the tab stays on
  the site, and ends (with the rate limit's memory) when it goes to another site or the user
  gives the extension access (`permissions/host-access-requests`, `permissions/host-access-minimal`).
- `extension.getViews(fetchProperties)`, from an extension page: `type`, `tabId` and
  `windowId` each narrow the list, and a view has to pass all three. An open popup is a
  `popup` view of its window, with no tab. -1 means any tab or any window, and
  `WINDOW_ID_CURRENT` (-2) matched nothing (`runtime/get-views`).
- `chrome.action`: per-tab values override global ones, and clearing a per-tab value falls
  back to the global one. The title defaults to the manifest's `default_title`. `disable()`
  applies to every tab without its own setting. `getUserSettings()` reports
  `{isOnToolbar: false}` for a freshly loaded extension (`action/badge-title-popup`).
  `enable` and `disable` do nothing when the tab, or the global state, already reads that
  way: `enable(tab)` on an enabled tab doesn't keep it enabled through a later `disable()`,
  while `enable(tab)` after `disable(tab)` does, and a global `enable()` leaves a disabled
  tab disabled. An empty popup set for a tab hides the global one there. A new document in
  the tab (a navigation or a reload, not a fragment change) drops everything set for that
  tab: enabled state, popup, title, badge text and color (`action/disable-tab`).
- `permissions.request` from the service worker rejects with `This function must be called
  during a user gesture`. In the replica, `replica.user.*` actions and
  `replica.user.gesture()` provide one. Unknown permissions and malformed origins have
  their own messages (`permissions/basics`).
- `runtime.onInstalled` delivers `{reason: 'install'}` for a freshly loaded unpacked
  extension (`runtime/on-installed`).
- `runtime.getContexts` returns the contexts that match every field of the filter. Each list
  holds exact values: a `documentUrls` entry has to be the whole URL with its query and
  fragment (no patterns, nothing relative), `documentOrigins` has no trailing slash, and IDs
  match in the letter case Chrome gives them. An empty list matches nothing; `{}` and
  `incognito: null` match everything. The service worker has `frameId`, `tabId` and `windowId`
  -1 and no document fields, so any `documentIds`, `documentOrigins` or `documentUrls` list
  leaves it out. An offscreen document, a side panel and a popup also have `tabId` and
  `windowId` -1, even though the last two sit in a window; only a page in a tab has real ones.
  A document's `contextId` is a UUID, not its `documentId`. `sidePanel.close` and closing the
  window end the side panel's context, and opening the panel again gives a new one. Frame
  contexts come in an order that changes from run to run, so the case sorts them
  (`runtime/get-contexts-filters`).

**declarativeNetRequest**
- When a domain is both included and excluded, the most specific entry decides:
  `initiatorDomains: ['sub.a.test']` with `excludedInitiatorDomains: ['a.test']` matches
  `sub.a.test`. Without a `topUrl`, `topDomains` reads the initiator, and a request without an
  initiator is third-party. A non-empty `excludedResourceTypes` is enough for a rule to match
  `main_frame`. `testMatchOutcome` refuses a response header value that isn't a token, so
  `'a, b'` and `''` are errors (`declarativeNetRequest/conditions`).
- A block, redirect or upgrade beats header rules whatever their priorities; an allow rule
  stops only the header rules at or below its own. A redirect to the request's own URL, or
  upgradeScheme on https, does nothing but still keeps lower-priority rules from
  applying. Rules on response headers run later and can't undo a block or redirect. At equal
  priority, static rules beat dynamic ones, which beat session ones, and a header
  rule with a higher ID comes first (`declarativeNetRequest/priority`).
- Dynamic and session rules share the 1000 regex rules. The "unsafe" limit (5000 rules that
  aren't block, allow, allowAllRequests or upgradeScheme) only shows for dynamic rules
  (`declarativeNetRequest/limits`).
- Most empty lists are refused, but empty `excluded*` lists are accepted, except
  `excludedResponseHeaders` (`declarativeNetRequest/validation`).
- `getSessionRules` and `getDynamicRules` return rules in the order they were added, whatever
  the order of `ruleIds`. A replaced rule moves to the end. `ruleIds: []` finds nothing, and
  IDs no rule has are ignored (`declarativeNetRequest/get-rules-filter`).
- A `regexSubstitution` replaces only the text that matched, and one that gives an invalid
  URL doesn't redirect. A redirect back to where the request has been ends it with
  `net::ERR_ABORTED` (`declarativeNetRequest/redirects`).

**webRequest**
- Since Chrome 159 `onErrorOccurred` reports `ip` when the server was reached
  (`net::ERR_EMPTY_RESPONSE`, `webRequest/events`), but not for a request that a rule
  blocked or a redirect loop ended (`declarativeNetRequest/redirects`).

**Argument validation** uses Chromium's own schemas (vendored in `schemas/`, compiled into
`src/generated/schemas.ts`). Messages match Chrome's bindings, including enum lists sorted
alphabetically and `null` treated as absent for optional properties (`tabs/validation`).
An array is never accepted as an object: as a whole argument it gives "No matching signature",
inside one "expected …, found array" (`runtime/array-as-object`). Where a list is one of several
types, its items must fit: `storage.local.get(['a', undefined])` throws "Value did not match any
choice" (`runtime/array-as-object-choices`).

## Manifest V3 only

Manifest V2 is deprecated, and the replica refuses it with `ManifestV2Error`:

- A manifest with `"manifest_version"` other than 3, or with an MV2-only key
  (`browser_action`, `page_action`, `background.scripts`/`page`/`persistent`), fails
  `createReplica` and the test-runner setup.
- Using an MV2 API throws on access, naming its MV3 replacement. `in` and `Object.keys`
  don't see these APIs, as in Chrome, so code that only checks for them keeps working.

The MV2 APIs are the ones `@types/chrome` marks "MV2 only" that no MV3 context exposes in
Chrome (`runtime/namespaces` records the worker, `runtime/namespaces-page` an extension
page): the `browserAction`, `pageAction` and `declarativeWebRequest` namespaces;
`tabs.executeScript`, `insertCSS`, `removeCSS`, `getSelected`, `getAllInWindow`,
`sendRequest`, `onSelectionChanged`, `onActiveChanged` and `onHighlightChanged`; and
`extension.getURL`, `sendRequest`, `getExtensionTabs`, `onRequest`, `onRequestExternal` and
`lastError`. The list is generated (`tools/gen-surface.ts`), so it follows Chrome.

Some members exist on MV3 extension pages but not in the worker (`extension.getViews`,
`extension.getBackgroundPage`, `runtime.getBackgroundPage`,
`runtime.getPackageDirectoryEntry`): the replica shows them only in page contexts.

## Known limits of the evidence

- **Restart, reload and updates are recorded in a force-installed extension** (see "Installed
  for real"). Not recorded: an update that asks for new permissions (`replica.publishUpdate`
  refuses one), an update found by Chrome's own periodic check rather than
  `requestUpdateCheck`, what happens to an update when nothing listens to
  `onUpdateAvailable` (the recorder's worker always does), when the throttle on
  `requestUpdateCheck` lets a call through again (the cases see only calls seconds apart),
  extension pages open across a reload (the replica closes them), and the windows a
  restarted browser opens (the recorder's has one about:blank tab; `replica.restartBrowser()`
  opens one New Tab page). Whether an update is installed when the worker stops after
  being idle isn't recorded either: the recorder's DevTools session keeps its worker alive,
  and `runtime/update-on-stop` stops it over DevTools.
- **`runtime.onSuspend` and `onSuspendCanceled` never fired in an experiment** (not a case:
  the recorder's DevTools session keeps the worker from going idle). With no DevTools
  attached, Chrome 159 let the `packed` extension's worker go idle after about 25 seconds
  and stopped it without dispatching `onSuspend`. A `BroadcastChannel` message to an open
  extension page showed nothing, though the same channel carried the worker's earlier
  messages. The replica never fires either event, and they stay unsupported.

- **Window focus needs a display.** In headless Chrome, focus flips to `WINDOW_ID_NONE`
  and `windows.getCurrent()` can return a window the extension never touched. So the
  recorder runs Chrome headed, under Xvfb on Linux (`npm run record`). Every other recording
  is byte-identical headed vs headless. Basic focus is verified (`windows/focus`): the
  created or updated window takes focus and fires `onFocusChanged`, `focused: false`
  doesn't take it, and `currentWindow` and `lastFocusedWindow` follow it. Anything that
  needs a window manager is not verified: which window gets focus after the focused one
  closes, and minimize or maximize (Xvfb has no window manager, so `state` changes are
  ignored). So `windows.create` and `windows.update` with `state: 'maximized'` or
  `'minimized'` stay untested and need an opt-in (`windows/create-state` records the rest:
  `normal`, `fullscreen`, and the errors for bounds with a state and for a minimized window
  taking focus). A window created fullscreen reports `normal` in Chrome once other windows
  open; the case closes it at once, and the replica keeps it fullscreen.
- **A captured tab is 1280x720, and blank.** In the recorder's Chrome, `tabs.captureVisibleTab`
  gives a 1280x720 image for every new window, whatever its size: a normal window of 800x500,
  a popup, a fullscreen one (experiments while writing `tabs/capture-rect`). That is the size
  Playwright shows a new page at, not the window's. After `windows.update` resized a window, its
  capture followed the window's content area (900x764 in a 900x851 window); that isn't recorded,
  and the replica keeps 1280x720. `rect` and `scale` are recorded against that view
  (`tabs/capture-rect`), at a device pixel ratio of 1. The replica renders nothing: its image has
  the size Chrome's would have, and is white (PNG) or grey (JPEG) all over. `quality` changes
  nothing in it.
- **Chrome's built-in feature defaults, not Google's live experiments.** The recorder replaces
  Playwright's `--disable-features` with its own short list (`DISABLED_FEATURES` in
  `recorder/run.ts`): only features that reach Google's servers or show Google UI. Every
  feature that production Chrome has on and an extension could observe stays on. That
  includes `ThirdPartyStoragePartitioning`, `HttpsUpgrades`, `HttpsFirstBalancedModeAutoEnable`
  and `PaintHolding`. Turning them back on changed no recording. Playwright's
  `--disable-field-trial-config` stays, so no field trial applies: production Chrome
  differs from one user to the next by the experiments Google's variations server gives it,
  and a recording has to be the same on every run. Playwright's
  `--enable-features=CDPScreenshotNewSurface,SkipListAccountsWithoutGaiaCookies` stays too:
  the first only changes DevTools screenshots, and the second only skips a request to
  accounts.google.com for a profile that isn't signed in. Playwright's other switches also
  stay, and some of them could be visible to an extension: `--disable-back-forward-cache`,
  `--disable-popup-blocking`, `--disable-background-timer-throttling`,
  `--disable-renderer-backgrounding`, `--disable-backgrounding-occluded-windows`,
  `--disable-component-extensions-with-background-pages` and `--disable-default-apps`. The
  recordings show Chrome with those switches set.
- **`history.search` with `endTime: Date.now()` right after a visit isn't recorded: Chrome
  finds the visit in some runs only.** `endTime` is exclusive, and visit times have fractions of
  a millisecond while `Date.now()` is rounded down, so a visit in the current millisecond is
  later than "now" (missed in 39 of 60 tries in an experiment while writing
  `history/search-no-wait`). The replica's clock stands still between calls, so there a visit is
  always in the current millisecond, and a search up to `replica.clock.now()` never finds it.
  Searching up to `now + 1` finds it in both (recorded), and so does leaving `endTime` out.
- **Options that can't be recorded here**, so they stay in `untested-options.json` and need an
  opt-in: `identity.getAuthToken` and `launchWebAuthFlow` succeed only for a signed-in profile
  with an `oauth2` manifest key or a reachable sign-in page, which the recorder doesn't have
  (`identity/basics` records their errors); the `TESTING` offscreen reason needs a command-line
  switch (`offscreen/reasons` records the refusal); and `downloads.download` with `saveAs: true`
  opens a file dialog.
- **Side panels are recorded with `tabs.update` as the only way to switch tabs**
  (`sidePanel/switch-tabs*`, `sidePanel/change-inactive-tab`); the replica treats every other change
  of the active tab the same. The replica throws `UnverifiedError` for what isn't recorded: `open` of
  an inactive tab's own panel, and `close` of its open one while its window shows no panel. Moving a
  tab with an open panel to another window isn't recorded either, and the replica leaves the panel
  where it was. An extension without a default panel page (the recorder's has one) is taken to
  behave like one whose panel is disabled for all tabs (`sidePanel/switch-tabs-disabled`). The
  recorder's click opens a tab in the focused window, so the cases focus another window first.
- **browsingData options Chrome always refuses** stay untested, since a recording counts an
  option only in a call that succeeds: `origins` and `excludeOrigins` of `removeDownloads`,
  `removeFormData` and `removeHistory` (`At least one data type doesn't support filtering by
  origin.`), and every option of `removePasswords` (`Requested data type is deprecated.`). The
  replica refuses them the same way (`browsingData/filters-each`).
- **Messages to another installed extension aren't recorded.** `runtime.sendMessage` and
  `runtime.connect` are recorded to this extension's own ID and to IDs nobody has installed
  (`runtime/send-message-options`, `ports/connect-options`). To an extension listed in
  `ReplicaOptions.extensions` they throw `UnsupportedError`: what it answers depends on its code,
  which the replica doesn't run. `includeTlsChannelId` is recorded only between the extension's
  own contexts, where it changes nothing.
- **What a person does is recorded through Chrome's own input and pages:** real key presses
  and clicks go through the X server's XTEST extension (`recorder/xinput.ts`: shortcuts, the
  context menu, notification popups), and chrome://extensions, chrome://bookmarks and
  chrome://policy actions through the private APIs behind their buttons. Positions are
  the recorded Chrome's layout: the toolbar button is clicked through its shortcut and
  right-clicked by its place (`contextMenus/targets-ui`), a menu item is
  chosen by its first letter, and a notification button by its place in the popup's
  bottom row (`notifications/click` checks each).
- **Notification bitmaps are recorded from the service worker only** (`notifications/bitmaps`).
  There, a bitmap with data (`iconBitmap`, `imageBitmap`, `appIconMaskBitmap`, a button's
  `iconBitmap`) makes `create` and `update` resolve `undefined` and change nothing, whatever its
  size, unless the URL of the same image is beside it. So its size limits can't be observed,
  and neither can what a notification built from one looks like. From an extension page, the same
  calls with a bitmap (with or without data) don't return: the service worker is restarted
  under the recorder, so no case can record them. The replica treats a page like the worker.
  An `ImageData` isn't a `NotificationBitmap`: only its `data` is an own property, so
  the bindings refuse it ("Missing required property 'height'"); pass `{ width, height, data }`.
- **Incognito's cookie store (`storeId: "1"`) isn't recorded.** It exists only while an
  incognito window is open and the extension is allowed in incognito; the recorder's
  extensions aren't, so Chrome answers `"1"` like any unknown store (`cookies/store-id`), and so
  does the replica. `storeId` itself is recorded with `"0"` and `""`.
- **Context menus** are recorded for a right-click on the page, a link, selected text, a text
  field, an image, a video, an audio player and a frame, and on the toolbar button and a tab
  (`contextMenus/targets-*`; the recorder covers the page with that element for the click, and
  clicks the pinned toolbar button and the first tab by their place in the recorded Chrome's
  layout). Each context is recorded alone on each target: `enabled`, `visible`,
  `documentUrlPatterns`, `targetUrlPatterns` and the contexts decide whether the item can be
  picked, and `replica.user.clickMenuItem` throws when it can't. Items in submenus are picked
  letter by letter (`contextMenus/radio`, `radio-runs`, `radio-moves`, `update-type`,
  `update-parent`), which is how radio runs, `checked`, type changes and moves are recorded:
  through `wasChecked` and `parentMenuItemId`. Not recorded, so not checked: a target that is
  two things at once (a link in a frame, an image in a link), for which the replica offers
  every context that applies; children's own contexts (every recorded child has the default);
  the submenu Chrome puts the items under when an extension has several top-level ones; and
  where a move to the parent an item already has puts it. The `launcher` context is refused
  in MV3 (`contextMenus/contexts`), so what it shows can't be recorded: only packaged apps,
  which Chrome no longer loads, may use it. What the menu looks like (a greyed-out item,
  separators, check marks) can't be read back from Chrome: a recording only shows whether the
  item's letter picked it.
- **Incognito windows are recorded only from outside.** The recorder's extensions aren't
  allowed in incognito, so `windows.create({ incognito: true })` is recorded as what such an
  extension sees (`windows/create-incognito`), and the replica has no incognito windows or
  tabs. An incognito window made with `focused: false` isn't recorded: without a window
  manager, Chrome's answers about the current window stopped following focus once an
  unfocused window existed next to an incognito one.
- **Zoom is per tab in the replica.** In Chrome, `automatic` zoom belongs to the origin: a
  run that could not be kept showed a second tab on the same host getting `onZoomChange` and
  the new factor too. `tabs/zoom-modes` uses one tab. A shared tab group can't be recorded:
  sharing needs a signed-in profile, so `shared: true` is recorded only as matching nothing.
- **Notifications, popups and host access requests:** an image on the web is recorded
  once, loading (`notifications/image-urls`); the replica can't know what a web address
  serves, so it takes every one to load. Notification bitmaps (`iconBitmap` and the like)
  aren't recorded. Nothing is recorded about `action.openPopup` while a popup is already
  open: under the recorder's X server (no window manager) the popup takes the focus from
  every browser window and a second popup can open beside the first, which a desktop
  wouldn't show. A host access request from an extension whose manifest has no host
  permissions isn't recorded (both recorder extensions have some): the replica throws
  `UnverifiedError` there. Nor is what Chrome shows the user for a request, or the user
  dismissing it.
- **Idle timing:** Chrome stops an idle worker after about 30 seconds. The replica stops
  it only when a test calls `replica.worker.idle()` or `crash()`.
- **User scripts** run inline code on explicit execution and on matching top-level navigations.
  A world configured with messaging can reach the extension through `runtime.sendMessage` and
  `connect`. File sources use the loader registered for that path. The replica supplies no page
  DOM or browser isolation for user scripts (`userScripts/execute`, `userScripts/navigation`).
  What `allFrames` does in a page is not recorded, only that the registry keeps it: the pages have
  one frame. A `MAIN` script is recorded as unable to message the extension
  (`userScripts/update-injects`).
- **Registered content scripts** (`scripting.registerContentScripts`) are recorded through the
  registry (`scripting/register-options`) and the messages the script answers
  (`scripting/register-injects`). So what `allFrames` and `matchOriginAsFallback` do in a page is
  not recorded: the pages have one frame, and the replica keeps both values and injects only into
  the top document. Nor is what `persistAcrossSessions` does, since the recorder can't restart the
  browser with its extension installed, or what a registered style sheet looks like. A
  `document_end` and a `document_idle` script are only told apart from `document_start`, not from
  each other: both answer nothing while the page is parsing. A `world: 'MAIN'` script has no
  `chrome.runtime` to listen with; the replica hides every extension API from it, but it still
  shares the test's globals.
  `scripting.updateContentScripts` accepts `world` and ignores it: the script stays in the world
  it was registered with. It also turns `persistAcrossSessions` off unless the update sets it;
  every other option left out keeps its value (`scripting/update-options`).
- **Injection targets** are recorded on pages with one frame (`scripting/targets`,
  `userScripts/targets`, `webNavigation/get-frame`): a document ID list, `frameIds` and
  `allFrames` are verified for the top frame, a frame that isn't there and a document that is
  gone, not for subframes (the replica has none). `insertCSS`, `removeCSS` and `origin` are
  verified as calls: which styles a page ends up with is not recorded, and the replica has no
  styles. `webNavigation.getFrame` also took a document ID written in lower case, in a run that
  could not be kept: normalization names only IDs in Chrome's own upper case, so the replica
  accepts one without a recording. `injectImmediately` is recorded for an injection that
  starts when a slow page's document commits (`scripting/inject-immediately`,
  `userScripts/inject-immediately`). Not recorded: an injection into a tab that closes or
  navigates again while the injection waits (in the replica it stays pending).
- **declarativeNetRequest regexes** are RE2 in Chrome and JavaScript in the replica. JavaScript
  syntax RE2 lacks is refused as in Chrome (`declarativeNetRequest/regex`). Syntax only RE2 has,
  or reads differently (`(?i)`, `\A`, `\pL`, `[[:alpha:]]`), fails with an error that says so.
  Chrome's 2KB limit on a compiled regex is **not** modeled: the replica accepts regexes that
  Chrome refuses as `memoryLimitExceeded`, which can be as short as `[a-z]{200}`. So
  accepting or using a regex throws `UnverifiedError` unless
  `allowUnverified` has `'declarativeNetRequest.regexFilter'`: adding a rule with one,
  `isRegexSupported` answering that one is supported, and a request that gets as far as a static
  rule's regex. A regex with syntax Chrome is recorded refusing gets Chrome's own answer, without
  the opt-in. Opting in doesn't add the memory limit: check your regexes in Chrome. The same
  name allows `regexFilter` where it is an untested option (the error for an untested option
  suggests it), so one opt-in covers both checks.
- **declarativeNetRequest ties:** when rules of one ruleset have the same priority and action,
  the replica picks the one added last. That is recorded for up to three rules with the same
  condition (`declarativeNetRequest/priority`). With more rules, or different kinds of
  conditions, Chrome's choice follows its internal index and can differ. Give rules different
  priorities when it matters.
- **declarativeNetRequest on page loads:** the replica's pages have no response headers, so rules
  on response headers never match a load (they do in `testMatchOutcome`). `upgradeScheme` and
  `modifyHeaders` rules are reported as matches but don't change the load. A chain of
  more than 20 redirects that never repeats a URL ends with `net::ERR_TOO_MANY_REDIRECTS`,
  which is not recorded.
- **Downloads without `orderBy`** come in the order they were started in the replica. Chrome's
  order is arbitrary, so with `limit` but no `orderBy`, which downloads `search` finds and
  `erase` erases isn't evidence: the cases record only how many.
- **Downloads regexes** (`filenameRegex`, `urlRegex`, `finalUrlRegex`) are RE2 in Chrome and
  translated to JavaScript in the replica, without `declarativeNetRequest`'s translation: file
  names aren't only ASCII, matching is case-sensitive, and the memory limit differs. The common
  syntax in `downloads/query-regex` is translated. Anything else fails with an error that says so,
  whether or not Chrome accepts it, so it never erases the wrong downloads: flags (`(?i)`), named
  groups, `\A`, `\z`, `\pL`, `\Q`, octal and `\x{}` escapes, `[[:alpha:]]`, a leading `]` or a
  middle `-` in a class, negated classes inside a class (`[\D]`), repeated assertions (`^*`),
  a counted repeat inside another, and very large or deeply nested regexes
  (`test/ext/downloads-query.test.ts`). For any case, write `[Aa]`.
- **Downloads `query` terms** use the ICU collation in Node, so a Node built with other ICU data
  could differ outside ASCII. Only the accents and "ß" in `downloads/query-terms` are recorded.
  When URLs are displayed, the replica decodes non-ASCII letters, marks and digits but keeps other
  escapes, such as emoji, and doesn't decode punycode hosts. Neither is recorded.
- **Download states, errors and dangers:** the recorder produces running, paused, cancelled,
  complete, deleted and failed downloads, the errors `USER_CANCELED`, `NETWORK_FAILED`,
  `SERVER_UNAUTHORIZED` (401), `SERVER_FORBIDDEN` (403), `SERVER_BAD_CONTENT` (404) and
  `SERVER_FAILED` (500), and the dangers `safe` and `file`. It doesn't produce the other errors
  (disk, timeout, certificate, crash, shutdown and so on), but since the filter is ignored,
  every `error` value is recorded with `search` and `erase`. The other 22 `danger` values need
  Safe Browsing, an enterprise scan, a policy or a user's choice. They stay in
  `untested-options.json`, and find nothing in the replica because no download there has them.
  `danger: 'safe'` finding nothing is recorded in Chrome for Testing, without a Safe Browsing
  verdict. Chrome with Safe Browsing could differ.
- **Other download details:** `estimatedEndTime` depends on network speed, and the replica leaves
  it out. A download that fails without a response gets its MIME type from its name. Only `.txt`
  is recorded; the replica also knows `.html`, `.htm` and `.json`, and uses `''` for the rest. Whether a failed
  download fires `onDeterminingFilename` isn't recorded (a listener changes the names Chrome
  picks), and the replica doesn't fire it. Accepting a dangerous download needs Chrome's
  prompt, so `acceptDanger` on one fails with an error.
- **Many failed downloads crash the recorder's worker:** starting 60 or more downloads back to
  back that answer 403 crashed the extension's service worker in Chrome, while 60 started
  one at a time with a wait between them didn't, and neither did 1002 successful ones. The cause
  isn't known. `downloads/query-limit` uses successful downloads, and the other cases wait
  after each one.
- **Contexts `runtime.getContexts` doesn't list in the replica:** a `DEVELOPER_TOOLS` context
  needs a `devtools_page` and an open DevTools window, which the recorder doesn't have, so
  that filter value is only recorded finding nothing. A popup is recorded only as opened by
  `action.openPopup()`: one opened with `replica.user.clickAction()` isn't listed. In Chrome
  a popup also closes when it loses focus; in the replica it stays until its window closes.
  Pages in iframes, the options page and incognito contexts aren't recorded either
  (`runtime/get-contexts-filters`).
- **Content scripts** run in frame 0 only, and the replica has no DOM: the script's logic
  runs, but `document` is whatever your test environment provides (e.g. jsdom).

## Behaviors

<!-- BEGIN BEHAVIORS (tools/spec-sync.ts) -->

### action

18 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `action.disable` | verified | action/badge-title-popup, action/disable-tab |  |
| `action.enable` | verified | action/badge-title-popup, action/disable-tab |  |
| `action.getBadgeBackgroundColor` | verified | action/badge-title-popup, action/disable-tab, action/icon-path |  |
| `action.getBadgeText` | verified | action/badge-title-popup, action/disable-tab, declarativeNetRequest/feedback |  |
| `action.getBadgeTextColor` | verified | action/badge-title-popup, action/disable-tab |  |
| `action.getPopup` | verified | action/badge-title-popup, action/disable-tab |  |
| `action.getTitle` | verified | action/badge-title-popup, action/disable-tab |  |
| `action.getUserSettings` | verified | action/badge-title-popup, action/user-settings |  |
| `action.isEnabled` | verified | action/badge-title-popup, action/disable-tab |  |
| `action.onClicked` | verified | commands/press |  |
| `action.onUserSettingsChanged` | verified | action/user-settings |  |
| `action.openPopup` | verified | action/icon-popup, action/open-popup-window, runtime/get-contexts-filters, runtime/get-views |  |
| `action.setBadgeBackgroundColor` | verified | action/badge-title-popup, action/disable-tab, action/icon-path |  |
| `action.setBadgeText` | verified | action/badge-title-popup, action/disable-tab |  |
| `action.setBadgeTextColor` | verified | action/badge-title-popup, action/disable-tab |  |
| `action.setIcon` | verified | action/icon-path, action/icon-popup, runtime/array-as-object-choices |  |
| `action.setPopup` | verified | action/badge-title-popup, action/disable-tab, action/icon-popup, action/open-popup-window, runtime/get-contexts-filters, runtime/get-views |  |
| `action.setTitle` | verified | action/badge-title-popup, action/disable-tab |  |

### alarms

6 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `alarms.clear` | verified | alarms/create-get-clear, alarms/fire, alarms/name-in-info, alarms/validation |  |
| `alarms.clearAll` | verified | alarms/create-get-clear, alarms/name-in-info, alarms/validation, worker/restart-state |  |
| `alarms.create` | verified | alarms/create-get-clear, alarms/fire, alarms/name-in-info, alarms/validation, runtime/array-as-object, runtime/non-finite-numbers, worker/restart-state |  |
| `alarms.get` | verified | alarms/create-get-clear, alarms/fire, alarms/name-in-info, alarms/validation, worker/restart-state |  |
| `alarms.getAll` | verified | alarms/create-get-clear, alarms/fire, runtime/array-as-object, runtime/disable-enable, runtime/non-finite-numbers, runtime/reload, runtime/startup, runtime/update-available, runtime/update-on-restart, runtime/update-on-stop |  |
| `alarms.onAlarm` | verified | alarms/fire |  |

### bookmarks

16 verified · 0 unverified · 2 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `bookmarks.create` | verified | bookmarks/tree |  |
| `bookmarks.get` | verified | bookmarks/tree |  |
| `bookmarks.getChildren` | verified | bookmarks/tree |  |
| `bookmarks.getRecent` | verified | bookmarks/tree |  |
| `bookmarks.getSubTree` | verified | bookmarks/tree |  |
| `bookmarks.getTree` | verified | bookmarks/tree |  |
| `bookmarks.move` | verified | bookmarks/tree |  |
| `bookmarks.onChanged` | verified | bookmarks/tree |  |
| `bookmarks.onChildrenReordered` | verified | bookmarks/sort | Fires when the user sorts a folder in the bookmark manager. |
| `bookmarks.onCreated` | verified | bookmarks/tree |  |
| `bookmarks.onImportBegan` | unsupported | — | Fires during a bookmark import the user starts from a file dialog. |
| `bookmarks.onImportEnded` | unsupported | — | Fires during a bookmark import the user starts from a file dialog. |
| `bookmarks.onMoved` | verified | bookmarks/tree |  |
| `bookmarks.onRemoved` | verified | bookmarks/tree |  |
| `bookmarks.remove` | verified | bookmarks/tree |  |
| `bookmarks.removeTree` | verified | bookmarks/tree |  |
| `bookmarks.search` | verified | bookmarks/search-query, bookmarks/tree, runtime/array-as-object |  |
| `bookmarks.update` | verified | bookmarks/tree |  |

### browsingData

16 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `browsingData.remove` | verified | browsingData/basics, browsingData/filters-each, browsingData/filters-effects | Removes cookies, history and downloads; other types succeed with nothing to remove. An origin covers its site (registrable domain, from the Public Suffix List with its private section). |
| `browsingData.removeAppcache` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removeCache` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removeCacheStorage` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removeCookies` | verified | browsingData/basics, browsingData/filters-each, browsingData/filters-effects, browsingData/public-suffix | Only with `originTypes.unprotectedWeb` (the default). Each cookie: `onChanged` with `cause: "explicit"`, in creation order. |
| `browsingData.removeDownloads` | verified | browsingData/basics, browsingData/filters-each, browsingData/filters-effects | Erases downloads started since `since` (`downloads.onErased`), whatever `originTypes` say. |
| `browsingData.removeFileSystems` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removeFormData` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removeHistory` | verified | browsingData/basics, browsingData/filters-each, browsingData/filters-effects | Ignores `originTypes`. `since` 0: `onVisitRemoved {allHistory: true}`; otherwise the URLs left without visits, and no event if none. |
| `browsingData.removeIndexedDB` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removeLocalStorage` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removePasswords` | verified | browsingData/basics, browsingData/filters-each | Refused: "Requested data type is deprecated." |
| `browsingData.removePluginData` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removeServiceWorkers` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.removeWebSQL` | verified | browsingData/basics, browsingData/filters-each | The replica holds no such data: succeeds and removes nothing. |
| `browsingData.settings` | verified | browsingData/basics | The Clear browsing data dialog's defaults: the last hour, form data, passwords and plugin data off. |

### commands

2 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `commands.getAll` | verified | commands/get-all |  |
| `commands.onCommand` | verified | commands/press | Fired by `replica.user.pressCommand`. |

### contentSettings

64 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `contentSettings.automaticDownloads.clear` | verified | contentSettings/each-type |  |
| `contentSettings.automaticDownloads.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.automaticDownloads.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.automaticDownloads.set` | verified | contentSettings/each-type |  |
| `contentSettings.autoVerify.clear` | verified | contentSettings/each-type |  |
| `contentSettings.autoVerify.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.autoVerify.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.autoVerify.set` | verified | contentSettings/each-type | Only `<all_urls>`: a site pattern fails. |
| `contentSettings.camera.clear` | verified | contentSettings/each-type |  |
| `contentSettings.camera.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.camera.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.camera.set` | verified | contentSettings/each-type |  |
| `contentSettings.clipboard.clear` | verified | contentSettings/each-type |  |
| `contentSettings.clipboard.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.clipboard.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.clipboard.set` | verified | contentSettings/each-type |  |
| `contentSettings.cookies.clear` | verified | contentSettings/each-type |  |
| `contentSettings.cookies.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.cookies.getResourceIdentifiers` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.cookies.set` | verified | contentSettings/basics, contentSettings/each-type | The only type that takes a `secondaryPattern`; `session_only` is cookies-only. |
| `contentSettings.fullscreen.clear` | verified | contentSettings/each-type |  |
| `contentSettings.fullscreen.get` | verified | contentSettings/basics, contentSettings/each-type | Deprecated type: answers undefined. |
| `contentSettings.fullscreen.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.fullscreen.set` | verified | contentSettings/basics, contentSettings/each-type | Deprecated type: accepts any value and keeps nothing. |
| `contentSettings.images.clear` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.images.get` | verified | contentSettings/basics, contentSettings/each-type, contentSettings/patterns |  |
| `contentSettings.images.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.images.set` | verified | contentSettings/basics, contentSettings/each-type, contentSettings/patterns |  |
| `contentSettings.javascript.clear` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.javascript.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.javascript.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.javascript.set` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.location.clear` | verified | contentSettings/each-type |  |
| `contentSettings.location.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.location.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.location.set` | verified | contentSettings/each-type |  |
| `contentSettings.microphone.clear` | verified | contentSettings/each-type |  |
| `contentSettings.microphone.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.microphone.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.microphone.set` | verified | contentSettings/each-type |  |
| `contentSettings.mouselock.clear` | verified | contentSettings/each-type |  |
| `contentSettings.mouselock.get` | verified | contentSettings/basics, contentSettings/each-type | Deprecated type: answers undefined. |
| `contentSettings.mouselock.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.mouselock.set` | verified | contentSettings/each-type | Deprecated type: accepts any value and keeps nothing. |
| `contentSettings.notifications.clear` | verified | contentSettings/each-type |  |
| `contentSettings.notifications.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.notifications.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.notifications.set` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.plugins.clear` | verified | contentSettings/each-type |  |
| `contentSettings.plugins.get` | verified | contentSettings/basics, contentSettings/each-type | Deprecated type: answers undefined. |
| `contentSettings.plugins.getResourceIdentifiers` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.plugins.set` | verified | contentSettings/basics, contentSettings/each-type | Deprecated type: accepts any value and keeps nothing. |
| `contentSettings.popups.clear` | verified | contentSettings/each-type |  |
| `contentSettings.popups.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.popups.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.popups.set` | verified | contentSettings/each-type |  |
| `contentSettings.sound.clear` | verified | contentSettings/each-type |  |
| `contentSettings.sound.get` | verified | contentSettings/basics, contentSettings/each-type |  |
| `contentSettings.sound.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.sound.set` | verified | contentSettings/each-type |  |
| `contentSettings.unsandboxedPlugins.clear` | verified | contentSettings/each-type |  |
| `contentSettings.unsandboxedPlugins.get` | verified | contentSettings/basics, contentSettings/each-type | Deprecated type: answers undefined. |
| `contentSettings.unsandboxedPlugins.getResourceIdentifiers` | verified | contentSettings/each-type |  |
| `contentSettings.unsandboxedPlugins.set` | verified | contentSettings/each-type | Deprecated type: accepts any value and keeps nothing. |

### contextMenus

5 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `contextMenus.create` | verified | contextMenus/click, contextMenus/contexts, contextMenus/items, contextMenus/link, contextMenus/patterns, contextMenus/radio, contextMenus/radio-moves, contextMenus/radio-runs, contextMenus/shown, contextMenus/targets-frame, contextMenus/targets-media, contextMenus/targets-page, contextMenus/targets-ui, contextMenus/update-parent, contextMenus/update-type |  |
| `contextMenus.onClicked` | verified | contextMenus/click, contextMenus/link, contextMenus/radio, contextMenus/radio-moves, contextMenus/radio-runs, contextMenus/shown, contextMenus/targets-frame, contextMenus/targets-media, contextMenus/targets-page, contextMenus/targets-ui, contextMenus/update-parent, contextMenus/update-type | Fired by `replica.user.clickMenuItem`. |
| `contextMenus.remove` | verified | contextMenus/contexts, contextMenus/items, contextMenus/link, contextMenus/patterns, contextMenus/radio, contextMenus/radio-runs, contextMenus/shown, contextMenus/targets-frame, contextMenus/targets-media, contextMenus/targets-page, contextMenus/targets-ui, contextMenus/update-parent |  |
| `contextMenus.removeAll` | verified | contextMenus/contexts, contextMenus/items, contextMenus/patterns |  |
| `contextMenus.update` | verified | contextMenus/contexts, contextMenus/items, contextMenus/link, contextMenus/patterns, contextMenus/radio, contextMenus/radio-moves, contextMenus/radio-runs, contextMenus/shown, contextMenus/update-parent, contextMenus/update-type |  |

### cookies

7 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `cookies.get` | verified | cookies/basics, cookies/partitioned, cookies/same-site, cookies/store-id |  |
| `cookies.getAll` | verified | cookies/basics, cookies/get-all-filters, cookies/partitioned, cookies/same-site, cookies/store-id, runtime/array-as-object, runtime/non-finite-numbers |  |
| `cookies.getAllCookieStores` | verified | cookies/basics, cookies/store-id |  |
| `cookies.getPartitionKey` | verified | cookies/partition-key, cookies/public-suffix | Needs a frame with a partitioned (CHIPS) context; the fake has no frames. |
| `cookies.onChanged` | verified | browsingData/basics, cookies/basics, cookies/partitioned, cookies/same-site, cookies/store-id |  |
| `cookies.remove` | verified | cookies/basics, cookies/partitioned, cookies/store-id |  |
| `cookies.set` | verified | cookies/basics, cookies/partitioned, cookies/public-suffix, cookies/same-site, cookies/store-id, runtime/non-finite-numbers |  |

### declarativeNetRequest

14 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `declarativeNetRequest.getAvailableStaticRuleCount` | verified | declarativeNetRequest/rules, declarativeNetRequest/static |  |
| `declarativeNetRequest.getDisabledRuleIds` | verified | declarativeNetRequest/static |  |
| `declarativeNetRequest.getDynamicRules` | verified | declarativeNetRequest/actions, declarativeNetRequest/get-rules-filter, declarativeNetRequest/rules |  |
| `declarativeNetRequest.getEnabledRulesets` | verified | declarativeNetRequest/rules, declarativeNetRequest/static |  |
| `declarativeNetRequest.getMatchedRules` | verified | declarativeNetRequest/feedback |  |
| `declarativeNetRequest.getSessionRules` | verified | declarativeNetRequest/actions, declarativeNetRequest/get-rules-filter, declarativeNetRequest/priority, declarativeNetRequest/rules, declarativeNetRequest/validation, runtime/disable-enable, runtime/reload, runtime/startup, runtime/update-available, runtime/update-on-restart, runtime/update-on-stop |  |
| `declarativeNetRequest.isRegexSupported` | verified | declarativeNetRequest/regex, declarativeNetRequest/rules |  |
| `declarativeNetRequest.onRuleMatchedDebug` | verified | declarativeNetRequest/feedback |  |
| `declarativeNetRequest.setExtensionActionOptions` | verified | declarativeNetRequest/feedback |  |
| `declarativeNetRequest.testMatchOutcome` | verified | declarativeNetRequest/actions, declarativeNetRequest/conditions, declarativeNetRequest/conditions-dynamic, declarativeNetRequest/priority, declarativeNetRequest/regex, declarativeNetRequest/rules, declarativeNetRequest/static, declarativeNetRequest/types-methods, runtime/array-as-object |  |
| `declarativeNetRequest.updateDynamicRules` | verified | declarativeNetRequest/actions, declarativeNetRequest/conditions-dynamic, declarativeNetRequest/get-rules-filter, declarativeNetRequest/priority, declarativeNetRequest/redirects-dynamic, declarativeNetRequest/rules, declarativeNetRequest/types-methods, declarativeNetRequest/validation |  |
| `declarativeNetRequest.updateEnabledRulesets` | verified | declarativeNetRequest/static |  |
| `declarativeNetRequest.updateSessionRules` | verified | declarativeNetRequest/actions, declarativeNetRequest/conditions, declarativeNetRequest/feedback, declarativeNetRequest/get-rules-filter, declarativeNetRequest/priority, declarativeNetRequest/redirects, declarativeNetRequest/regex, declarativeNetRequest/rules, declarativeNetRequest/types-methods, declarativeNetRequest/validation, runtime/array-as-object |  |
| `declarativeNetRequest.updateStaticRules` | verified | declarativeNetRequest/static |  |

### downloads

18 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `downloads.acceptDanger` | verified | downloads/extras | Needs a dangerous download and a user prompt. |
| `downloads.cancel` | verified | downloads/basics |  |
| `downloads.download` | verified | downloads/basics, downloads/download-options, downloads/extras |  |
| `downloads.erase` | verified | downloads/basics |  |
| `downloads.getFileIcon` | verified | downloads/extras | Returns an OS icon image. |
| `downloads.onChanged` | verified | downloads/basics |  |
| `downloads.onCreated` | verified | downloads/basics |  |
| `downloads.onDeterminingFilename` | verified | downloads/extras | Not recorded yet. |
| `downloads.onErased` | verified | browsingData/basics, downloads/basics, downloads/extras |  |
| `downloads.open` | verified | downloads/extras | Opens the file in the OS (needs a user gesture). |
| `downloads.pause` | verified | downloads/basics |  |
| `downloads.removeFile` | verified | downloads/basics, downloads/extras |  |
| `downloads.resume` | verified | downloads/basics |  |
| `downloads.search` | verified | downloads/basics |  |
| `downloads.setShelfEnabled` | verified | downloads/extras | Deprecated; the download shelf is gone. |
| `downloads.setUiOptions` | verified | downloads/extras | Changes browser UI; not recorded yet. |
| `downloads.show` | verified | downloads/show | Opens the OS file manager. |
| `downloads.showDefaultFolder` | verified | downloads/show | Opens the OS file manager. |

### extension

5 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `extension.getBackgroundPage` | verified | runtime/page-only |  |
| `extension.getViews` | verified | runtime/get-views, runtime/page-only |  |
| `extension.isAllowedFileSchemeAccess` | verified | runtime/extension |  |
| `extension.isAllowedIncognitoAccess` | verified | runtime/extension |  |
| `extension.setUpdateUrlData` | verified | runtime/extension |  |

### history

8 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `history.addUrl` | verified | history/basics |  |
| `history.deleteAll` | verified | history/basics |  |
| `history.deleteRange` | verified | history/basics, runtime/non-finite-numbers |  |
| `history.deleteUrl` | verified | history/basics |  |
| `history.getVisits` | verified | history/basics |  |
| `history.onVisited` | verified | history/basics |  |
| `history.onVisitRemoved` | verified | history/basics |  |
| `history.search` | verified | history/basics, history/search-end-time |  |

### i18n

3 verified · 0 unverified · 1 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `i18n.detectLanguage` | unsupported | — | Runs Chrome's language-detection model on the text; the replica can't reproduce the model's answers. |
| `i18n.getAcceptLanguages` | verified | i18n/messages |  |
| `i18n.getMessage` | verified | i18n/escape-lt, i18n/messages |  |
| `i18n.getUILanguage` | verified | i18n/messages |  |

### identity

7 verified · 0 unverified · 1 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `identity.clearAllCachedAuthTokens` | verified | identity/basics |  |
| `identity.getAccounts` | verified | identity/accounts | Needs signed-in accounts (and is behind a flag). |
| `identity.getAuthToken` | verified | identity/basics |  |
| `identity.getProfileUserInfo` | verified | identity/basics, identity/profile-status |  |
| `identity.getRedirectURL` | verified | identity/basics |  |
| `identity.launchWebAuthFlow` | verified | identity/basics |  |
| `identity.onSignInChanged` | unsupported | — | Needs a user signing in to Chrome. |
| `identity.removeCachedAuthToken` | verified | identity/basics |  |

### idle

3 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `idle.onStateChanged` | verified | idle/goes-idle | Fired by `replica.user.setIdleState`; Chrome needs a real idle user. |
| `idle.queryState` | verified | idle/basics, idle/goes-idle |  |
| `idle.setDetectionInterval` | verified | idle/basics, idle/goes-idle |  |

### management

12 verified · 0 unverified · 4 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `management.createAppShortcut` | verified | management/others | Needs a user gesture; the recorder's extensions aren't apps, so it fails with "is not an App". |
| `management.generateAppForLink` | unsupported | — | Creates a web app; not recorded. |
| `management.get` | verified | management/others |  |
| `management.getAll` | verified | management/others | Enabled extensions by ID, then disabled ones by ID. Recorded: ID order with all enabled; the disabled-last part is Chromium's code, not a measurement. Other extensions come from `ReplicaOptions.extensions`. |
| `management.getPermissionWarningsById` | verified | management/others, management/self |  |
| `management.getPermissionWarningsByManifest` | verified | management/permission-warnings, management/self-minimal |  |
| `management.getSelf` | verified | management/self, management/self-minimal |  |
| `management.launchApp` | verified | management/others | Only for apps; extensions fail with "is not an App". |
| `management.onDisabled` | verified | management/others |  |
| `management.onEnabled` | verified | management/others |  |
| `management.onInstalled` | unsupported | — | Needs another extension installed during the case. |
| `management.onUninstalled` | unsupported | — | Needs another extension uninstalled during the case. |
| `management.setEnabled` | verified | management/others | Enables or disables another extension. Disabling itself is not recorded (it would end the case) and throws UnsupportedError. |
| `management.setLaunchType` | verified | management/others | Needs a user gesture; extensions fail with "is not an App". |
| `management.uninstall` | verified | management/others | Only the missing-ID error is recorded; uninstalling an installed extension throws UnsupportedError. |
| `management.uninstallSelf` | unsupported | — | Uninstalls the recorder; not recorded. |

### notifications

9 verified · 0 unverified · 1 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `notifications.clear` | verified | notifications/click, notifications/lifecycle, notifications/settings |  |
| `notifications.create` | verified | notifications/bitmaps, notifications/click, notifications/image-urls, notifications/lifecycle, notifications/priority, notifications/settings, notifications/update-fields |  |
| `notifications.getAll` | verified | notifications/bitmaps, notifications/click, notifications/image-urls, notifications/lifecycle, notifications/priority, notifications/settings, notifications/update-fields |  |
| `notifications.getPermissionLevel` | verified | notifications/lifecycle, notifications/settings |  |
| `notifications.onButtonClicked` | verified | notifications/click |  |
| `notifications.onClicked` | verified | notifications/click |  |
| `notifications.onClosed` | verified | notifications/bitmaps, notifications/click, notifications/image-urls, notifications/lifecycle, notifications/priority, notifications/settings, notifications/update-fields |  |
| `notifications.onPermissionLevelChanged` | verified | notifications/settings | Fires when the user changes the extension's notification permission in Chrome's settings. |
| `notifications.onShowSettings` | unsupported | — | Chrome doesn't fire it: the popup's gear opens inline settings instead (notifications/settings records that path). |
| `notifications.update` | verified | notifications/bitmaps, notifications/image-urls, notifications/lifecycle, notifications/priority, notifications/update-fields |  |

### offscreen

3 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `offscreen.closeDocument` | verified | offscreen/document, offscreen/reasons, runtime/get-contexts-filters |  |
| `offscreen.createDocument` | verified | offscreen/document, offscreen/reasons, runtime/get-contexts-filters |  |
| `offscreen.hasDocument` | verified | offscreen/document |  |

### omnibox

6 verified · 0 unverified · 2 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `omnibox.onActionExecuted` | unsupported | — | Fires for a suggestion's action buttons; not recorded. |
| `omnibox.onDeleteSuggestion` | verified | omnibox/input | Shift+Delete on a selected `deletable` suggestion; the text is its description without markup (`replica.user.omnibox.key`). |
| `omnibox.onInputCancelled` | verified | omnibox/edges, omnibox/input | Escape (the text and keyword mode stay; typing on starts a new session), Down, Backspace out of keyword mode, and Enter, which fires it just before `onInputEntered`. |
| `omnibox.onInputChanged` | verified | omnibox/edges, omnibox/input | Each edit after "keyword ". The `suggest` callback answers only that keystroke: the next one drops its suggestions, a stale callback is ignored, and a list with invalid XML is ignored. |
| `omnibox.onInputEntered` | verified | omnibox/edges, omnibox/input | Enter: `currentTab`; Alt+Enter: `newForegroundTab`. After Down, the suggestion's `content`, or the typed text if there is none. Nothing on "keyword " alone. Enter takes focus away from the address bar. |
| `omnibox.onInputStarted` | verified | omnibox/edges, omnibox/input | With the first character after "keyword " (the keyword and space alone fire nothing), just before the first `onInputChanged`. |
| `omnibox.sendSuggestions` | unsupported | — | The internal call behind `onInputChanged`'s `suggest` callback. |
| `omnibox.setDefaultSuggestion` | verified | omnibox/default-suggestion, omnibox/input | The description must be well-formed XML (a bare `&` or an unclosed element fails, with libxml2's message). |

### permissions

8 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `permissions.addHostAccessRequest` | verified | permissions/host-access, permissions/host-access-minimal, permissions/host-access-requests |  |
| `permissions.contains` | verified | permissions/basics, permissions/request-gesture, permissions/user-grant, runtime/array-as-object |  |
| `permissions.getAll` | verified | permissions/basics, permissions/request-gesture, permissions/user-grant |  |
| `permissions.onAdded` | verified | permissions/request-gesture, permissions/user-grant |  |
| `permissions.onRemoved` | verified | permissions/request-gesture, permissions/user-grant |  |
| `permissions.remove` | verified | permissions/basics, permissions/request-gesture, permissions/user-grant |  |
| `permissions.removeHostAccessRequest` | verified | permissions/host-access, permissions/host-access-minimal, permissions/host-access-requests |  |
| `permissions.request` | verified | permissions/basics |  |

### privacy

80 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `privacy.network.networkPredictionEnabled.clear` | verified | privacy/basics |  |
| `privacy.network.networkPredictionEnabled.get` | verified | privacy/basics |  |
| `privacy.network.networkPredictionEnabled.onChange` | verified | privacy/basics |  |
| `privacy.network.networkPredictionEnabled.set` | verified | privacy/basics |  |
| `privacy.network.webRTCIPHandlingPolicy.clear` | verified | privacy/basics |  |
| `privacy.network.webRTCIPHandlingPolicy.get` | verified | privacy/basics |  |
| `privacy.network.webRTCIPHandlingPolicy.onChange` | verified | privacy/basics |  |
| `privacy.network.webRTCIPHandlingPolicy.set` | verified | privacy/basics |  |
| `privacy.services.alternateErrorPagesEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.alternateErrorPagesEnabled.get` | verified | privacy/basics |  |
| `privacy.services.alternateErrorPagesEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.alternateErrorPagesEnabled.set` | verified | privacy/basics |  |
| `privacy.services.autofillAddressEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.autofillAddressEnabled.get` | verified | privacy/basics |  |
| `privacy.services.autofillAddressEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.autofillAddressEnabled.set` | verified | privacy/basics |  |
| `privacy.services.autofillCreditCardEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.autofillCreditCardEnabled.get` | verified | privacy/basics |  |
| `privacy.services.autofillCreditCardEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.autofillCreditCardEnabled.set` | verified | privacy/basics |  |
| `privacy.services.autofillEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.autofillEnabled.get` | verified | privacy/basics |  |
| `privacy.services.autofillEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.autofillEnabled.set` | verified | privacy/basics | Also sets `autofillCreditCardEnabled` and `autofillAddressEnabled` (their `onChange` first); `clear` releases only `autofillEnabled`. |
| `privacy.services.autofillSettings.clear` | verified | privacy/basics |  |
| `privacy.services.autofillSettings.get` | verified | privacy/basics |  |
| `privacy.services.autofillSettings.onChange` | verified | privacy/basics |  |
| `privacy.services.autofillSettings.set` | verified | privacy/basics |  |
| `privacy.services.passwordSavingEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.passwordSavingEnabled.get` | verified | privacy/basics |  |
| `privacy.services.passwordSavingEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.passwordSavingEnabled.set` | verified | privacy/basics |  |
| `privacy.services.safeBrowsingEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.safeBrowsingEnabled.get` | verified | privacy/basics |  |
| `privacy.services.safeBrowsingEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.safeBrowsingEnabled.set` | verified | privacy/basics |  |
| `privacy.services.safeBrowsingExtendedReportingEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.safeBrowsingExtendedReportingEnabled.get` | verified | privacy/basics |  |
| `privacy.services.safeBrowsingExtendedReportingEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.safeBrowsingExtendedReportingEnabled.set` | verified | privacy/basics |  |
| `privacy.services.searchSuggestEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.searchSuggestEnabled.get` | verified | privacy/basics |  |
| `privacy.services.searchSuggestEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.searchSuggestEnabled.set` | verified | privacy/basics |  |
| `privacy.services.spellingServiceEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.spellingServiceEnabled.get` | verified | privacy/basics |  |
| `privacy.services.spellingServiceEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.spellingServiceEnabled.set` | verified | privacy/basics |  |
| `privacy.services.translationServiceEnabled.clear` | verified | privacy/basics |  |
| `privacy.services.translationServiceEnabled.get` | verified | privacy/basics |  |
| `privacy.services.translationServiceEnabled.onChange` | verified | privacy/basics |  |
| `privacy.services.translationServiceEnabled.set` | verified | privacy/basics |  |
| `privacy.websites.adMeasurementEnabled.clear` | verified | privacy/basics |  |
| `privacy.websites.adMeasurementEnabled.get` | verified | privacy/basics |  |
| `privacy.websites.adMeasurementEnabled.onChange` | verified | privacy/basics |  |
| `privacy.websites.adMeasurementEnabled.set` | verified | privacy/basics | Privacy Sandbox: `true` fails ("Extensions aren’t allowed to enable Privacy Sandbox APIs."); `false` takes control. |
| `privacy.websites.doNotTrackEnabled.clear` | verified | privacy/basics |  |
| `privacy.websites.doNotTrackEnabled.get` | verified | privacy/basics |  |
| `privacy.websites.doNotTrackEnabled.onChange` | verified | privacy/basics |  |
| `privacy.websites.doNotTrackEnabled.set` | verified | privacy/basics |  |
| `privacy.websites.fledgeEnabled.clear` | verified | privacy/basics |  |
| `privacy.websites.fledgeEnabled.get` | verified | privacy/basics |  |
| `privacy.websites.fledgeEnabled.onChange` | verified | privacy/basics |  |
| `privacy.websites.fledgeEnabled.set` | verified | privacy/basics | Privacy Sandbox: `true` fails ("Extensions aren’t allowed to enable Privacy Sandbox APIs."); `false` takes control. |
| `privacy.websites.hyperlinkAuditingEnabled.clear` | verified | privacy/basics |  |
| `privacy.websites.hyperlinkAuditingEnabled.get` | verified | privacy/basics |  |
| `privacy.websites.hyperlinkAuditingEnabled.onChange` | verified | privacy/basics |  |
| `privacy.websites.hyperlinkAuditingEnabled.set` | verified | privacy/basics |  |
| `privacy.websites.referrersEnabled.clear` | verified | privacy/basics |  |
| `privacy.websites.referrersEnabled.get` | verified | privacy/basics |  |
| `privacy.websites.referrersEnabled.onChange` | verified | privacy/basics |  |
| `privacy.websites.referrersEnabled.set` | verified | privacy/basics |  |
| `privacy.websites.thirdPartyCookiesAllowed.clear` | verified | privacy/basics |  |
| `privacy.websites.thirdPartyCookiesAllowed.get` | verified | privacy/basics |  |
| `privacy.websites.thirdPartyCookiesAllowed.onChange` | verified | privacy/basics |  |
| `privacy.websites.thirdPartyCookiesAllowed.set` | verified | privacy/basics |  |
| `privacy.websites.topicsEnabled.clear` | verified | privacy/basics |  |
| `privacy.websites.topicsEnabled.get` | verified | privacy/basics |  |
| `privacy.websites.topicsEnabled.onChange` | verified | privacy/basics |  |
| `privacy.websites.topicsEnabled.set` | verified | privacy/basics | Privacy Sandbox: `true` fails ("Extensions aren’t allowed to enable Privacy Sandbox APIs."); `false` takes control. |

### readingList

7 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `readingList.addEntry` | verified | readingList/basics | http(s) URLs only. With `hasBeenRead: true`: `onEntryAdded` (unread), then `onEntryUpdated`. |
| `readingList.onEntryAdded` | verified | readingList/basics |  |
| `readingList.onEntryRemoved` | verified | readingList/basics |  |
| `readingList.onEntryUpdated` | verified | readingList/basics |  |
| `readingList.query` | verified | readingList/basics | Sorted by URL string. `url` matches the normalized URL exactly; `title` is case-sensitive. |
| `readingList.removeEntry` | verified | readingList/basics |  |
| `readingList.updateEntry` | verified | readingList/basics | Read state bumps `lastUpdateTime`; a title doesn't. No change: no event. |

### runtime

32 verified · 0 unverified · 6 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `runtime.connect` | verified | ports/connect-options, ports/content-script, ports/no-receiver, ports/page-to-worker, ports/worker-to-page |  |
| `runtime.connectNative` | verified | runtime/misc |  |
| `runtime.getBackgroundPage` | verified | runtime/page-only |  |
| `runtime.getContexts` | verified | runtime/get-contexts-filters, runtime/misc |  |
| `runtime.getManifest` | verified | runtime/manifest |  |
| `runtime.getPackageDirectoryEntry` | verified | runtime/page-only |  |
| `runtime.getPlatformInfo` | verified | runtime/manifest |  |
| `runtime.getURL` | verified | notifications/image-urls, runtime/manifest, sessions/changed-on-window-close, tabs/validation |  |
| `runtime.getVersion` | verified | runtime/misc |  |
| `runtime.markListenerRegistrationComplete` | unsupported | — | New in Chrome 159 (`runtime/namespaces`): present, not modeled. |
| `runtime.onBrowserUpdateAvailable` | unsupported | — | Deprecated; fires when a Chrome update is pending. |
| `runtime.onConnect` | verified | content/document-id, ports/content-script, ports/page-to-worker, ports/worker-to-page |  |
| `runtime.onConnectExternal` | verified | runtime/external |  |
| `runtime.onConnectNative` | unsupported | — | Fires when a native application connects to the extension (ChromeOS). |
| `runtime.onEnabled` | verified | runtime/disable-enable |  |
| `runtime.onExtensionLoaded` | verified | runtime/disable-enable | An enable gives `{previousVersion, reason: 'enable'}` (since Chrome 158), with the unchanged version as `previousVersion`. |
| `runtime.onInstalled` | verified | runtime/on-installed, runtime/startup, runtime/update-available |  |
| `runtime.onMessage` | verified | content/document-id, content/send-message, offscreen/document, runtime/messaging, scripting/registered, worker/pending-response |  |
| `runtime.onMessageExternal` | verified | runtime/external |  |
| `runtime.onRestartRequired` | unsupported | — | ChromeOS kiosk apps only. |
| `runtime.onStartup` | verified | runtime/startup, runtime/update-on-restart |  |
| `runtime.onSuspend` | unsupported | — | Never fired in Chrome 159 when an idle worker stopped (an experiment: see Known limits). The replica never fires it. |
| `runtime.onSuspendCanceled` | unsupported | — | See runtime.onSuspend. |
| `runtime.onUpdateAvailable` | verified | runtime/update-available, runtime/update-on-restart, runtime/update-on-stop |  |
| `runtime.onUserScriptConnect` | verified | userScripts/execute |  |
| `runtime.onUserScriptMessage` | verified | userScripts/execute, userScripts/navigation, userScripts/update-injects |  |
| `runtime.openOptionsPage` | verified | runtime/misc |  |
| `runtime.Port.disconnect` | verified | content/document-id, ports/connect-options, ports/content-script, ports/page-to-worker, ports/worker-to-page |  |
| `runtime.Port.onDisconnect` | verified | content/document-id, ports/connect-options, ports/content-script, ports/no-receiver, ports/page-to-worker, ports/worker-to-page, runtime/misc, worker/open-port |  |
| `runtime.Port.onMessage` | verified | content/document-id, ports/connect-options, ports/content-script, ports/page-to-worker, ports/worker-to-page |  |
| `runtime.Port.postMessage` | verified | content/document-id, ports/connect-options, ports/content-script, ports/no-receiver, ports/page-to-worker, ports/worker-to-page |  |
| `runtime.reload` | verified | runtime/reload, runtime/update-available |  |
| `runtime.requestUpdateCheck` | verified | runtime/misc, runtime/reload, runtime/startup, runtime/update-available, runtime/update-on-restart, runtime/update-on-stop |  |
| `runtime.restart` | verified | runtime/misc |  |
| `runtime.restartAfterDelay` | verified | runtime/misc |  |
| `runtime.sendMessage` | verified | offscreen/document, ports/page-to-worker, runtime/messaging, runtime/send-message-no-receiver, runtime/send-message-options, worker/open-port, worker/pending-response |  |
| `runtime.sendNativeMessage` | verified | runtime/array-as-object-choices, runtime/misc |  |
| `runtime.setUninstallURL` | verified | runtime/misc |  |

### scripting

7 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `scripting.executeScript` | verified | scripting/execute, scripting/files, scripting/inject-immediately, scripting/targets |  |
| `scripting.getRegisteredContentScripts` | verified | runtime/array-as-object, scripting/register-options, scripting/registered, scripting/update-options, scripting/update-validates |  |
| `scripting.insertCSS` | verified | scripting/execute, scripting/targets |  |
| `scripting.registerContentScripts` | verified | runtime/array-as-object, scripting/register-injects, scripting/register-options, scripting/registered, scripting/update-options |  |
| `scripting.removeCSS` | verified | scripting/execute, scripting/targets |  |
| `scripting.unregisterContentScripts` | verified | scripting/register-injects, scripting/registered |  |
| `scripting.updateContentScripts` | verified | scripting/registered, scripting/update-options, scripting/update-validates |  |

### sessions

4 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `sessions.getDevices` | verified | sessions/get-devices, sessions/recently-closed |  |
| `sessions.getRecentlyClosed` | verified | sessions/recently-closed |  |
| `sessions.onChanged` | verified | sessions/changed-on-window-close, sessions/get-devices, sessions/recently-closed |  |
| `sessions.restore` | verified | sessions/recently-closed |  |

### sidePanel

9 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `sidePanel.close` | verified | runtime/get-contexts-filters, sidePanel/change-inactive-tab, sidePanel/close, sidePanel/close-tab, sidePanel/close-tab-and-window, sidePanel/open-close, sidePanel/open-tab, sidePanel/switch-tabs, sidePanel/switch-tabs-close, sidePanel/switch-tabs-close-window, sidePanel/switch-tabs-disabled | Not recorded yet. |
| `sidePanel.getLayout` | verified | sidePanel/options |  |
| `sidePanel.getOptions` | verified | sidePanel/options |  |
| `sidePanel.getPanelBehavior` | verified | sidePanel/options |  |
| `sidePanel.onClosed` | verified | sidePanel/change-inactive-tab, sidePanel/close-tab, sidePanel/close-tab-and-window, sidePanel/end-tab-over-window, sidePanel/open-close, sidePanel/open-tab, sidePanel/switch-tabs, sidePanel/switch-tabs-close, sidePanel/switch-tabs-close-window, sidePanel/switch-tabs-disabled, sidePanel/switch-tabs-end | Fires when the user closes the panel; open() itself needs a user gesture. |
| `sidePanel.onOpened` | verified | sidePanel/change-inactive-tab, sidePanel/close-tab, sidePanel/close-tab-and-window, sidePanel/end-tab-over-window, sidePanel/open-close, sidePanel/open-tab, sidePanel/switch-tabs, sidePanel/switch-tabs-close, sidePanel/switch-tabs-close-window, sidePanel/switch-tabs-disabled, sidePanel/switch-tabs-end | Fires when the panel opens; open() needs a user gesture. |
| `sidePanel.open` | verified | sidePanel/options |  |
| `sidePanel.setOptions` | verified | sidePanel/change-inactive-tab, sidePanel/close-tab, sidePanel/close-tab-and-window, sidePanel/end-tab-over-window, sidePanel/options, sidePanel/switch-tabs, sidePanel/switch-tabs-close, sidePanel/switch-tabs-close-window, sidePanel/switch-tabs-disabled, sidePanel/switch-tabs-end |  |
| `sidePanel.setPanelBehavior` | verified | sidePanel/options |  |

### storage

33 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `storage.local.clear` | verified | storage/areas, storage/on-changed, storage/remove-clear |  |
| `storage.local.get` | verified | runtime/array-as-object, runtime/array-as-object-choices, runtime/disable-enable, runtime/reload, runtime/startup, runtime/update-available, runtime/update-on-restart, runtime/update-on-stop, storage/areas, storage/edge-values, storage/get-keys, storage/remove-clear, storage/serialization, storage/set-get, tabs/validation, worker/pending-response, worker/restart-state |  |
| `storage.local.getBytesInUse` | verified | storage/areas, storage/bytes-in-use, storage/edge-values |  |
| `storage.local.getKeys` | verified | storage/areas, storage/get-keys |  |
| `storage.local.onChanged` | verified | storage/areas, storage/edge-values, storage/on-changed |  |
| `storage.local.remove` | verified | storage/areas, storage/on-changed, storage/remove-clear, tabs/validation |  |
| `storage.local.set` | verified | runtime/array-as-object, runtime/array-as-object-choices, storage/areas, storage/bytes-in-use, storage/edge-values, storage/get-keys, storage/on-changed, storage/remove-clear, storage/serialization, storage/set-get, tabs/validation, worker/restart-state |  |
| `storage.local.setAccessLevel` | verified | storage/areas, storage/edge-values |  |
| `storage.managed.clear` | verified | storage/areas |  |
| `storage.managed.get` | verified | storage/areas, storage/edge-values, storage/managed-policy |  |
| `storage.managed.getBytesInUse` | verified | storage/areas |  |
| `storage.managed.getKeys` | verified | storage/areas |  |
| `storage.managed.onChanged` | verified | storage/managed-policy |  |
| `storage.managed.remove` | verified | storage/areas |  |
| `storage.managed.set` | verified | storage/edge-values |  |
| `storage.managed.setAccessLevel` | verified | storage/areas |  |
| `storage.onChanged` | verified | storage/managed-policy, storage/on-changed |  |
| `storage.session.clear` | verified | storage/areas |  |
| `storage.session.get` | verified | runtime/disable-enable, runtime/reload, runtime/startup, runtime/update-available, runtime/update-on-restart, runtime/update-on-stop, storage/areas, worker/restart-state |  |
| `storage.session.getBytesInUse` | verified | storage/areas, storage/bytes-in-use, storage/session-bytes |  |
| `storage.session.getKeys` | verified | storage/areas, storage/edge-values |  |
| `storage.session.onChanged` | verified | storage/areas, storage/on-changed |  |
| `storage.session.remove` | verified | storage/areas |  |
| `storage.session.set` | verified | storage/areas, storage/bytes-in-use, storage/edge-values, storage/on-changed, storage/quota, worker/restart-state |  |
| `storage.session.setAccessLevel` | verified | storage/areas, storage/edge-values |  |
| `storage.sync.clear` | verified | storage/areas |  |
| `storage.sync.get` | verified | storage/areas |  |
| `storage.sync.getBytesInUse` | verified | storage/areas, storage/bytes-in-use, storage/quota |  |
| `storage.sync.getKeys` | verified | storage/areas |  |
| `storage.sync.onChanged` | verified | storage/areas |  |
| `storage.sync.remove` | verified | storage/areas |  |
| `storage.sync.set` | verified | storage/areas, storage/bytes-in-use, storage/quota |  |
| `storage.sync.setAccessLevel` | verified | storage/areas |  |

### tabGroups

8 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `tabGroups.get` | verified | tabGroups/basics, tabGroups/update-colors |  |
| `tabGroups.move` | verified | tabGroups/basics, tabGroups/move-window |  |
| `tabGroups.onCreated` | verified | tabGroups/basics, tabGroups/move-window, tabs/group-window |  |
| `tabGroups.onMoved` | verified | tabGroups/basics |  |
| `tabGroups.onRemoved` | verified | tabGroups/basics, tabGroups/move-window |  |
| `tabGroups.onUpdated` | verified | tabGroups/basics, tabGroups/move-window, tabGroups/update-colors, tabs/group-window |  |
| `tabGroups.query` | verified | tabGroups/basics, tabGroups/colors, tabGroups/move-window, tabGroups/query-colors, tabGroups/query-shared, tabGroups/update-colors, tabs/group-window |  |
| `tabGroups.update` | verified | tabGroups/basics, tabGroups/colors, tabGroups/move-window, tabGroups/query-colors, tabGroups/query-shared, tabGroups/update-colors |  |

### tabs

35 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `tabs.captureVisibleTab` | verified | runtime/non-finite-numbers, tabs/capture-language, tabs/capture-rect |  |
| `tabs.connect` | verified | content/document-id, ports/content-script, ports/no-receiver |  |
| `tabs.create` | verified | declarativeNetRequest/feedback, declarativeNetRequest/rules, generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, sessions/recently-closed, tabs/create, tabs/create-events, tabs/create-opener, tabs/create-split-with, tabs/default-urls, tabs/on-updated-load, tabs/pin-events, tabs/query-state, tabs/split, tabs/validation, webNavigation/events, webRequest/auth, webRequest/events |  |
| `tabs.createSplit` | verified | tabs/split |  |
| `tabs.detectLanguage` | verified | tabs/capture-language |  |
| `tabs.discard` | verified | tabs/discard-history-zoom |  |
| `tabs.duplicate` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/duplicate |  |
| `tabs.get` | verified | declarativeNetRequest/rules, tabs/default-urls, tabs/discard-history-zoom, tabs/get-errors, tabs/go-back-forward, tabs/no-tabs-permission, tabs/on-updated-load, tabs/update-opener, tabs/update-url, tabs/validation, webNavigation/events, webNavigation/page-script, webRequest/auth |  |
| `tabs.getCurrent` | verified | runtime/manifest |  |
| `tabs.getZoom` | verified | runtime/non-finite-numbers, tabs/discard-history-zoom, tabs/zoom-modes |  |
| `tabs.getZoomSettings` | verified | tabs/discard-history-zoom, tabs/zoom-modes |  |
| `tabs.goBack` | verified | tabs/discard-history-zoom, tabs/go-back-forward |  |
| `tabs.goForward` | verified | tabs/discard-history-zoom, tabs/go-back-forward |  |
| `tabs.group` | verified | tabGroups/basics, tabGroups/colors, tabGroups/move-window, tabGroups/query-colors, tabGroups/query-shared, tabGroups/update-colors, tabs/group-window |  |
| `tabs.highlight` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-6, tabs/highlight, tabs/highlight-update, tabs/validation |  |
| `tabs.move` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabs/move-errors, tabs/move-multiple, tabs/move-reindexes, tabs/move-to-window, tabs/pin-events, tabs/update-pinned, tabs/validation |  |
| `tabs.onActivated` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabGroups/move-window, tabs/create, tabs/create-events, tabs/create-split-with, tabs/duplicate, tabs/group-window, tabs/highlight, tabs/highlight-update, tabs/remove-active, tabs/remove-multiple, tabs/update-active, tabs/update-opener, tabs/update-selected, windows/create-incognito, windows/create-tab-id |  |
| `tabs.onAttached` | verified | generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabGroups/move-window, tabs/group-window, tabs/move-to-window, windows/create-tab-id |  |
| `tabs.onCreated` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, runtime/misc, tabs/create, tabs/create-events, tabs/create-split-with, tabs/duplicate, windows/create-incognito, windows/create-tab-id |  |
| `tabs.onDetached` | verified | generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabGroups/move-window, tabs/group-window, tabs/move-to-window, windows/create-tab-id |  |
| `tabs.onHighlighted` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabGroups/move-window, tabs/create, tabs/create-events, tabs/create-split-with, tabs/group-window, tabs/highlight, tabs/highlight-update, tabs/remove-active, tabs/update-active, tabs/update-selected, windows/create-tab-id |  |
| `tabs.onMoved` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, tabGroups/basics, tabs/group-window, tabs/move-multiple, tabs/move-reindexes, tabs/pin-events, tabs/update-pinned |  |
| `tabs.onRemoved` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, sessions/changed-on-window-close, tabs/remove-active, tabs/remove-last-closes-window, tabs/remove-multiple, tabs/remove-reindexes, windows/create-remove |  |
| `tabs.onReplaced` | verified | tabs/discard-history-zoom |  |
| `tabs.onUpdated` | verified | declarativeNetRequest/rules, tabGroups/basics, tabGroups/move-window, tabs/create-events, tabs/create-split-with, tabs/discard-history-zoom, tabs/group-window, tabs/no-tabs-permission, tabs/on-updated-load, tabs/pin-events, tabs/reload-bypass, tabs/update-opener, windows/create-tab-id |  |
| `tabs.onZoomChange` | verified | tabs/discard-history-zoom, tabs/zoom-modes |  |
| `tabs.query` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, runtime/array-as-object, sessions/recently-closed, tabGroups/basics, tabGroups/move-window, tabs/create, tabs/create-opener, tabs/create-split-with, tabs/duplicate, tabs/group-window, tabs/highlight, tabs/highlight-update, tabs/move-multiple, tabs/move-reindexes, tabs/move-to-window, tabs/no-tabs-permission, tabs/pin-events, tabs/query-filters, tabs/query-state, tabs/query-window-type, tabs/remove-active, tabs/remove-multiple, tabs/remove-reindexes, tabs/update-active, tabs/update-opener, tabs/update-pinned, tabs/update-selected, tabs/validation, windows/create-incognito, windows/create-tab-id, windows/focus |  |
| `tabs.reload` | verified | tabs/on-updated-load, tabs/reload-bypass, webNavigation/events |  |
| `tabs.remove` | verified | generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, sessions/recently-closed, sidePanel/change-inactive-tab, sidePanel/end-tab-over-window, sidePanel/switch-tabs-end, tabs/get-errors, tabs/remove-active, tabs/remove-last-closes-window, tabs/remove-multiple, tabs/remove-reindexes, tabs/update-opener, tabs/validation |  |
| `tabs.sendMessage` | verified | content/document-id, content/send-message, content/sender-and-navigation, ports/content-script, scripting/files, scripting/register-injects, scripting/registered, scripting/update-options |  |
| `tabs.setZoom` | verified | runtime/non-finite-numbers, tabs/discard-history-zoom, tabs/zoom-modes |  |
| `tabs.setZoomSettings` | verified | tabs/discard-history-zoom, tabs/zoom-modes |  |
| `tabs.ungroup` | verified | tabGroups/basics, tabGroups/colors |  |
| `tabs.unsplit` | verified | tabs/split |  |
| `tabs.update` | verified | content/sender-and-navigation, generated/tabs-seq-1, generated/tabs-seq-10, generated/tabs-seq-11, generated/tabs-seq-12, generated/tabs-seq-2, generated/tabs-seq-3, generated/tabs-seq-4, generated/tabs-seq-5, generated/tabs-seq-6, generated/tabs-seq-7, generated/tabs-seq-8, generated/tabs-seq-9, generated/windows-seq-1, generated/windows-seq-2, generated/windows-seq-3, generated/windows-seq-4, generated/windows-seq-5, generated/windows-seq-6, sidePanel/change-inactive-tab, sidePanel/switch-tabs, sidePanel/switch-tabs-close, sidePanel/switch-tabs-close-window, sidePanel/switch-tabs-disabled, sidePanel/switch-tabs-end, tabGroups/basics, tabGroups/move-window, tabs/create-split-with, tabs/discard-history-zoom, tabs/get-errors, tabs/go-back-forward, tabs/highlight-update, tabs/no-tabs-permission, tabs/on-updated-load, tabs/pin-events, tabs/remove-active, tabs/update-active, tabs/update-opener, tabs/update-pinned, tabs/update-selected, tabs/update-url, tabs/validation, webNavigation/events, webRequest/events, windows/create-tab-id |  |

### topSites

1 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `topSites.get` | verified | topSites/basics | Without `replica.seed.topSites`, Chrome's prepopulated list (the Web Store). Chrome recomputes top sites from history on its own schedule (not within two minutes in a probe), so the replica doesn't derive them from visits. |

### userScripts

8 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `userScripts.configureWorld` | verified | userScripts/execute, userScripts/navigation, userScripts/register, userScripts/update-injects |  |
| `userScripts.execute` | verified | userScripts/execute, userScripts/inject-immediately, userScripts/targets | Runs inline code with a user-script messaging context. |
| `userScripts.getScripts` | verified | userScripts/register, userScripts/update-options |  |
| `userScripts.getWorldConfigurations` | verified | userScripts/register |  |
| `userScripts.register` | verified | userScripts/navigation, userScripts/register, userScripts/update-injects, userScripts/update-options |  |
| `userScripts.resetWorldConfiguration` | verified | userScripts/navigation, userScripts/register, userScripts/update-injects |  |
| `userScripts.unregister` | verified | userScripts/navigation, userScripts/register, userScripts/update-injects |  |
| `userScripts.update` | verified | userScripts/register, userScripts/update-injects, userScripts/update-options |  |

### webNavigation

10 verified · 0 unverified · 1 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `webNavigation.getAllFrames` | verified | webNavigation/events |  |
| `webNavigation.getFrame` | verified | scripting/execute, scripting/targets, userScripts/navigation, userScripts/targets, webNavigation/events, webNavigation/get-frame |  |
| `webNavigation.onBeforeNavigate` | verified | webNavigation/events, webNavigation/page-script |  |
| `webNavigation.onCommitted` | verified | webNavigation/events, webNavigation/page-script |  |
| `webNavigation.onCompleted` | verified | webNavigation/events, webNavigation/page-script |  |
| `webNavigation.onCreatedNavigationTarget` | verified | webNavigation/page-script | Needs a page opening a window (window.open, target=_blank); the fake has no page scripts. |
| `webNavigation.onDOMContentLoaded` | verified | webNavigation/events |  |
| `webNavigation.onErrorOccurred` | verified | webNavigation/events |  |
| `webNavigation.onHistoryStateUpdated` | verified | webNavigation/page-script | Needs page script (history.pushState); the fake has no page scripts. |
| `webNavigation.onReferenceFragmentUpdated` | verified | webNavigation/page-script | Needs in-page fragment navigation; not modeled. |
| `webNavigation.onTabReplaced` | unsupported | — | Fires when a prerendered page replaces a tab; not modeled. |

### webRequest

10 verified · 0 unverified · 1 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `webRequest.handlerBehaviorChanged` | verified | webRequest/events |  |
| `webRequest.onActionIgnored` | unsupported | — | Fires when another extension's change to the same request wins; needs two extensions with webRequest. |
| `webRequest.onAuthRequired` | verified | webRequest/auth | Needs a server asking for HTTP authentication; not recorded yet. |
| `webRequest.onBeforeRedirect` | verified | declarativeNetRequest/redirects, declarativeNetRequest/redirects-dynamic, declarativeNetRequest/rules |  |
| `webRequest.onBeforeRequest` | verified | declarativeNetRequest/rules, webRequest/events |  |
| `webRequest.onBeforeSendHeaders` | verified | webRequest/events |  |
| `webRequest.onCompleted` | verified | webRequest/auth, webRequest/events |  |
| `webRequest.onErrorOccurred` | verified | declarativeNetRequest/redirects, declarativeNetRequest/redirects-dynamic, webRequest/events |  |
| `webRequest.onHeadersReceived` | verified | webRequest/events |  |
| `webRequest.onResponseStarted` | verified | webRequest/events |  |
| `webRequest.onSendHeaders` | verified | webRequest/events |  |

### windows

11 verified · 0 unverified · 0 unsupported

| Behavior | Status | Evidence (cases) | Notes |
| --- | --- | --- | --- |
| `windows.create` | verified | tabs/create-events, tabs/default-urls, tabs/validation, windows/create-incognito, windows/create-opener, windows/create-remove, windows/create-state, windows/create-tab-id, windows/focus, windows/window-types |  |
| `windows.get` | verified | tabs/default-urls, tabs/remove-last-closes-window, tabs/validation, windows/create-opener, windows/create-remove, windows/create-state, windows/create-tab-id, windows/window-types |  |
| `windows.getAll` | verified | runtime/array-as-object, tabs/validation, windows/create-incognito, windows/create-state, windows/focus-state, windows/window-types |  |
| `windows.getCurrent` | verified | windows/create-incognito, windows/focus, windows/window-types |  |
| `windows.getLastFocused` | verified | windows/create-incognito, windows/focus, windows/window-types |  |
| `windows.onBoundsChanged` | verified | windows/bounds |  |
| `windows.onCreated` | verified | tabs/create-events, windows/create-incognito, windows/create-opener, windows/create-remove, windows/create-tab-id |  |
| `windows.onFocusChanged` | verified | windows/create-incognito, windows/focus |  |
| `windows.onRemoved` | verified | sessions/changed-on-window-close, sessions/get-devices, tabs/remove-last-closes-window, windows/create-remove, windows/create-tab-id |  |
| `windows.remove` | verified | sessions/changed-on-window-close, sessions/get-devices, sidePanel/switch-tabs-end, windows/create-remove |  |
| `windows.update` | verified | windows/bounds, windows/create-incognito, windows/create-state, windows/focus, windows/focus-state, windows/window-types |  |

<!-- END BEHAVIORS -->

### Namespaces not implemented

These exist on `chrome` when the extension holds their permission (or manifest key), as in Chrome, so feature detection works. Calling any of their functions throws `UnsupportedError`; their events never fire.

`accessibilityFeatures`, `audio`, `browserAction`, `certificateProvider`, `debugger`, `declarativeContent`, `declarativeWebRequest`, `desktopCapture`, `devtools.inspectedWindow`, `devtools.network`, `devtools.panels`, `devtools.performance`, `devtools.recorder`, `documentScan`, `dom`, `enterprise.deviceAttributes`, `enterprise.hardwarePlatform`, `enterprise.login`, `enterprise.networkingAttributes`, `enterprise.platformKeys`, `fileBrowserHandler`, `fileSystemProvider`, `fontSettings`, `gcm`, `input.ime`, `instanceID`, `loginState`, `mimeHandler`, `pageAction`, `pageCapture`, `platformKeys`, `power`, `printerProvider`, `printing`, `printingMetrics`, `proxy`, `publicSuffix`, `search`, `system.cpu`, `system.display`, `system.memory`, `system.storage`, `systemLog`, `tabCapture`, `tts`, `ttsEngine`, `vpnProvider`, `wallpaper`, `webAuthenticationProxy`
