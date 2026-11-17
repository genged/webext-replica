/** Compact view of recordings: `npx tsx tools/show.ts tabs/move` */
import { readFileSync } from 'node:fs';
import { recordingFiles } from './recordings-lib.js';
const root = new URL(process.env.ACTUAL ? '../.fake-out' : '../recordings', import.meta.url).pathname;
const TAB_KEEP = ['id', 'index', 'windowId', 'active', 'highlighted', 'pinned', 'openerTabId', 'url', 'title', 'status', 'pendingUrl'];
const slim = (v: any): any => {
  if (Array.isArray(v)) return v.map(slim);
  if (v && typeof v === 'object') {
    const tab = 'index' in v && 'windowId' in v;
    const o: any = {};
    for (const [k, x] of Object.entries(v)) if (!tab || TAB_KEEP.includes(k)) o[k] = slim(x);
    return o;
  }
  return v;
};
const full = process.env.FULL;
for (const f of recordingFiles(root)) {
  const g = JSON.parse(readFileSync(f, 'utf8'));
  if (process.argv[2] && !g.case.startsWith(process.argv[2])) continue;
  console.log(`== ${g.case}`);
  const pr = (e: any, ind: string) => {
    const { events, ...rest } = e;
    console.log(ind + JSON.stringify(full ? rest : slim(rest)));
    for (const x of events ?? []) pr(x, ind + '    ⤷ ');
  };
  for (const e of g.trace) pr(e, '  ');
}
