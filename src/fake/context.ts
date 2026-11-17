/**
 * Execution contexts. In real Chrome, the service worker, a popup and a content script
 * each have their own `chrome`. In a unit test they share one JS realm, so the fake
 * tracks which context code is running in through async context propagation:
 * code started by `replica.worker` runs in 'worker', and so does every listener it
 * registers and every callback that descends from it. Everything else (the test body)
 * runs in 'page:test', like an extension page.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export const WORKER = 'worker';
export const TEST_PAGE = 'page:test';

export class ContextTracker {
  private als = new AsyncLocalStorage<string>();
  /** Default context for code not started inside `run`. */
  ambient = TEST_PAGE;

  current(): string {
    return this.als.getStore() ?? this.ambient;
  }

  run<T>(context: string, fn: () => T): T {
    return this.als.run(context, fn);
  }

  private gesture = new AsyncLocalStorage<boolean>();

  /** Whether code is running in response to a user action (permissions.request needs one). */
  inGesture(): boolean {
    return this.gesture.getStore() === true;
  }

  withGesture<T>(fn: () => T): T {
    return this.gesture.run(true, fn);
  }
}

/** The context name for an extension page (popup.html → 'page:popup'). */
export const pageContext = (name: string) => `page:${name}`;
