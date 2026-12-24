/**
 * chrome.userScripts, measured by cases/userScripts/register, userScripts/update-options,
 * userScripts/update-injects, userScripts/execute,
 * userScripts/targets and userScripts/inject-immediately (with "Allow User Scripts" on:
 * BrowserOptions.userScriptsEnabled). Scripts given as `file` run the content script loader
 * registered for that path; inline code uses the document's user-script messaging context.
 */
import type { Browser } from './browser.js';
import type { ContentDoc, UserScript } from './content.js';
import { deliver, senderFor } from './runtime.js';
import { openPort } from './ports.js';
import { WORKER } from './context.js';
import { canonicalPatterns, documentLoaded, extensionFileExists, registeredPath, targetDocument, type InjectionTarget } from './scripting.js';

/**
 * userScripts/execute: run user script code in a document's user script world and give its
 * completion value (a promise is awaited; a throw gives null). The world's chrome has
 * runtime.sendMessage/connect only when the world was configured with messaging before it
 * was created (the replica has no DOM: code that touches the page fails).
 */
export async function runUserScriptSource(
  b: Browser, doc: ContentDoc, source: UserScript['js'][number], options: { world?: string; worldId?: string },
): Promise<unknown> {
  // userScripts/execute and userScripts/navigation share a world's configuration within a document.
  const docContext = doc.context;
  const worldId = options.worldId ?? '';
  const main = options.world === 'MAIN';
  if (!main && !doc.userWorldMessaging.has(worldId)) {
    doc.userWorldMessaging.set(worldId, !!b.content.userWorlds.get(worldId)?.messaging);
  }
  if (source.file !== undefined) {
    const loader = b.content.loaders.get(source.file.replace(/^\.?\//, ''));
    return loader ? b.runIn(docContext, loader) : null;
  }
  const messaging = !main && doc.userWorldMessaging.get(worldId);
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
  return b.runIn(from, async () => await new Function('chrome', `return eval(${JSON.stringify(source.code)})`)(scope));
}

export function createUserScriptsApi(b: Browser) {
  const reg = b.content.userScripts;
  const worlds = b.content.userWorlds;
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
  /** userScripts/update-options: the whole list's IDs are checked before anything else. */
  const checkIds = (scripts: UserScript[]) => {
    const ids = new Set<string>();
    for (const { id } of scripts) {
      if (!id) throw new Error("Script's ID must not be empty");
      if (id.startsWith('_')) throw new Error(`Script's ID '${id}' must not start with '_'`);
      if (ids.has(id)) throw new Error(`Duplicate script ID '${id}'`);
      ids.add(id);
    }
  };
  /**
   * The script as the registry keeps it, or the first mistake in it, in the order
   * userScripts/update-options measured. Patterns are rewritten, sorted and without duplicates;
   * an empty excludeMatches, includeGlobs, excludeGlobs or worldId is dropped.
   */
  const normalize = (u: UserScript): UserScript => {
    if (!u.matches) throw new Error(`User script with ID '${u.id}' must specify 'matches'.`);
    if (!u.js?.length) throw new Error(`User script with ID '${u.id}' must specify at least one js source.`);
    for (const s of u.js) {
      if ((s.code === undefined) === (s.file === undefined)) throw new Error(`User script with ID '${u.id}' must specify exactly one of 'code' or 'file' as a js source.`);
    }
    if (u.worldId !== undefined) {
      // Even an empty worldId is refused beside MAIN.
      if (u.world === 'MAIN') throw new Error('World ID can only be specified for USER_SCRIPT worlds.');
      if (u.worldId.startsWith('_')) throw new Error("World IDs beginning with '_' are reserved.");
      if (u.worldId.length > 256) throw new Error('World IDs must be at most 256 characters.');
    }
    if (!u.matches.length) throw new Error(`Script with ID '${u.id}' must specify at least one match.`);
    const matches = canonicalPatterns(u.id, 'matches', u.matches);
    const excludeMatches = canonicalPatterns(u.id, 'exclude_matches', u.excludeMatches ?? []);
    return {
      ...u,
      matches,
      excludeMatches: excludeMatches.length ? excludeMatches : undefined,
      includeGlobs: u.includeGlobs?.length ? u.includeGlobs : undefined,
      excludeGlobs: u.excludeGlobs?.length ? u.excludeGlobs : undefined,
      js: u.js.map((s) => (s.file === undefined ? s : { file: registeredPath(s.file) })),
      worldId: u.worldId || undefined,
    };
  };
  /** Check the files of every script, then put them all at the end. Nothing changes if one is refused. */
  const store = (scripts: UserScript[]) => {
    for (const u of scripts) {
      for (const { file } of u.js) if (file && !extensionFileExists(b, file)) throw new Error(`Could not load javascript '${file}' for script.`);
    }
    // userScripts/update-injects: getScripts lists the scripts of one call as the call did, but
    // they run sorted by ID. Both put updated scripts after the others.
    const ids = scripts.map((u) => u.id);
    for (const u of scripts) {
      reg.delete(u.id);
      reg.set(u.id, u);
    }
    b.content.userScriptOrder = [...b.content.userScriptOrder.filter((id) => !ids.includes(id)), ...ids.sort()];
  };
  return {
    register: b.api('userScripts', 'register', (scripts: UserScript[]) => {
      checkIds(scripts);
      for (const { id } of scripts) if (reg.has(id)) throw new Error(`Duplicate script ID '${id}'`);
      store(scripts.map((u) => normalize(structuredClone(u))));
      return undefined;
    }),
    getScripts: b.api('userScripts', 'getScripts', (f: { ids?: string[] } = {}) => [...reg.values()].filter((u) => !f?.ids || f.ids.includes(u.id)).map(view)),
    update: b.api('userScripts', 'update', (scripts: UserScript[]) => {
      checkIds(scripts);
      for (const { id } of scripts) if (!reg.has(id)) throw new Error(`Script with ID '${id}' does not exist or is not fully registered`);
      // userScripts/update-options: an option left out keeps its value. includeGlobs and
      // excludeGlobs are accepted and ignored: the script keeps the globs it was registered with.
      store(scripts.map((u) => {
        const old = reg.get(u.id)!;
        return normalize({ ...old, ...structuredClone(u), includeGlobs: old.includeGlobs, excludeGlobs: old.excludeGlobs });
      }));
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
    execute: b.api('userScripts', 'execute', async (inj: { target: InjectionTarget; js: Array<{ code?: string; file?: string }>; world?: string; worldId?: string; injectImmediately?: boolean }) => {
      // userScripts/targets: the sources, the world and the files are checked before the target.
      if (!inj.js?.length) throw new Error('User script must specify at least one js source.');
      for (const s of inj.js) if ((s.code === undefined) === (s.file === undefined)) throw new Error("User script must specify exactly one of 'code' or 'file' as a js source.");
      if (inj.worldId !== undefined && inj.world === 'MAIN') throw new Error('World ID can only be specified for USER_SCRIPT worlds.');
      for (const s of inj.js) if (s.file !== undefined && !extensionFileExists(b, s.file)) throw new Error(`Could not load file: '${s.file}'.`);
      // userScripts/targets: the same target rules as scripting.executeScript.
      const target = targetDocument(b, inj.target);
      if (!target) return [];
      await documentLoaded(target.tab, inj.injectImmediately);
      const doc = b.content.docFor(target.tab);
      let result: unknown = null;
      for (const s of inj.js) {
        try {
          result = await runUserScriptSource(b, doc, s, inj);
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
