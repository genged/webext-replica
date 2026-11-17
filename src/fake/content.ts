/**
 * Content scripts. Each document a manifest content script matches gets its own context,
 * `content:<tabId>:<documentId>`, created when the page finishes loading (document_idle;
 * document_start/document_end when it commits) and destroyed when the tab navigates away
 * or closes (cases/content/sender-and-navigation). The script itself is a loader the test
 * registers for the manifest's js path (the vitest plugin's `contentScripts` option).
 */
import { matchPattern, type Browser, type TabState } from './browser.js';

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

export const isContentContext = (c: string) => c.startsWith('content:');

export class ContentScripts {
  readonly loaders = new Map<string, ContentLoader>();
  readonly docs = new Map<string, ContentDoc>();

  constructor(private b: Browser) {}

  register(js: string, loader: ContentLoader) {
    this.loaders.set(js.replace(/^\.?\//, ''), loader);
  }

  private scripts(): ManifestContentScript[] {
    return (this.b.manifest.content_scripts as ManifestContentScript[] | undefined) ?? [];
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
        let d = [...this.docs.values()].find((x) => x.tabId === t.id && x.url === t.url);
        if (!d) {
          const documentId = randomDocumentId();
          d = { context: `content:${t.id}:${documentId}`, tabId: t.id, frameId: 0, documentId, url: t.url };
          this.docs.set(d.context, d);
        }
        const ctx = d.context;
        this.b.track(Promise.resolve(this.b.runIn(ctx, async () => await loader())));
      }
    }
  }
}

function randomDocumentId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}
