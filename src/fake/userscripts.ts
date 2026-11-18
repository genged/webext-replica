/**
 * chrome.userScripts, measured by cases/userScripts/register (with "Allow User Scripts" on:
 * BrowserOptions.userScriptsEnabled). Scripts given as `file` run the content script loader
 * registered for that path; `code` strings are kept but never run (the replica has no page).
 */
import type { Browser } from './browser.js';
import type { UserScript } from './content.js';
import { deliver, senderFor } from './runtime.js';
import { openPort } from './ports.js';
import { WORKER } from './context.js';

/**
 * userScripts/execute: run user script code in a document's user script world and give its
 * completion value (a promise is awaited; a throw gives null). The world's chrome has
 * runtime.sendMessage/connect only when the world was configured with messaging before it
 * was created (the replica has no DOM: code that touches the page fails).
 */
function runUserCode(b: Browser, docContext: string, code: string, messaging: boolean, main: boolean): Promise<unknown> {
  const from = `userscript:${docContext}`;
  const sender = () => senderFor(b, docContext, { toContentScript: false });
  const toExtension = (c: string) => c === WORKER || c.startsWith('page:');
  const runtime = messaging
    ? {
        id: b.extensionId,
        sendMessage: (message: unknown) => deliver(b, 'runtime.onUserScriptMessage', from, message, sender(), toExtension),
        connect: (o: { name?: string } = {}) => openPort(b, from, o.name ?? '', toExtension, sender(), 'runtime.onUserScriptConnect'),
      }
    : undefined;
  const scope = main ? {} : { runtime };
  return b.runIn(from, async () => await new Function('chrome', `return eval(${JSON.stringify(code)})`)(scope));
}

export function createUserScriptsApi(b: Browser) {
  const reg = b.content.userScripts;
  const worlds = new Map<string, Record<string, unknown>>();
  /** A document's user script world keeps the configuration it was created with. */
  const createdWith = new Map<string, boolean>();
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
    execute: b.api('userScripts', 'execute', async (inj: { target: { tabId: number; frameIds?: number[] }; js: Array<{ code?: string; file?: string }>; world?: string }) => {
      const t = b.tabs.get(inj.target.tabId);
      if (!t) throw new Error(`No tab with id: ${inj.target.tabId}`);
      if (!inj.js?.length) throw new Error('User script must specify at least one js source.');
      for (const s of inj.js) if ((s.code === undefined) === (s.file === undefined)) throw new Error("User script must specify exactly one of 'code' or 'file' as a js source.");
      const doc = b.content.docFor(t);
      if (!createdWith.has(doc.documentId)) createdWith.set(doc.documentId, !!worlds.get('')?.messaging);
      let result: unknown = null;
      for (const s of inj.js) {
        try {
          if (s.code !== undefined) result = await runUserCode(b, doc.context, s.code, createdWith.get(doc.documentId)!, inj.world === 'MAIN');
          else {
            const loader = b.content.loaders.get(s.file!.replace(/^\.?\//, ''));
            result = loader ? await b.runIn(doc.context, async () => await loader()) : null;
          }
        } catch {
          result = null;
        }
      }
      return [{ documentId: doc.documentId, frameId: 0, result: result === undefined ? null : JSON.parse(JSON.stringify(result) ?? 'null') }];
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
