/**
 * chrome.userScripts, measured by cases/userScripts/register (with "Allow User Scripts" on:
 * BrowserOptions.userScriptsEnabled). Scripts given as `file` run the content script loader
 * registered for that path; `code` strings are kept but never run (the replica has no page).
 */
import type { Browser } from './browser.js';
import type { UserScript } from './content.js';

export function createUserScriptsApi(b: Browser) {
  const reg = b.content.userScripts;
  const worlds = new Map<string, Record<string, unknown>>();
  const view = (u: UserScript) => ({
    allFrames: u.allFrames ?? false,
    ...(u.excludeGlobs ? { excludeGlobs: u.excludeGlobs } : {}),
    ...(u.excludeMatches ? { excludeMatches: u.excludeMatches } : {}),
    id: u.id,
    ...(u.includeGlobs ? { includeGlobs: u.includeGlobs } : {}),
    js: u.js,
    ...(u.matches ? { matches: u.matches } : {}),
    runAt: u.runAt ?? 'document_idle',
    world: u.world ?? 'USER_SCRIPT',
    ...(u.worldId ? { worldId: u.worldId } : {}),
  });
  const check = (u: UserScript) => {
    if (u.id.startsWith('_')) throw new Error(`Script's ID '${u.id}' must not start with '_'`);
    if (!u.js?.length) throw new Error(`User script with ID '${u.id}' must specify at least one js source.`);
    for (const s of u.js) {
      if ((s.code === undefined) === (s.file === undefined)) throw new Error(`User script with ID '${u.id}' must specify exactly one of 'code' or 'file' as a js source.`);
    }
  };
  return {
    register: b.api('userScripts', 'register', (scripts: UserScript[]) => {
      const ids = new Set<string>();
      for (const u of scripts) {
        if (reg.has(u.id) || ids.has(u.id)) throw new Error(`Duplicate script ID '${u.id}'`);
        ids.add(u.id);
        check(u);
      }
      for (const u of scripts) reg.set(u.id, structuredClone(u));
      return undefined;
    }),
    getScripts: b.api('userScripts', 'getScripts', (f: { ids?: string[] } = {}) => [...reg.values()].filter((u) => !f?.ids || f.ids.includes(u.id)).map(view)),
    update: b.api('userScripts', 'update', (scripts: UserScript[]) => {
      for (const u of scripts) if (!reg.has(u.id)) throw new Error(`Script with ID '${u.id}' does not exist or is not fully registered`);
      const next = scripts.map((u) => ({ ...reg.get(u.id)!, ...structuredClone(u) }));
      next.forEach(check);
      for (const u of next) reg.set(u.id, u);
      return undefined;
    }),
    unregister: b.api('userScripts', 'unregister', (f?: { ids?: string[] }) => {
      if (!f?.ids) {
        reg.clear();
        return undefined;
      }
      for (const id of f.ids) if (!reg.has(id)) throw new Error(`Nonexistent script ID '${id}'`);
      for (const id of f.ids) reg.delete(id);
      return undefined;
    }),
    configureWorld: b.api('userScripts', 'configureWorld', (p: { worldId?: string; csp?: string; messaging?: boolean }) => {
      worlds.set(p.worldId ?? '', structuredClone(p));
      return undefined;
    }),
    getWorldConfigurations: b.api('userScripts', 'getWorldConfigurations', () => [...worlds.values()].map((w) => structuredClone(w))),
    resetWorldConfiguration: b.api('userScripts', 'resetWorldConfiguration', (worldId?: string) => {
      worlds.delete(worldId ?? '');
      return undefined;
    }),
  };
}
