// How fast is a test on the replica, compared with the same test in real Chrome?
// Runs the tab-tidy example's 6 tests in Vitest on the replica, and their Playwright versions
// (bench/playwright.ts) in headless Chrome, and prints the medians as a table.
// Usage: npm run bench [-- <runs>]   (needs `npx playwright install chromium`, or CHROME_PATH)
//
// Per test: on the replica, the durations Vitest reports, which include the plugin's setup and
// teardown but not Vitest's own startup. In Playwright, first launch to last close, divided by
// the number of tests. Whole run: the command, from start to exit.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const TESTS = 6;
const runs = Number(process.argv[2] ?? 7);
if (!Number.isInteger(runs) || runs < 1) throw new Error(`runs must be a whole number from 1, not ${process.argv[2]}`);

const root = resolve(import.meta.dirname, '..');
const example = join(root, 'examples/tab-tidy');
const tmp = mkdtempSync(join(tmpdir(), 'bench-ext-'));

/** The example as an extension Chrome can load, with the functions its tests call on `self`. */
async function buildExtension() {
  const bundle = (file: string, names: string, format: 'esm' | 'iife') =>
    build({
      stdin: { contents: `import { ${names} } from './src/${file}';\nObject.assign(self, { ${names} });`, resolveDir: example },
      bundle: true,
      format,
      outfile: join(tmp, `${file}.js`),
    });
  await bundle('background', 'tidyWindow', 'esm');
  await bundle('popup', 'loadStats, setAuto', 'iife');
  copyFileSync(join(example, 'manifest.json'), join(tmp, 'manifest.json'));
  writeFileSync(join(tmp, 'popup.html'), '<!doctype html><script src="popup.js"></script>');
}

/** Run a command to its end: its output, and how long it took in ms. */
function time(args: string[], cwd: string) {
  const start = performance.now();
  const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  const whole = performance.now() - start;
  if (r.status !== 0) throw new Error(`${args.join(' ')} failed:\n${r.stdout}\n${r.stderr}`);
  return { stdout: r.stdout, whole };
}

interface Sample { perTest: number; whole: number }

function onReplica(): Sample {
  const report = join(tmp, 'vitest.json');
  const { whole } = time([join(root, 'node_modules/vitest/vitest.mjs'), 'run', '--reporter=json', `--outputFile=${report}`], example);
  const files: { assertionResults: { duration: number }[] }[] = JSON.parse(readFileSync(report, 'utf8')).testResults;
  const durations = files.flatMap((f) => f.assertionResults.map((t) => t.duration));
  if (durations.length !== TESTS) throw new Error(`the example has ${durations.length} tests, bench/playwright.ts has ${TESTS}`);
  return { perTest: durations.reduce((a, b) => a + b) / TESTS, whole };
}

function inChrome(mode: 'fresh' | 'shared'): Sample {
  const { stdout, whole } = time(['--import', 'tsx', join(root, 'bench/playwright.ts'), mode, tmp], root);
  return { perTest: Number(stdout) / TESTS, whole };
}

const median = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b);
  return (v[Math.floor((v.length - 1) / 2)] + v[Math.ceil((v.length - 1) / 2)]) / 2;
};

const setups: [name: string, sample: () => Sample][] = [
  ['webext-replica (Vitest)', onReplica],
  ['Playwright, one Chrome for all tests', () => inChrome('shared')],
  ['Playwright, a fresh Chrome per test', () => inChrome('fresh')],
];

try {
  await buildExtension();
  const samples = setups.map((): Sample[] => []);
  // The setups take turns, so a slow spell of the machine hits all of them. Round 0 warms the
  // disk caches and isn't counted.
  for (let round = 0; round <= runs; round++) {
    setups.forEach(([, sample], i) => {
      const s = sample();
      if (round) samples[i].push(s);
    });
    console.error(round ? `round ${round}/${runs}` : 'warm-up');
  }
  const rows = samples.map((s) => ({ perTest: median(s.map((x) => x.perTest)), whole: median(s.map((x) => x.whole)) }));
  const version = spawnSync(process.env.CHROME_PATH || chromium.executablePath(), ['--version'], { encoding: 'utf8' }).stdout?.trim();
  console.log(`\n${TESTS} tests, median of ${runs} runs, ${cpus().length} CPUs, Node ${process.versions.node}, headless ${version}\n`);
  console.log('| | Per test | Whole run, with startup |\n| --- | --- | --- |');
  rows.forEach((r, i) => {
    const slower = (key: keyof Sample) => (i ? ` (${(r[key] / rows[0][key]).toFixed(1)}×)` : '');
    console.log(`| ${setups[i][0]} | ${Math.round(r.perTest)} ms${slower('perTest')} | ${(r.whole / 1000).toFixed(1)} s${slower('whole')} |`);
  });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
