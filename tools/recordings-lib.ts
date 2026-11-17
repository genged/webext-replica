/**
 * Recordings: one normalized trace per case in recordings/<case>.json, plus
 * recordings/chrome-version.json naming the Chrome version they were recorded with and a
 * hash of every recording. Only the recorder writes them; the recordings gate recomputes
 * the hash.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export const VERSION_FILE = 'chrome-version.json';

export function recordingFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.json') && p !== join(dir, VERSION_FILE)) out.push(p);
    }
  };
  walk(dir);
  return out;
}

export function hashRecordings(dir: string): string {
  const h = createHash('sha256');
  for (const f of recordingFiles(dir)) {
    h.update(relative(dir, f));
    h.update('\0');
    h.update(readFileSync(f));
    h.update('\0');
  }
  return h.digest('hex');
}

export interface ChromeVersion {
  chrome: string;
  sha256: string;
  cases: number;
}

export function versionFileFor(dir: string, chrome: string): string {
  const v: ChromeVersion = { chrome, sha256: hashRecordings(dir), cases: recordingFiles(dir).length };
  return JSON.stringify(v, null, 2) + '\n';
}

export function readVersion(dir: string): ChromeVersion {
  return JSON.parse(readFileSync(join(dir, VERSION_FILE), 'utf8'));
}
