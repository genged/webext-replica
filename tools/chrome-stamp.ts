/**
 * The recorded Chrome version, as written in the docs. Every "Chrome X.Y.Z.W" or
 * "Chrome for Testing X.Y.Z.W" in these files names the version in
 * recordings/chrome-version.json: tools/spec-sync.ts rewrites them, and the coverage gate
 * fails when one is stale.
 */
export const STAMPED_DOCS = ['SPEC.md', 'README.md'];

export function stampChromeVersion(text: string, chrome: string): string {
  return text.replace(/\b(Chrome(?: for Testing)? )\d+\.\d+\.\d+\.\d+\b/g, `$1${chrome}`);
}
