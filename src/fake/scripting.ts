/**
 * chrome.scripting, measured by cases/scripting/execute, scripting/targets,
 * scripting/inject-immediately, scripting/registered, scripting/register-options,
 * scripting/register-injects, scripting/update-validates and scripting/update-options.
 * An injected function runs in the tab's content-script context (so its chrome calls come
 * from the tab); `files` run the content script loader registered for that path.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, TabState } from './browser.js';
import type { ContentDoc, RegisteredScript } from './content.js';
import { canonicalPattern } from './match-pattern.js';

export interface InjectionTarget {
  tabId: number;
  frameIds?: number[];
  documentIds?: string[];
  allFrames?: boolean;
}

/** A document ID as Chrome writes one: 32 hex digits, not all zero (scripting/execute, webNavigation/get-frame). */
export const validDocumentId = (id: string) => /^[a-f0-9]{32}$/i.test(id) && id !== '0'.repeat(32);

/**
 * The document an injection targets, or Chrome's error for the target, checked in the order
 * scripting/targets and userScripts/targets measured: the tab, then selectors that exclude
 * each other, then each frame and each document. `undefined` for an empty frame or document
 * list: the call succeeds and injects nowhere. The fake has one frame per tab, so every
 * target that passes is the tab's current document.
 */
export function targetDocument(b: Browser, target: InjectionTarget): { tab: TabState; doc: ContentDoc } | undefined {
  const t = b.tabs.get(target.tabId);
  if (!t) throw new Error(`No tab with id: ${target.tabId}`); // no period, unlike tabs.*
  const { documentIds, frameIds, allFrames } = target;
  // scripting/targets: with all three, this is the error.
  if (allFrames && (documentIds || frameIds)) throw new Error("Cannot specify 'allFrames' if either 'frameIds' or 'documentIds' is specified.");
  if (documentIds && frameIds) throw new Error("Cannot specify both 'frameIds' and 'documentIds'.");
  for (const f of frameIds ?? []) if (f !== 0) throw new Error(`No frame with id ${f} in tab with id ${target.tabId}`);
  // scripting/execute: the New Tab page is chrome://newtab/.
  const url = t.url || t.pendingUrl || '';
  if (url.startsWith('chrome://')) throw new Error('Cannot access a chrome:// URL');
  if (documentIds?.length === 0 || frameIds?.length === 0) return undefined;
  const doc = b.content.docFor(t);
  for (const id of documentIds ?? []) {
    if (!validDocumentId(id)) throw new Error(`Invalid document id ${id}`);
    // An earlier document of the tab is as unknown as an ID Chrome never gave out.
    if (id.toUpperCase() !== doc.documentId) throw new Error(`No document with id ${id} in tab with id ${t.id}`);
  }
  return { tab: t, doc };
}

/**
 * scripting/inject-immediately, userScripts/inject-immediately: an injection into a document
 * that is still loading waits until it has loaded, unless injectImmediately is set. (A tab
 * that closes while an injection waits is not measured: the injection stays pending.)
 */
export function documentLoaded(t: TabState, injectImmediately?: boolean): Promise<void> {
  const loading = t.loading;
  if (injectImmediately || !loading?.committed) return Promise.resolve();
  return new Promise((resolve) => (loading.idle ??= []).push(resolve));
}

