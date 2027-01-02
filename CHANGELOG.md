# Changelog

Each release is verified against one version of Chrome for Testing: every behavior marked
verified in [SPEC.md](SPEC.md) matches a recording of that Chrome.

## 0.4.0

Verified against Chrome for Testing **159.0.8154.112** (0.3.0: 159.0.8154.107). No recorded
behavior changed between the two.

### New

- **More options work without `allowUnverified`**:
  - `declarativeNetRequest.getSessionRules`: `ruleIds`
  - `history.search`: `endTime`. It is exclusive, and `startTime` is inclusive. The replica's clock
    stands still between calls, so a search up to `replica.clock.now()` right after a visit doesn't
    find that visit: search up to `now + 1`, or leave `endTime` out.
  - `sessions.getDevices`: `maxResults`. The list is always empty, as there are no synced devices.

### Fixed: the replica now does what Chrome does

- **An array is no longer accepted where an API takes an object**, so tests that relied on the old
  leniency now fail. `storage.local.set([1])` throws `No matching signature`; it used to be
  accepted. Calls that already threw, such as `tabs.query([1])`, now throw Chrome's message.
- **`NaN` and `Infinity` are refused** for number arguments, such as `delayInMinutes` in
  `alarms.create`, `zoomFactor` in `tabs.setZoom` and `expirationDate` in `cookies.set`, with
  `Value must not be NaN or Infinity.`
- **history.search** matches a page when any of its visits is in the time range, and orders pages by
  their newest visit in it. It used to look only at each page's last visit. `lastVisitTime` and
  `visitCount` still describe all visits.
- **sessions.onChanged** fires once when `windows.remove` closes a window that had a web page, an
  extension page or a `data:` page open, before `tabs.onRemoved` and `windows.onRemoved`. It no
  longer fires when you call `sessions.getDevices`.

## 0.3.0

Verified against Chrome for Testing **159.0.8154.107**, the same as 0.2.0.

### New

- **`tabs.captureVisibleTab`** takes `rect` and `scale`, and returns an image of the size Chrome's
  would have: 1280x720 for the whole view, or the scaled `rect` cut to it. The image is blank,
  white for PNG and grey for JPEG. It used to be 1x1.
- **More options work without `allowUnverified`**:
  - `action.disable`: `tabId`
  - `action.getPopup`: `tabId`
  - `tabs.captureVisibleTab`: `rect`, `scale`
  - `tabs.connect` and `tabs.sendMessage`: `documentId`
  - `userScripts.register`: `allFrames`, `runAt`, `world: 'MAIN'`
  - `userScripts.update`: every option

### Fixed: the replica now does what Chrome does

- **A tab's own action state** (enabled state, popup, title, badge text and colors) is dropped when
  the tab reloads or navigates, also when the navigation fails. A fragment change keeps it. The
  replica used to keep it always, so a test that sets a tab's badge and then navigates the tab now
  reads the global badge.
- **action.enable** and **action.disable** do nothing when the tab, or the global state, already
  reads that way. So `enable(tabId)` on an enabled tab no longer keeps that tab enabled through a
  later `disable()`. `disable(null)` is the same as `disable()`.
- **tabs.sendMessage** and **tabs.connect** with a `documentId` reach that document in whatever tab
  it is; `tabId` only has to name a tab that exists. With a `frameId` too, the document must be that
  frame of that tab. The ID matches in either letter case, and an empty one counts as none.
- **tabs.captureVisibleTab** refuses a `format` other than `jpeg` and `png`. It used to return a JPEG.
- **userScripts.register** and **userScripts.update** refuse scripts that Chrome refuses, so tests
  that relied on the old leniency now fail:
  - `matches` is required and can't be empty, even with `includeGlobs`, and every pattern must be
    valid.
  - A script's `file` must be registered as a loader or exist in the extension folder.
  - A `worldId` can't start with `_`, be longer than 256 characters or come with `world: 'MAIN'`.
  - One mistake, and none of the scripts in the call are registered or updated.
- **userScripts.update** accepts `includeGlobs` and `excludeGlobs` but ignores them, as Chrome does:
  the script keeps the globs it was registered with. To change them, unregister the script and
  register it again.
