#!/usr/bin/env bash
# Merges the base branch into the checked-out PR branch when the only conflicts are in
# files the tools write, then rewrites those files the way the tools would. Run by
# .github/workflows/refresh-prs.yml after every push to main; also works locally.
#
#   tools/refresh-pr.sh [base]        # base defaults to origin/main
#
# Leaves a merge commit (not pushed) and exits 0 when the branch needed one, exits 0 with
# no commit when it didn't, and exits 2 with the reason in $REFRESH_REPORT (default
# .refresh-report.md) when a person has to merge it.
#
# It never records anything: the recordings are the two sides' own, from real Chrome. It
# recomputes only what is derived from them, and the gates must pass before it commits.
set -euo pipefail

BASE=${1:-origin/main}
REPORT=${REFRESH_REPORT:-.refresh-report.md}
rm -f "$REPORT"

# Giving up resets to HEAD, which discards uncommitted work: refuse to start with any.
if ! git diff --quiet HEAD --; then
  echo "refresh-pr: uncommitted changes; commit or stash them first" >&2
  exit 1
fi

# Back out of the merge. Not `git merge --abort`: it refuses once the generators have
# rewritten a file the merge touched ("Entry 'cases/index.ts' not uptodate"), and the
# script then died without its report (refresh-prs on #36, 10 Dec).
abort() { git reset -q --hard HEAD; }

# Conflicts the script may settle by taking either side, because the steps below rewrite
# the file from scratch.
regenerated() {
  case "$1" in
    recordings/chrome-version.json | cases/index.ts | src/generated/*) return 0 ;;
    *) return 1 ;;
  esac
}

fail() {
  printf '%s\n' "$@" > "$REPORT"
  cat "$REPORT" >&2
  exit 2
}

if git merge-base --is-ancestor "$BASE" HEAD; then
  echo "already contains $BASE"
  exit 0
fi

conflicted=0
if ! git merge --no-commit --no-ff "$BASE" > /dev/null 2>&1; then
  conflicted=1
  mapfile -t files < <(git diff --name-only --diff-filter=U)
  manual=()
  for f in "${files[@]}"; do
    if regenerated "$f"; then
      git checkout --ours -- "$f"
    elif [ "$f" = untested-options.json ]; then
      # Keep every entry either side lists; the prune below drops the ones a recording
      # from either side now tests. Nothing else adds entries (tools/options.ts).
      node -e '
        const [a, b] = process.argv.slice(1).map((s) => JSON.parse(s));
        const out = {};
        for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort())
          out[k] = [...new Set([...(a[k] ?? []), ...(b[k] ?? [])])].sort();
        process.stdout.write(JSON.stringify(out, null, 2) + "\n");
      ' "$(git show :2:"$f")" "$(git show :3:"$f")" > "$f"
    else
      manual+=("$f")
    fi
    [ -f "$f" ] && git add -- "$f"
  done
  if [ ${#manual[@]} -gt 0 ]; then
    abort
    fail "Merging \`$BASE\` into this branch conflicts in files a person has to merge:" "" \
      "$(printf -- '- `%s`\n' "${manual[@]}")" "" \
      "Merge it locally, then run \`npm run gen\` and \`npm run check\`."
  fi
fi
merged=$(git write-tree)

# Rewrite what is derived: the case list and the generated modules, the untested-options
# list, then the recordings hash (recorder/finish.ts, which reads the Chrome version the
# recorder would have left in .recorder-raw: main's).
mkdir -p .recorder-raw
node -p "JSON.parse(require('fs').readFileSync('recordings/chrome-version.json','utf8')).chrome" \
  | tr -d '\n' > .recorder-raw/chrome-version.txt
log=$(mktemp)
if ! { npm run gen && npm run options -- --prune && npx tsx recorder/finish.ts; } > "$log" 2>&1; then
  abort
  fail "Regenerating after merging \`$BASE\` failed:" "" '```' "$(tail -40 "$log")" '```'
fi
git add -A cases/index.ts src/generated SPEC.md README.md untested-options.json recordings

if [ "$conflicted" = 0 ] && [ "$(git write-tree)" = "$merged" ]; then
  # A clean merge the tools agree with: GitHub's "Update branch" button can do it.
  abort
  echo "merges cleanly; nothing to regenerate"
  exit 0
fi

if ! npm run check > "$log" 2>&1; then
  abort
  fail "Merged \`$BASE\` and regenerated, but the gates fail, so nothing was pushed:" "" \
    '```' "$(grep -E '✗|error|problem' "$log" | head -40 || tail -40 "$log")" '```'
fi

git commit -q --no-edit -m "Merge $BASE and regenerate" \
  -m "Conflicts only in generated files; rewritten by npm run gen, options --prune and recorder/finish.ts."
echo "merged $BASE and regenerated"
