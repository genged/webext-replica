import { defineCase } from '../../harness/case.js';

/** runtime.connect from the service worker to an extension page (harness/port-responder.ts). */
export default defineCase(
  'ports/worker-to-page',
  async (chrome, t) => {
    await t.openPage();
    const echo = t.port(chrome.runtime.connect({ name: 'echo' }), 'echo');
    echo.postMessage('one');
    echo.postMessage({ two: [2, null, true] });
    await t.wait(200);
    echo.postMessage('bye'); // the page disconnects its end
    await t.wait(200);
    echo.postMessage('after the page hung up');
    echo.disconnect();

    const hangup = t.port(chrome.runtime.connect({ name: 'hangup' }), 'hangup');
    await t.wait(200);
    hangup.postMessage('x');

    const twice = t.port(chrome.runtime.connect({ name: 'twice' }), 'twice');
    await t.wait(200);
    twice.disconnect();
    twice.disconnect();
    twice.postMessage('after my own disconnect');

    const late = t.port(chrome.runtime.connect({ name: 'afterDisconnect' }), 'afterDisconnect');
    late.postMessage('hi');
    await t.wait(200);
    late.disconnect(); // the page then tries to post on its end
    await t.wait(200);

    const unnamed = t.port(chrome.runtime.connect(), 'unnamed');
    await t.wait(200);
    unnamed.disconnect();
    await t.wait(200);
    t.record('the page saw', await t.quiet(() => chrome.runtime.sendMessage({ op: 'portLog' })));
  },
  { covers: ['runtime.onConnect', 'runtime.Port.onMessage', 'runtime.Port.onDisconnect'] },
);