- **User scripts** from one call run sorted by ID when they have the same `runAt`, not in the order
  of the call, and updated scripts run after the others. `userScripts.getScripts` returns patterns
  normalized, sorted and without duplicates.

## 0.2.0

Verified against Chrome for Testing **159.0.8154.107** (0.1.0: 158.0.8127.91).

### New

- **Browser restarts.** `replica.restartBrowser()` quits the browser and starts it again on the
  same profile: your worker gets `runtime.onStartup`, `storage.session` is empty, and
  `storage.local` and alarms are kept.
- **Extension updates.** `replica.publishUpdate({ version })` publishes a new version.
  `runtime.requestUpdateCheck()` finds it and fires `runtime.onUpdateAvailable`; a reload or a
  browser restart installs it, with `runtime.onInstalled` and `reason: 'update'`. An update that
  changes permissions is not supported yet.
- **`runtime.reload()`** works. It used to throw `UnsupportedError`.
- **More options work without `allowUnverified`**:
  - `bookmarks.search`: `query`, `title`
  - `cookies.getAll`: `path`, `secure`, `session`
  - `cookies.set`: `sameSite` `strict` and `unspecified`
  - `scripting.registerContentScripts` and `updateContentScripts`: every option
  - `tabGroups.query`: every color
  - `tabGroups.update`: every color
  - `tabs.goBack` and `tabs.goForward`: `tabId`
  - `tabs.update`: `openerTabId`, `selected`
  - `windows.create`: `tabId`, `setSelfAsOpener`

### Changed to match Chrome 159

- New tab groups take their color in a new order: blue, purple, pink, red, orange, yellow, green,
  cyan, grey. It used to start with grey, so a test that expects the first group to be grey now
  gets blue.
- `webRequest.onErrorOccurred` reports `ip` when the request reached the server and failed.

### Fixed: the replica now does what Chrome does

- **bookmarks.search**:
  - A query is split into words at spaces and punctuation, and each word may be anywhere in the
    title or the URL, ignoring case and accents. A query with no words in it finds nothing.
  - Folders are found too, never the root folders, and results come in tree order.
  - `url` is compared in its normalized form, and a value that isn't a URL finds nothing.
- **cookies.set** refuses `sameSite: 'no_restriction'` without `secure: true`. Setting a cookie
  again with the same value keeps its place in `cookies.getAll`.
- **Registered content scripts**:
  - Bad IDs, files and match patterns fail with Chrome's messages, and nothing is registered
    unless the whole list is valid. `getRegisteredContentScripts` returns match patterns in
    Chrome's form: normalized, sorted and without duplicates.
  - `updateContentScripts` ignores `world`, and moves the updated script to the end of the list.
  - A `world: 'MAIN'` script can't reach the extension's `chrome.*` APIs.
- **Content scripts** with `run_at: 'document_end'` run once the page has parsed, not as soon as
  it starts loading.
- **Match patterns** can name a port, such as `http://localhost:3000/*`.
- **tabGroups.query** treats `title` as a pattern: `*` is any run of characters, `?` is one, and
  case counts. It used to compare the whole title.
- **tabs.goBack** and **tabs.goForward** skip a page that a script or the extension navigated
  away from before the user interacted with it, as Chrome does, and go to the nearest page that
  isn't skipped. They fail only when there is none.
- **tabs.update** applies its changes in Chrome's order, so a call that fails on a bad
  `openerTabId` leaves the same changes behind as in Chrome. Unselecting the active tab activates
  another selected tab, or fails if there is none.
- **windows.create** with `tabId` unpins a pinned tab, puts it after the tabs opened for `url`,
  and closes the window it came from if that is left empty. `setSelfAsOpener` fails in a service
  worker.
- **Type errors** for a value that should be one of a named set give the type's name, as in
  `expected cookies.SameSiteStatus, found integer`.

## 0.1.0

The first version, verified against Chrome for Testing 158.0.8127.91. It was tagged but never
published to npm, so 0.2.0 is the first version you can install. The changes listed under 0.2.0
are relative to this tag.
