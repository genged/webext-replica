/**
 * The mandrel: runs every case in real Chrome and writes golden traces.
 *
 *   npm run mandrel                 # all cases
 *   npm run mandrel -- tabs/move    # cases whose name starts with a prefix
 *   CHROME_PATH=... npm run mandrel # a specific Chrome for Testing binary
 *
 * Each case runs RUNS times (default 3). A golden is written only when every run
 * normalizes to the same bytes; otherwise the case is reported as unstable.
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';
import { goldenFile } from '../harness/normalize.js';
import { stampFor } from '../tools/stamp-lib.js';

const root = new URL('..', import.meta.url).pathname;
const probe = join(root, 'mandrel/probe-ext');
const dist = join(probe, 'dist');
const goldens = join(root, 'goldens/traces');
const raw = join(root, '.mandrel-raw');
const RUNS = Number(process.env.RUNS ?? 3);
const filters = process.argv.slice(2);

execFileSync('npx', ['tsx', join(root, 'tools/gen-cases.ts')], { stdio: 'inherit' });
rmSync(dist, { recursive: true, force: true });
await build({
  entryPoints: [join(probe, 'src/sw.ts')],
  bundle: true,
  format: 'esm',
  target: 'chrome120',
  outfile: join(dist, 'sw.js'),
  logLevel: 'warning',
});
cpSync(join(probe, 'manifest.json'), join(dist, 'manifest.json'));

// Every http:// request goes through this proxy and gets an empty page.
const server = createServer((_req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end('<!doctype html>');
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as AddressInfo).port;

const executablePath = process.env.CHROME_PATH || undefined;
const binary = executablePath ?? chromium.executablePath();
const versionLine = execFileSync(binary, ['--version']).toString().trim();
const chromeVersion = versionLine.match(/(\d+\.\d+\.\d+\.\d+)/)?.[1] ?? versionLine;
console.log(`mandrel: ${versionLine}`);

const ctx = await chromium.launchPersistentContext('', {
  channel: executablePath ? undefined : 'chromium',
  executablePath,
  headless: process.env.HEADED ? false : true,
  proxy: { server: `http://127.0.0.1:${port}` },
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
let sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));

const names: string[] = await sw.evaluate(() => (self as any).__caseNames());
const selected = names.filter((n) => !filters.length || filters.some((f) => n.startsWith(f)));
mkdirSync(goldens, { recursive: true });
mkdirSync(raw, { recursive: true });

let unstable = 0;
for (const name of selected) {
  const outputs: string[] = [];
  for (let i = 0; i < RUNS; i++) {
    const trace = await sw.evaluate((n) => (self as any).__runCase(n), name);
    const out = goldenFile(name, chromeVersion, trace);
    outputs.push(out);
    const rawFile = join(raw, `${name}.run${i}.json`);
    mkdirSync(dirname(rawFile), { recursive: true });
    writeFileSync(rawFile, JSON.stringify(trace, null, 2));
  }
  const stable = outputs.every((o) => o === outputs[0]);
  const file = join(goldens, `${name}.json`);
  if (stable) {
    mkdirSync(dirname(file), { recursive: true });
    const changed = !existsSync(file) || readFileSync(file, 'utf8') !== outputs[0];
    writeFileSync(file, outputs[0]);
    console.log(`  ${changed ? 'changed ' : 'same    '} ${name}`);
  } else {
    unstable++;
    console.log(`  UNSTABLE ${name} (runs disagree; see .mandrel-raw/${name}.run*.json)`);
    for (let i = 0; i < RUNS; i++) writeFileSync(join(raw, `${name}.norm${i}.json`), outputs[i]);
  }
}

await ctx.close();
server.close();

// Drop goldens whose case no longer exists, then restamp.
const walk = (d: string, acc: string[] = []) => {
  for (const f of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, f.name);
    if (f.isDirectory()) walk(p, acc);
    else if (f.name.endsWith('.json')) acc.push(p);
  }
  return acc;
};
for (const f of walk(goldens)) {
  const n = f.slice(goldens.length + 1, -'.json'.length);
  if (!names.includes(n)) { rmSync(f); console.log(`  removed  ${n}`); }
}
writeFileSync(join(root, 'goldens/STAMP'), stampFor(join(root, 'goldens'), chromeVersion));
console.log(`mandrel: ${selected.length - unstable}/${selected.length} stable, stamped Chrome ${chromeVersion}`);
if (unstable) process.exitCode = 1;