/** Whether the extension has this file: a registered loader, or a file under extensionRoot. */
export function extensionFileExists(b: Browser, file: string): boolean {
  const rel = file.replace(/^\.?\//, '');
  return b.content.loaders.has(rel) || (!!b.options.extensionRoot && existsSync(join(b.options.extensionRoot, rel)));
}

/**
 * The patterns of a registered script as Chrome keeps them: rewritten, sorted and without
 * duplicates (scripting/register-options, userScripts/update-options).
 */
export function canonicalPatterns(id: string, key: 'matches' | 'exclude_matches', list: string[]): string[] {
  const parsed = list.map((p, i) => {
    try {
      return canonicalPattern(p);
    } catch (e) {
      throw new Error(`Script with ID '${id}' has invalid value for ${key}[${i}]: ${(e as Error).message}`);
    }
  });
  return [...new Set(parsed)].sort();
}

/**
 * The path of a registered script's file as Chrome keeps it. scripting/register-options,
 * userScripts/update-options: one leading slash is dropped; a path that climbs ('..'), has a
 * query or still starts with a slash is accepted and comes back empty.
 */
export function registeredPath(file: string): string {
  const f = file.replace(/^\//, '');
  return f.startsWith('/') || f.includes('?') || f.split('/').includes('..') ? '' : f;
}

export function createScriptingApi(b: Browser) {
  const reg = b.content.registered;

  const checkFiles = (files: string[]) => {
    for (const f of files) if (!extensionFileExists(b, f)) throw new Error(`Could not load file: '${f}'.`);
  };
  /** scripting/targets: a style sheet list is checked before it is read, so removeCSS (which reads nothing) checks only this much. */
  const checkCssFileNames = (files: string[]) => {
    if (!files.length) throw new Error('At least one file must be specified.');
    for (const f of files) {
      if (!/\.css$/i.test(f)) throw new Error(`Could not load file '${f}' for content script, content script style sheets can only be loaded from supported style sheet files such as .css files.`);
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
  /**
   * scripting/register-options, scripting/update-validates: the whole list's IDs are checked
   * first, then each script (normalizeScript), then that every file is there (checkScriptFiles).
   * Nothing changes unless all of it passes.
   */
  const checkIds = (scripts: RegisteredScript[], checkId: (id: string) => void) => {
    const ids = new Set<string>();
    for (const { id } of scripts) {
      if (!id) throw new Error("Script's ID must not be empty");
      if (id.startsWith('_')) throw new Error(`Script's ID '${id}' must not start with '_'`);
      if (ids.has(id)) throw new Error(`Duplicate script ID '${id}'`);
      checkId(id);
      ids.add(id);
    }
  };
  /** The script as the registry keeps it: patterns rewritten, sorted and without duplicates, empty lists dropped. */
  const normalizeScript = (s: RegisteredScript): RegisteredScript => {
    if (!s.matches) throw new Error(`Script with ID '${s.id}' must specify 'matches'.`);
    if (!s.js?.length && !s.css?.length) throw new Error(`Script with ID '${s.id}' must specify at least one js or css file.`);
    if (!s.matches.length) throw new Error(`Script with ID '${s.id}' must specify at least one match.`);
    const matches = canonicalPatterns(s.id, 'matches', s.matches);
    const excludeMatches = canonicalPatterns(s.id, 'exclude_matches', s.excludeMatches ?? []);
    if (s.matchOriginAsFallback && matches.some((p) => p !== '<all_urls>' && !/^[^/]*\/\/[^/]*\/\*$/.test(p))) {
      throw new Error("The path component for scripts with 'match_origin_as_fallback' must be '*'.");
    }
    const files = (list?: string[]) => (list?.length ? list.map(registeredPath) : undefined);
    return { ...s, matches, excludeMatches: excludeMatches.length ? excludeMatches : undefined, js: files(s.js), css: files(s.css) };
  };
  const checkScriptFiles = (scripts: RegisteredScript[]) => {
    for (const s of scripts) {
      for (const f of s.js ?? []) if (f && !extensionFileExists(b, f)) throw new Error(`Could not load javascript '${f}' for script.`);
      for (const f of s.css ?? []) if (f && !extensionFileExists(b, f)) throw new Error(`Could not load css '${f}' for script.`);
    }
  };

  return {
    executeScript: b.api('scripting', 'executeScript', async (inj: { target: InjectionTarget; func?: (...a: unknown[]) => unknown; files?: string[]; args?: unknown[]; world?: string; injectImmediately?: boolean }) => {
      exactlyOne(inj.func, inj.files, "'func' and 'files'", false);
      // scripting/files: an empty list is refused, as insertCSS refuses one.
      if (inj.files && !inj.files.length) throw new Error('At least one file must be specified.');
      // scripting/targets: a missing file is reported before anything about the target.
      if (inj.files) checkFiles(inj.files);
      // scripting/execute: validate the whole target list before invoking a loader or function.
      const target = targetDocument(b, inj.target);
      if (!target) return [];
      await documentLoaded(target.tab, inj.injectImmediately);
      const doc = b.content.docFor(target.tab);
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
    // The fake has no styles: both check their arguments and resolve (`origin` changes nothing to see).
    insertCSS: b.api('scripting', 'insertCSS', (inj: { target: InjectionTarget; css?: string; files?: string[] }) => {
      exactlyOne(inj.css, inj.files, "'css' and 'files'", true);
      // scripting/targets: the files are checked and read first, then the target.
      if (inj.files) {
        checkCssFileNames(inj.files);
        checkFiles(inj.files);
      }
      targetDocument(b, inj.target);
      return undefined;
    }),
    removeCSS: b.api('scripting', 'removeCSS', (inj: { target: InjectionTarget; css?: string; files?: string[] }) => {
      exactlyOne(inj.css, inj.files, "'css' and 'files'", true);
      // scripting/targets: here the target comes first, and a file that doesn't exist is fine.
      targetDocument(b, inj.target);
      if (inj.files) checkCssFileNames(inj.files);
      return undefined;
    }),
    registerContentScripts: b.api('scripting', 'registerContentScripts', (scripts: RegisteredScript[]) => {
      checkIds(scripts, (id) => {
        if (reg.has(id)) throw new Error(`Duplicate script ID '${id}'`);
      });
      const next = scripts.map(normalizeScript);
      checkScriptFiles(next);
      for (const s of next) reg.set(s.id, structuredClone(s));
      return undefined;
    }),
    getRegisteredContentScripts: b.api('scripting', 'getRegisteredContentScripts', (filter: { ids?: string[] } = {}) =>
      [...reg.values()].filter((r) => !filter?.ids || filter.ids.includes(r.id)).map(publicView),
    ),
    updateContentScripts: b.api('scripting', 'updateContentScripts', (scripts: RegisteredScript[]) => {
      checkIds(scripts, (id) => {
        if (!reg.has(id)) throw new Error(`Script with ID '${id}' does not exist or is not fully registered`);
      });
      // scripting/registered: an update that doesn't mention persistAcrossSessions turns it off.
      // scripting/update-options: every other option left out keeps its value, and `world` is
      // ignored: the script stays in the world it was registered with.
      const next = scripts.map((s) => {
        const old = reg.get(s.id)!;
        return normalizeScript({ ...old, ...structuredClone(s), world: old.world, persistAcrossSessions: s.persistAcrossSessions ?? false });
      });
      checkScriptFiles(next);
      // scripting/update-validates: an updated script moves to the end of the list.
      for (const s of next) {
        reg.delete(s.id);
        reg.set(s.id, s);
      }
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
