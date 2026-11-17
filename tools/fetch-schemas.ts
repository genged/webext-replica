/**
 * Vendors Chromium's extension API schemas for the recorded Chrome version.
 *   npx tsx tools/fetch-schemas.ts [version]
 * Used by the fake's argument validation and by the coverage gate.
 */
import { writeFileSync } from 'node:fs';
import { readVersion } from './recordings-lib.js';
import { convertWebIdl } from './webidl.js';

const root = new URL('..', import.meta.url).pathname;
const version = process.argv[2] ?? readVersion(root + 'recordings').chrome;
const FILES: Record<string, string> = {
  tabs: 'chrome/common/extensions/api/tabs.json',
  windows: 'chrome/common/extensions/api/windows.json',
  storage: 'extensions/common/api/storage.json',
  runtime: 'extensions/common/api/runtime.json',
  action: 'chrome/common/extensions/api/action.json',
  permissions: 'chrome/common/extensions/api/permissions.json',
  alarms: 'extensions/common/api/alarms.webidl',
  notifications: 'chrome/common/extensions/api/notifications.webidl',
};
const stripComments = (s: string) => s.replace(/^\s*\/\/.*$/gm, '');
for (const [ns, path] of Object.entries(FILES)) {
  const url = `https://raw.githubusercontent.com/chromium/chromium/${version}/${path}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const text = await res.text();
  const json = path.endsWith('.webidl') ? [convertWebIdl(ns, text)] : JSON.parse(stripComments(text));
  writeFileSync(`${root}schemas/${ns}.json`, JSON.stringify({ source: url, schema: json }, null, 1) + '\n');
  console.log(`schemas/${ns}.json`);
}
