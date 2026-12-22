# Contributing to webext-replica

Real Chrome is the judge: the replica is correct exactly when it reproduces the recordings in
`recordings/` byte for byte. The rules are in [AGENTS.md](AGENTS.md), for people as much as
for agents. What belongs in the replica, and what belongs in a browser test, is in
[ARCHITECTURE.md](ARCHITECTURE.md).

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

Every behavior desktop Chrome lets the recorder produce is recorded, including what only a
person does. Real key presses and clicks go through the X server (XTEST): shortcuts, the
toolbar button, context menus, notification popups. The recorder also acts in Chrome's own
pages (site access and pinning on chrome://extensions, the bookmark manager, policies), clicks
extension pages for user gestures, messages from another extension, and runs a page's own
script. [SPEC.md](SPEC.md#how-evidence-is-produced) has the details.
