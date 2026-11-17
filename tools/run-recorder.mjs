// Runs the recorder headed: under xvfb-run on Linux without a display, directly elsewhere.
import { spawnSync } from 'node:child_process';

const args = ['tsx', 'recorder/run.ts', ...process.argv.slice(2)];
const needsXvfb = process.platform === 'linux' && !process.env.DISPLAY && process.env.HEADLESS !== '1';
const cmd = needsXvfb ? 'xvfb-run' : 'npx';
const full = needsXvfb ? ['-a', 'npx', ...args] : args;
const r = spawnSync(cmd, full, { stdio: 'inherit' });
if (r.error) {
  console.error(needsXvfb ? 'recorder: xvfb-run not found. Install xvfb, or set HEADLESS=1 (focus cases will not match).' : r.error.message);
  process.exit(1);
}
process.exit(r.status ?? 1);
