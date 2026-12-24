# Tab Tidy: a demo extension tested with webext-replica

A small MV3 extension: the toolbar button closes duplicate tabs, an optional "auto" mode
closes a tab as soon as it finishes loading a URL that's already open, and the popup shows
how many tabs were closed.

```
manifest.json        tabs + storage permissions, enforced in tests as in Chrome
src/background.ts    the service worker
src/popup.ts         the popup's logic
test/tidy.test.ts    seeding windows, user clicks, page loads
test/popup.test.ts   messaging the worker, the worker shutting down, storage events
vitest.config.ts     the webext-replica plugin
```

Run it from this folder:

```bash
npm test             # 6 tests, no browser, well under a second
npm run report       # which chrome.* APIs the extension uses, and their status
```

## What the tests show

- **Seeded state:** `replica.seed.window([...])` creates loaded tabs without firing
  events, so tests start from a known window.
- **Chrome's behavior, not stubs:** after `tidyWindow` closes a tab, the remaining tabs'
  indexes shift, exactly as Chrome reports them.
- **User actions:** `replica.user.clickAction()` fires `action.onClicked` with the active tab.
  `replica.user.openTab()` loads a page, firing `onUpdated` with `loading` then
  `complete`, which is what auto mode listens for.
- **The MV3 worker lifecycle:** `replica.worker.idle()` stops the service worker. The
  popup's next message wakes it with fresh memory. Tab Tidy keeps its stats in
  `chrome.storage`, so they survive. A counter kept in a module variable would reset,
  and that test would catch it.
- **Loud failures:** every API Tab Tidy uses is verified against Chrome, so
  `vitest.config.ts` needs no `allowUnverified`. A call no recording covers, such as
  `chrome.windows.create({ state: 'maximized' })`, would fail the test with what to do,
  instead of silently trusting a guess.

## In your own project

```bash
npm i -D webext-replica vitest @types/chrome
```

Copy `vitest.config.ts`, then drop the `resolve.alias` block and import the plugin from
`webext-replica/vitest`. The alias only exists because this example uses the library's
source in the same repo.
