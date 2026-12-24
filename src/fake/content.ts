/**
 * Content scripts. Each document a manifest content script matches gets its own context,
 * `content:<tabId>:<documentId>`, created when the page finishes loading (document_idle;
 * document_start when it commits, document_end when it has parsed) and destroyed when the tab navigates away
 * or closes (cases/content/sender-and-navigation). The script itself is a loader the test
 * registers for the manifest's js path (the vitest plugin's `contentScripts` option).
 */
import { matchPattern, type Browser, type TabState } from './browser.js';
import { runUserScriptSource } from './userscripts.js';
import { randomDocumentId } from './tabs.js';

export type ContentLoader = () => unknown | Promise<unknown>;

export interface ContentDoc {
  userWorldMessaging: Map<string, boolean>;
  context: string;
  tabId: number;
  frameId: number;
  documentId: string;
  url: string;
}

interface ManifestContentScript {
  matches?: string[];
  exclude_matches?: string[];
  js?: string[];
  run_at?: 'document_start' | 'document_end' | 'document_idle';
  world?: 'ISOLATED' | 'MAIN';
}

/** A script registered with scripting.registerContentScripts (cases/scripting/registered, scripting/register-options). */
export interface RegisteredScript {
  id: string;
  matches?: string[];
  excludeMatches?: string[];
  js?: string[];
  css?: string[];
  allFrames?: boolean;
  matchOriginAsFallback?: boolean;
  persistAcrossSessions?: boolean;
  runAt?: 'document_start' | 'document_end' | 'document_idle';
  world?: 'ISOLATED' | 'MAIN';
}

/** A script registered with chrome.userScripts.register (cases/userScripts/register). */
export interface UserScript {
  id: string;
  matches?: string[];
  excludeMatches?: string[];
  includeGlobs?: string[];
  excludeGlobs?: string[];
  js: Array<{ code?: string; file?: string }>;
  allFrames?: boolean;
  runAt?: 'document_start' | 'document_end' | 'document_idle';
  world?: 'USER_SCRIPT' | 'MAIN';
  worldId?: string;
}

export const isContentContext = (c: string) => c.startsWith('content:');

/** Whether code runs in the page's own world, which has none of the extension's chrome.* (scripting/register-injects). */
export const isMainWorld = (c: string) => c.startsWith('main:');

export class ContentScripts {
  readonly loaders = new Map<string, ContentLoader>();
  readonly docs = new Map<string, ContentDoc>();
  /** Dynamically registered scripts, in registration order. */
  readonly registered = new Map<string, RegisteredScript>();
  readonly userWorlds = new Map<string, chrome.userScripts.WorldProperties>();
  /** chrome.userScripts registrations; their `file` sources inject like content scripts. */
  readonly userScripts = new Map<string, UserScript>();
  /**
   * The order their IDs run in, which isn't the registry's (cases/userScripts/update-injects):
   * the scripts of one register or update call go to the end, sorted by ID.
   */
  userScriptOrder: string[] = [];

  constructor(private b: Browser) {}

  register(js: string, loader: ContentLoader) {
    this.loaders.set(js.replace(/^\.?\//, ''), loader);
  }

  private scripts(): ManifestContentScript[] {
    const fromManifest = (this.b.manifest.content_scripts as ManifestContentScript[] | undefined) ?? [];
    const dynamic = [...this.registered.values()].map((r) => ({ matches: r.matches, exclude_matches: r.excludeMatches, js: r.js, run_at: r.runAt, world: r.world }));
    return [...fromManifest, ...dynamic];
  }

  /** The content-script context of the tab's current document (created on first use). */
  docFor(t: TabState): ContentDoc {
    let d = [...this.docs.values()].find((x) => x.tabId === t.id && x.url === t.url);
    if (!d) {
      const documentId = (t.documentId ??= randomDocumentId());
      d = { userWorldMessaging: new Map(), context: `content:${t.id}:${documentId}`, tabId: t.id, frameId: 0, documentId, url: t.url };
      this.docs.set(d.context, d);
    }
    return d;
  }

  /** Contexts of the documents in a tab (frame 0 only: the fake has no subframes). */
  contextsOf(tabId: number, frameId?: number): string[] {
    return [...this.docs.values()].filter((d) => d.tabId === tabId && (frameId === undefined || d.frameId === frameId)).map((d) => d.context);
  }

  doc(context: string): ContentDoc | undefined {
    return this.docs.get(context);
  }

  /** The tab's document went away (navigation or close): its scripts and their channels go too. */
  destroy(tabId: number) {
    for (const d of [...this.docs.values()]) {
      if (d.tabId !== tabId) continue;
      this.docs.delete(d.context);
      for (const ev of this.b.allEvents()) ev.dropContext(d.context);
      this.b.contextGone(d.context);
    }
  }

  /**
   * Inject the content scripts that match the tab's URL for this point in the load.
   * scripting/register-injects: only a document_start script runs while the page is parsing.
   */
  inject(t: TabState, phase: 'document_start' | 'document_end' | 'document_idle') {
    const atPhase = (at = 'document_idle') => at === phase;
    const matches = (patterns?: string[]) => patterns?.some((p) => matchPattern(p, t.url));
    const loadFile = (file: string, world?: string) => {
      const loader = this.loaders.get(file.replace(/^\.?\//, ''));
      if (!loader) return;
      const doc = this.docFor(t).context;
      const ctx = world === 'MAIN' ? `main:${doc}` : doc;
      this.b.track(Promise.resolve(this.b.runIn(ctx, async () => await loader())));
    };
    for (const cs of this.scripts()) {
      if (!atPhase(cs.run_at) || !matches(cs.matches) || matches(cs.exclude_matches)) continue;
      for (const file of cs.js ?? []) loadFile(file, cs.world);
    }
    // userScripts/navigation: either inclusion selects the URL and either exclusion vetoes it.
    const globMatches = (globs?: string[]) => globs?.some((glob) => {
      const literal = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
      const pattern = literal.replaceAll('*', '.*').replaceAll('?', '.');
      return new RegExp('^' + pattern + '$').test(t.url);
    });
    for (const id of this.userScriptOrder) {
      const script = this.userScripts.get(id);
      if (!script) continue;
      if (!atPhase(script.runAt) || !(matches(script.matches) || globMatches(script.includeGlobs))) continue;
      if (matches(script.excludeMatches) || globMatches(script.excludeGlobs)) continue;
      for (const source of script.js) {
        const result = runUserScriptSource(this.b, this.docFor(t), source, script);
        if (source.file !== undefined) this.b.track(result);
        // Chrome ignores a registered inline script's completion value, including a rejected promise.
        else void result.catch(() => {});
      }
    }
  }
}
