/**
 * Content scripts. Each document a manifest content script matches gets its own context,
 * `content:<tabId>:<documentId>`, created when the page finishes loading (document_idle;
 * document_start/document_end when it commits) and destroyed when the tab navigates away
 * or closes (cases/content/sender-and-navigation). The script itself is a loader the test
 * registers for the manifest's js path (the vitest plugin's `contentScripts` option).
 */
import { matchPattern, type Browser, type TabState } from './browser.js';
import { randomDocumentId } from './tabs.js';

export type ContentLoader = () => unknown | Promise<unknown>;

interface ContentDoc {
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
}

/** A script registered with scripting.registerContentScripts (cases/scripting/registered). */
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

export class ContentScripts {
  readonly loaders = new Map<string, ContentLoader>();
  readonly docs = new Map<string, ContentDoc>();
  /** Dynamically registered scripts, in registration order. */
  readonly registered = new Map<string, RegisteredScript>();
  /** chrome.userScripts registrations; their `file` sources inject like content scripts. */
  readonly userScripts = new Map<string, UserScript>();

  constructor(private b: Browser) {}

  register(js: string, loader: ContentLoader) {
    this.loaders.set(js.replace(/^\.?\//, ''), loader);
  }

  private scripts(): ManifestContentScript[] {
    const fromManifest = (this.b.manifest.content_scripts as ManifestContentScript[] | undefined) ?? [];
    const dynamic = [...this.registered.values()].map((r) => ({ matches: r.matches, exclude_matches: r.excludeMatches, js: r.js, run_at: r.runAt }));
    const user = [...this.userScripts.values()].map((u) => ({
      matches: u.matches,
      exclude_matches: u.excludeMatches,
      js: u.js.filter((s) => s.file).map((s) => s.file!),
      run_at: u.runAt,
    }));
    return [...fromManifest, ...dynamic, ...user];
  }

  /** The content-script context of the tab's current document (created on first use). */
  docFor(t: TabState): ContentDoc {
    let d = [...this.docs.values()].find((x) => x.tabId === t.id && x.url === t.url);
    if (!d) {
      const documentId = (t.documentId ??= randomDocumentId());
      d = { context: `content:${t.id}:${documentId}`, tabId: t.id, frameId: 0, documentId, url: t.url };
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

  /** Inject the content scripts that match the tab's URL for this point in the load. */
  inject(t: TabState, phase: 'commit' | 'complete') {
    for (const cs of this.scripts()) {
      const at = cs.run_at ?? 'document_idle';
      if ((phase === 'commit') !== (at !== 'document_idle')) continue;
      if (!(cs.matches ?? []).some((p) => matchPattern(p, t.url))) continue;
      if ((cs.exclude_matches ?? []).some((p) => matchPattern(p, t.url))) continue;
      for (const js of cs.js ?? []) {
        const loader = this.loaders.get(js.replace(/^\.?\//, ''));
        if (!loader) continue;
        const ctx = this.docFor(t).context;
        this.b.track(Promise.resolve(this.b.runIn(ctx, async () => await loader())));
      }
    }
  }
}

