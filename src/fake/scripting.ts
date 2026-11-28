/**
 * chrome.scripting, measured by cases/scripting/execute and cases/scripting/registered.
 * An injected function runs in the tab's content-script context (so its chrome calls come
 * from the tab); `files` run the content script loader registered for that path.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, TabState } from './browser.js';
import type { RegisteredScript } from './content.js';

interface Target {
  tabId: number;
  frameIds?: number[];
  documentIds?: string[];
  allFrames?: boolean;
}

export function createScriptingApi(b: Browser) {
  const reg = b.content.registered;

  /** The tab an injection targets, or Chrome's error for it. */
  const targetTab = (target: Target): TabState => {
    const t = b.tabs.get(target.tabId);
    if (!t) throw new Error(`No tab with id: ${target.tabId}`); // no period, unlike tabs.*
    for (const f of target.frameIds ?? []) if (f !== 0) throw new Error(`No frame with id ${f} in tab with id ${target.tabId}`);
    // scripting/execute: the New Tab page is chrome://newtab/.
    const url = t.url || t.pendingUrl || '';
    if (url.startsWith('chrome://')) throw new Error('Cannot access a chrome:// URL');
    return t;
  };
  const checkFiles = (files: string[]) => {
    for (const f of files) {
      const rel = f.replace(/^\.?\//, '');
      const known = b.content.loaders.has(rel) || (b.options.extensionRoot && existsSync(join(b.options.extensionRoot, rel)));
      if (!known) throw new Error(`Could not load file: '${f}'.`);
    }
  };
  const exactlyOne = (a: unknown, bb: unknown, names: string, period: boolean) => {
    if ((a === undefined) === (bb === undefined)) throw new Error(`Exactly one of ${names} must be specified${period ? '.' : ''}`);
  };

  const publicView = (r: RegisteredScript) => ({
    allFrames: r.allFrames ?? false,
    ...(r.css ? { css: r.css } : {}),
    ...(r.excludeMatches ? { excludeMatches: r.excludeMatches } : {}),
    id: r.id,
    ...(r.js ? { js: r.js } : {}),
    matchOriginAsFallback: r.matchOriginAsFallback ?? false,
    ...(r.matches ? { matches: r.matches } : {}),
    persistAcrossSessions: r.persistAcrossSessions ?? true,
    runAt: r.runAt ?? 'document_idle',
    world: r.world ?? 'ISOLATED',
  });
  const validateScript = (s: RegisteredScript) => {
    if (s.id.startsWith('_')) throw new Error(`Script's ID '${s.id}' must not start with '_'`);
    if (!s.js?.length && !s.css?.length) throw new Error(`Script with ID '${s.id}' must specify at least one js or css file.`);
  };

  return {
    executeScript: b.api('scripting', 'executeScript', async (inj: { target: Target; func?: (...a: unknown[]) => unknown; files?: string[]; args?: unknown[]; world?: string }) => {
      exactlyOne(inj.func, inj.files, "'func' and 'files'", false);
      // scripting/execute: explicit document targets are exclusive with frame selectors.
      const { documentIds, frameIds, allFrames } = inj.target;
      if (documentIds && frameIds) throw new Error("Cannot specify both 'frameIds' and 'documentIds'.");
      if (allFrames && (documentIds || frameIds)) throw new Error("Cannot specify 'allFrames' if either 'frameIds' or 'documentIds' is specified.");
      const t = targetTab(inj.target);
      if (inj.files) checkFiles(inj.files);
      if (documentIds?.length === 0) return [];
      const doc = b.content.docFor(t);
      // scripting/execute: validate the whole target list before invoking a loader or function.
      for (const id of documentIds ?? []) {
        if (!/^[a-f0-9]{32}$/i.test(id) || id === '0'.repeat(32)) throw new Error(`Invalid document id ${id}`);
        if (id.toUpperCase() !== doc.documentId) throw new Error(`No document with id ${id} in tab with id ${t.id}`);
      }
      let result: unknown = null;
      try {
        if (inj.func) {
          const fn = inj.func;
          result = await b.runIn(doc.context, async () => await fn(...structuredClone(inj.args ?? [])));
        } else {
          for (const f of inj.files!) {
            const loader = b.content.loaders.get(f.replace(/^\.?\//, ''));
            if (loader) await b.runIn(doc.context, async () => await loader());
          }
        }
      } catch {
        // scripting/execute: a function that throws gives result null (Chrome logs the error in the page).
        result = null;
      }
      // Results cross a process boundary: JSON-like values; undefined becomes null.
      return [{ documentId: doc.documentId, frameId: 0, result: result === undefined ? null : JSON.parse(JSON.stringify(result) ?? 'null') }];
    }),
    insertCSS: b.api('scripting', 'insertCSS', (inj: { target: Target; css?: string; files?: string[] }) => {
      exactlyOne(inj.css, inj.files, "'css' and 'files'", true);
      targetTab(inj.target);
      if (inj.files) checkFiles(inj.files);
      return undefined;
    }),
    removeCSS: b.api('scripting', 'removeCSS', (inj: { target: Target; css?: string; files?: string[] }) => {
      exactlyOne(inj.css, inj.files, "'css' and 'files'", true);
      targetTab(inj.target);
      return undefined;
    }),
    registerContentScripts: b.api('scripting', 'registerContentScripts', (scripts: RegisteredScript[]) => {
      const ids = new Set<string>();
      for (const s of scripts) {
        if (reg.has(s.id) || ids.has(s.id)) throw new Error(`Duplicate script ID '${s.id}'`);
        ids.add(s.id);
        validateScript(s);
        for (const f of [...(s.js ?? []), ...(s.css ?? [])]) checkFiles([f]);
      }
      for (const s of scripts) reg.set(s.id, structuredClone(s));
      return undefined;
    }),
    getRegisteredContentScripts: b.api('scripting', 'getRegisteredContentScripts', (filter: { ids?: string[] } = {}) =>
      [...reg.values()].filter((r) => !filter?.ids || filter.ids.includes(r.id)).map(publicView),
    ),
    updateContentScripts: b.api('scripting', 'updateContentScripts', (scripts: RegisteredScript[]) => {
      for (const s of scripts) if (!reg.has(s.id)) throw new Error(`Nonexistent script ID '${s.id}'`);
      const next = scripts.map((s) => {
        // scripting/registered: an update that doesn't mention persistAcrossSessions turns it off.
        const merged = { ...reg.get(s.id)!, ...structuredClone(s), persistAcrossSessions: s.persistAcrossSessions ?? false };
        validateScript(merged);
        return merged;
      });
      for (const s of next) reg.set(s.id, s);
      return undefined;
    }),
    unregisterContentScripts: b.api('scripting', 'unregisterContentScripts', (filter?: { ids?: string[] }) => {
      if (!filter?.ids) {
        reg.clear();
        return undefined;
      }
      for (const id of filter.ids) if (!reg.has(id)) throw new Error(`Nonexistent script ID '${id}'`);
      for (const id of filter.ids) reg.delete(id);
      return undefined;
    }),
  };
}
