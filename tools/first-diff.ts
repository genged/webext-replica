/** First divergence between a golden and the last replay output, with context. */
import { readFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const flat = (file: string) => {
  const g = JSON.parse(readFileSync(file, 'utf8'));
  const out: string[] = [];
  const pr = (e: any, d: number) => {
    const { events, ...rest } = e;
    out.push('  '.repeat(d) + JSON.stringify(rest).replace(/"(audible|autoDiscardable|discarded|frozen|groupId|incognito|mutedInfo|selected|splitViewId|status|windowId)":("[^"]*"|-?\d+|true|false|\{[^}]*\}),?/g, ''));
    for (const x of events ?? []) pr(x, d + 1);
  };
  g.trace.forEach((e: any) => pr(e, 0));
  return out;
};
for (const c of process.argv.slice(2)) {
  const a = flat(`${root}goldens/traces/${c}.json`);
  const b = flat(`${root}.replay-out/traces/${c}.json`);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  console.log(`#### ${c} @${i}`);
  for (let k = Math.max(0, i - 6); k < i; k++) console.log('   ' + a[k].slice(0, 330));
  console.log(' C ' + (a[i] ?? '<end>').slice(0, 330));
  console.log(' F ' + (b[i] ?? '<end>').slice(0, 330));
}
