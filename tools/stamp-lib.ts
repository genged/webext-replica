/**
 * The golden stamp: the Chrome version the goldens were recorded with, plus a hash of
 * every trace file. Only the mandrel writes it. The stamp gate recomputes the hash.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

export function traceFiles(goldensDir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = join(d, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.json')) out.push(p);
    }
  };
  walk(join(goldensDir, 'traces'));
  return out;
}

export function hashGoldens(goldensDir: string): string {
  const h = createHash('sha256');
  for (const f of traceFiles(goldensDir)) {
    h.update(relative(goldensDir, f));
    h.update('\0');
    h.update(readFileSync(f));
    h.update('\0');
  }
  return h.digest('hex');
}

export interface Stamp {
  chrome: string;
  sha256: string;
  cases: number;
}

export function stampFor(goldensDir: string, chrome: string): string {
  const s: Stamp = { chrome, sha256: hashGoldens(goldensDir), cases: traceFiles(goldensDir).length };
  return JSON.stringify(s, null, 2) + '\n';
}

export function readStamp(goldensDir: string): Stamp {
  return JSON.parse(readFileSync(join(goldensDir, 'STAMP'), 'utf8'));
}
