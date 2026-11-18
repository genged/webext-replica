/// <reference types="chrome" />
import { installResponder } from '../../../harness/responder.js';
installResponder(chrome);

// World.host({ op: 'gesture' }): the recorder sets the call, then clicks the button, so the
// call runs with the user activation a real click gives (sidePanel.open needs one).
(window as any).__gestureResult = null;
document.getElementById('gesture')!.addEventListener('click', () => {
  const { call, args } = (window as any).__gestureCall as { call: string; args: unknown[] };
  const path = call.split('.');
  const fn = path.reduce((o: any, k) => o?.[k], chrome) as (...a: unknown[]) => Promise<unknown>;
  const owner = path.slice(0, -1).reduce((o: any, k) => o?.[k], chrome);
  Promise.resolve()
    .then(() => fn.apply(owner, args))
    .then(
      (r) => ((window as any).__gestureResult = { result: r ?? null }),
      (e: Error) => ((window as any).__gestureResult = { error: e.message }),
    );
});
