/**
 * The recorder: runs every case in real Chrome and writes recordings.
 *
 *   npm run record                 # all cases
 *   npm run record -- tabs/move    # cases whose name starts with a prefix
 *   CHROME_PATH=... npm run record # a specific Chrome for Testing binary
 *   HEADLESS=1 npm run record      # headless (focus cases will not match)
 *
 * Each case runs RUNS times (default 3). A recording is written only when every run
 * normalizes to the same bytes; otherwise the case is reported as unstable.
 */
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { chromium, type Worker } from 'playwright';
import { recordingFile } from '../harness/normalize.js';
import { cases } from '../cases/index.js';
import { VERSION_FILE, versionFileFor } from '../tools/recordings-lib.js';

const root = new URL('..', import.meta.url).pathname;
const extension = join(root, 'recorder/extension');
const dist = join(extension, 'dist');
const recordings = join(root, 'recordings');
const raw = join(root, '.recorder-raw');
const RUNS = Number(process.env.RUNS ?? 3);
const filters = process.argv.slice(2);

execFileSync('npx', ['tsx', join(root, 'tools/gen-cases.ts')], { stdio: 'inherit' });
rmSync(dist, { recursive: true, force: true });
const EXTENSIONS = { full: 'manifest.json', minimal: 'manifest.minimal.json' } as const;
for (const [name, manifest] of Object.entries(EXTENSIONS)) {
  const out = join(dist, name);
  await build({
    entryPoints: { sw: join(extension, 'src/sw.ts'), page: join(extension, 'src/page.ts') },
    bundle: true,
    format: 'esm',
    target: 'chrome120',
    outdir: out,
    logLevel: 'warning',
  });
  cpSync(join(extension, manifest), join(out, 'manifest.json'));
  cpSync(join(extension, 'page.html'), join(out, 'page.html'));
}
const extDirs = Object.keys(EXTENSIONS).map((n) => join(dist, n)).join(',');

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
console.log(`recorder: ${versionLine}`);

const ctx = await chromium.launchPersistentContext('', {
  channel: executablePath ? undefined : 'chromium',
  executablePath,
  // Headed, under Xvfb on Linux (see tools/run-recorder.mjs): headless Chrome's window focus
  // model differs from a desktop's, and everything else records identically.
  headless: process.env.HEADLESS === '1',
  proxy: { server: `http://127.0.0.1:${port}` },
  args: [`--disable-extensions-except=${extDirs}`, `--load-extension=${extDirs}`],
});
while (ctx.serviceWorkers().length < Object.keys(EXTENSIONS).length) await ctx.waitForEvent('serviceworker');
const workers = new Map<string, Worker>();
const owner = new Map<string, Worker>();
for (const w of ctx.serviceWorkers()) {
  const extensionName: string = await w.evaluate(() => (self as any).__extension);
  workers.set(extensionName, w);
  for (const n of await w.evaluate(() => (self as any).__caseNames() as string[])) owner.set(n, w);
}
const names = [...owner.keys()].sort();
const selected = names.filter((n) => !filters.length || filters.some((f) => n.startsWith(f)));
mkdirSync(recordings, { recursive: true });
mkdirSync(raw, { recursive: true });

let unstable = 0;
for (const name of selected) {
  const outputs: string[] = [];
  for (let i = 0; i < RUNS; i++) {
    const trace = await owner.get(name)!.evaluate((n) => (self as any).__runCase(n), name);
    const out = recordingFile(name, chromeVersion, trace, cases.find((c) => c.name === name)!.options);
    outputs.push(out);
    const rawFile = join(raw, `${name}.run${i}.json`);
    mkdirSync(dirname(rawFile), { recursive: true });
    writeFileSync(rawFile, JSON.stringify(trace, null, 2));
  }
  const stable = outputs.every((o) => o === outputs[0]);
  const file = join(recordings, `${name}.json`);
  if (stable) {
    mkdirSync(dirname(file), { recursive: true });
    const changed = !existsSync(file) || readFileSync(file, 'utf8') !== outputs[0];
    writeFileSync(file, outputs[0]);
    console.log(`  ${changed ? 'changed ' : 'same    '} ${name}`);
  } else {
    unstable++;
    console.log(`  UNSTABLE ${name} (runs disagree; see .recorder-raw/${name}.run*.json)`);
    for (let i = 0; i < RUNS; i++) writeFileSync(join(raw, `${name}.norm${i}.json`), outputs[i]);
  }
}

await ctx.close();
server.close();

// Drop recordings whose case no longer exists, then rewrite chrome-version.json.
const walk = (d: string, acc: string[] = []) => {
  for (const f of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, f.name);
    if (f.isDirectory()) walk(p, acc);
    else if (f.name.endsWith('.json') && f.name !== VERSION_FILE) acc.push(p);
  }
  return acc;
};
for (const f of walk(recordings)) {
  const n = f.slice(recordings.length + 1, -'.json'.length);
  if (!names.includes(n)) { rmSync(f); console.log(`  removed  ${n}`); }
}
writeFileSync(join(recordings, VERSION_FILE), versionFileFor(recordings, chromeVersion));
console.log(`recorder: ${selected.length - unstable}/${selected.length} stable, recorded with Chrome ${chromeVersion}`);
if (unstable) process.exitCode = 1;
