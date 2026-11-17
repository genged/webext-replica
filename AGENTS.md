# Working on webext-replica (for agents and people)

Real Chrome is the judge. The replica in `src/fake/` is correct exactly when it
reproduces the golden traces in `goldens/` byte for byte.

## Rules

- **Never edit `goldens/`.** Only the mandrel writes it (`npm run mandrel`). The stamp gate
  rejects hand edits, and CI re-records changed goldens in real Chrome.
- Never weaken a gate, skip a test, or widen normalization to make a diff disappear. A
  normalization rule is a claim that the data is not observable behavior. Add one only
  with a case that shows Chrome itself varies, and document it in SPEC.md.
- Cite the case that measured a behavior in a comment next to the code that implements it.
- Behavior first measured, then implemented. If you don't know what Chrome does, write
  a case, run the mandrel, read the golden (`npm run show -- <case>`), then implement.

## Loop

```bash
npm run mandrel -- <case-prefix>     # record (needs Chrome for Testing; xvfb on Linux)
npm run gate:replay -- <case-prefix> # compare the replica
npx tsx tools/first-diff.ts <case>   # first divergence, with context
npm run gen                          # refresh cases/index.ts, SPEC.md table, status
npm run gates && npx vitest run      # everything CI runs
```

## Layout

- `cases/`: one script per behavior, run in both worlds (`harness/case.ts`)
- `harness/`: recording proxy, normalization, replay, the random-sequence generator
- `mandrel/`: probe extensions + Playwright runner
- `src/fake/`: the replica. `src/control/`: `replica.*`. `src/vitest*.ts`: the plugin.
- `schemas/`: Chromium's API schemas at the stamped version (argument validation)
- `tools/gates/`: replay, stamp, coverage, types
