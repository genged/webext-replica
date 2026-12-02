// Runs the recorder headed: under xvfb-run on Linux without a display, directly elsewhere.
// Under xvfb-run, the cases are split between JOBS Chromes, each with its own X server. The
// default is one per CPU core, at most 4: with two per core, pages loaded late enough to make
// tabs/create unstable. On a real display there is only one: the Chromes would take focus
// from each other.
import { spawn, spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { createInterface } from 'node:readline';

const filters = process.argv.slice(2);
const needsXvfb = process.platform === 'linux' && !process.env.DISPLAY && process.env.HEADLESS !== '1';
const UNSTABLE = 10; // recorder/shards.ts

const tsx = (...args) => {
  const r = spawnSync('npx', ['tsx', ...args], { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  return r.stdout;
};

const jobs = Number(process.env.JOBS ?? Math.min(4, availableParallelism()));
if (!Number.isInteger(jobs) || jobs < 1) {
  console.error(`recorder: JOBS must be a whole number from 1, not ${process.env.JOBS}`);
  process.exit(1);
}
process.stdout.write(tsx('tools/gen-cases.ts'));
const selected = Number(tsx('recorder/count.ts', ...filters));
const shards = needsXvfb ? Math.max(1, Math.min(jobs, selected)) : 1;
const started = Date.now();

function run(shard) {
  const args = ['tsx', 'recorder/run.ts', ...filters];
  // xvfb-run's default screen, with the X server's screensaver off (-s 0). It starts after 10 minutes
  // without real input, which a full run reaches: Chrome then reports the screen as locked
  // (idle/goes-idle) and shows no notification popups (notifications/click).
  // -a looks for a free display from -n up. Each shard looks in its own range: two that start
  // together could pick the same one.
  const [cmd, full] = needsXvfb ? ['xvfb-run', ['-a', '-n', String(100 + shard * 100), '-s', '-screen 0 1280x1024x24 -s 0', 'npx', ...args]] : ['npx', args];
  return new Promise((resolve) => {
    const child = spawn(cmd, full, { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, SHARD: `${shard}/${shards}` } });
    // Whole lines, so that the shards' output doesn't mix within one.
    createInterface({ input: child.stdout }).on('line', (line) => console.log(line));
    child.on('error', (e) => {
      console.error(needsXvfb && e.code === 'ENOENT' ? 'recorder: xvfb-run not found. Install xvfb, or set HEADLESS=1 (focus cases will not match).' : e.message);
      resolve(1);
    });
    child.on('close', (status) => resolve(status ?? 1));
  });
}

const statuses = await Promise.all(Array.from({ length: shards }, (_, i) => run(i)));
const crashed = statuses.flatMap((s, i) => (s !== 0 && s !== UNSTABLE ? [i] : []));
if (crashed.length) {
  // Some cases weren't recorded: leave chrome-version.json alone, as a run that stops early must.
  console.error(`recorder: shard ${crashed.map((i) => `${i}/${shards}`).join(', ')} failed`);
  process.exit(1);
}
process.stdout.write(tsx('recorder/finish.ts'));
const unstable = statuses.includes(UNSTABLE);
console.log(`recorder: ${selected} cases, ${unstable ? 'some UNSTABLE' : 'all stable'}, ${shards} Chrome${shards > 1 ? 's' : ''}, ${Math.round((Date.now() - started) / 1000)}s`);
process.exit(unstable ? 1 : 0);
