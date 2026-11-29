// Runs the recorder headed: under xvfb-run on Linux without a display, directly elsewhere.
import { spawnSync } from 'node:child_process';

const args = ['tsx', 'recorder/run.ts', ...process.argv.slice(2)];
const needsXvfb = process.platform === 'linux' && !process.env.DISPLAY && process.env.HEADLESS !== '1';
const cmd = needsXvfb ? 'xvfb-run' : 'npx';
// xvfb-run's default screen, with the X server's screensaver off (-s 0). It starts after 10 minutes
// without real input, which a full run reaches: Chrome then reports the screen as locked
// (idle/goes-idle) and shows no notification popups (notifications/click).
const full = needsXvfb ? ['-a', '-s', '-screen 0 1280x1024x24 -s 0', 'npx', ...args] : args;
const r = spawnSync(cmd, full, { stdio: 'inherit' });
if (r.error) {
  console.error(needsXvfb ? 'recorder: xvfb-run not found. Install xvfb, or set HEADLESS=1 (focus cases will not match).' : r.error.message);
  process.exit(1);
}
process.exit(r.status ?? 1);
