# Working on webext-replica (for agents and people)

Real Chrome is the judge. The replica in `src/fake/` is correct exactly when it
reproduces the recordings in `recordings/` byte for byte.

## Rules

- **Never edit `recordings/`.** Only the recorder writes it (`npm run record`). The recordings gate
  rejects hand edits, and CI re-records changed recordings in real Chrome.
- Never weaken a gate, skip a test, or widen normalization to make a diff disappear. A
  normalization rule is a claim that the data is not observable behavior. Add one only
  with a case that shows Chrome itself varies, and document it in SPEC.md.
- Cite the case that measured a behavior in a comment next to the code that implements it.
- Behavior first measured, then implemented. If you don't know what Chrome does, write
  a case, run the recorder, read the recording (`npm run show -- <case>`), then implement.

- Don't add to `untested-options.json` to get past the coverage gate: record a case that uses
  the option. If Chrome can't be made to, say why in SPEC.md ("Known limits") and the PR. When
  a case closes a gap, run `npm run options -- --prune`.

## Loop

```bash
npm run record -- <case-prefix>     # record (needs Chrome for Testing; xvfb on Linux)
npm run check:match -- <case-prefix> # compare the replica
npx tsx tools/first-diff.ts <case>   # first divergence, with context
npm run options -- <function-prefix> # options no recording tests
npm run gen                          # refresh cases/index.ts, SPEC.md table, status
npm run check && npx vitest run      # everything CI runs
tools/refresh-pr.sh                  # merge main in when only generated files conflict
```

After a push to main, the `refresh-prs` workflow runs `tools/refresh-pr.sh` on every open
PR: it pushes a merge commit when only generated files conflict, and comments otherwise.
Label a PR `no-refresh` to keep it out.

## Layout

- `cases/`: one script per behavior, run in both worlds (`harness/case.ts`)
- `harness/`: recording proxy, normalization, running cases in the fake, the random-sequence generator
- `bench/`: the README's speed comparison with Playwright (`npm run bench`)
- `recorder/`: two MV3 extensions that run cases in Chrome + the Playwright runner
- `src/fake/`: the replica. `src/control/`: `replica.*`. `src/vitest*.ts`: the plugin.
- `schemas/`: Chromium's API schemas at the recorded Chrome version (argument validation)
- `tools/gates/`: match, recordings, coverage, types
