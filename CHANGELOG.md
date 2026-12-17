# Changelog

Each release is verified against one version of Chrome for Testing: every behavior marked
verified in [SPEC.md](SPEC.md) matches a recording of that Chrome.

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
  - `cookies.getAll`: `path`, `secure`, `session`
  - `cookies.set`: `sameSite` `strict` and `unspecified`
  - `scripting.registerContentScripts` and `updateContentScripts`: every option
  - `tabGroups.update`: every color
  - `tabs.update`: `openerTabId`, `selected`
  - `windows.create`: `tabId`, `setSelfAsOpener`

### Changed to match Chrome 159

- New tab groups take their color in a new order: blue, purple, pink, red, orange, yellow, green,
  cyan, grey. It used to start with grey, so a test that expects the first group to be grey now
  gets blue.
- `webRequest.onErrorOccurred` reports `ip` when the request reached the server and failed.

### Fixed: the replica now does what Chrome does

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
- **tabs.update** applies its changes in Chrome's order, so a call that fails on a bad
  `openerTabId` leaves the same changes behind as in Chrome. Unselecting the active tab activates
  another selected tab, or fails if there is none.
- **windows.create** with `tabId` unpins a pinned tab, puts it after the tabs opened for `url`,
  and closes the window it came from if that is left empty. `setSelfAsOpener` fails in a service
  worker.
- **Type errors** for a value that should be one of a named set give the type's name, as in
  `expected cookies.SameSiteStatus, found integer`.

## 0.1.0

The first version, verified against Chrome for Testing 158.0.8127.91.
