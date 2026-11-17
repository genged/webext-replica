/** A small line diff (LCS) for recording mismatches. */
export function diffLines(expected: string, actual: string, maxLines = 40): string {
  const a = expected.split('\n');
  const b = actual.split('\n');
  const n = a.length;
  const m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  let lastShown = -10;
  const ctx: string[] = [];
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      ctx.push(`      ${a[i]}`);
      if (ctx.length > 2) ctx.shift();
      i++;
      j++;
      continue;
    }
    if (out.length - lastShown > 1 && ctx.length) out.push(...ctx.splice(0));
    if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) out.push(`    + ${b[j++]}`);
    else out.push(`    - ${a[i++]}`);
    lastShown = out.length;
    if (out.length > maxLines) {
      out.push('    ...');
      break;
    }
  }
  return out.join('\n');
}
