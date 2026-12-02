import { defineCase } from '../../harness/case.js';
import { coversQuery, library } from './library.js';

/**
 * Downloads that are finished, deleted, running, paused, cancelled, failed or dangerous:
 * what each looks like, and what `state`, `paused`, `danger`, `exists`, `error` and
 * `bytesReceived` find and erase. state 'interrupted' finds cancelled downloads, not failed
 * ones, and danger 'safe' finds none of the downloads that say they are safe.
 */
export default defineCase('downloads/query-states', async (chrome, t) => {
  const changes = new Map<number, Record<string, any>>();
  const onChanged = ({ id, ...delta }: any) => void changes.set(id, { ...changes.get(id), ...delta });
  chrome.downloads.onChanged.addListener(onChanged);
  const lib = library(chrome, t, {
    'done.txt': '/apple.txt', 'deleted.txt': '/apple.txt', 'running.txt': '/stall.txt', 'paused.txt': '/stall.txt', 'cancelled.txt': '/stall.txt',
    's401.txt': '/401.txt', 's403.txt': '/403.txt', 's404.txt': '/404.txt', 's500.txt': '/500.txt',
    'refused.txt': t.url('fail.test', '/x.txt'), 'danger.crx': '/danger.crx',
  }, { progress: true });
  const prepare = () =>
    t.quiet(async () => {
      await lib.d.removeFile(lib.id('deleted.txt'));
      await lib.d.pause(lib.id('paused.txt'));
      await lib.d.cancel(lib.id('cancelled.txt'));
      const pending = async () =>
        (await lib.item('deleted.txt')).exists || !(await lib.item('paused.txt')).paused || (await lib.item('cancelled.txt')).state !== 'interrupted';
      for (let i = 0; i < 100 && (await pending()); i++) await t.wait(1);
      if (await pending()) throw new Error('the downloads did not change');
    });
  await lib.start();
  await prepare();
  await t.wait(300); // for the last onChanged
  for (const name of ['done.txt', 'deleted.txt', 'running.txt', 'paused.txt', 'cancelled.txt', 's401.txt', 's403.txt', 's404.txt', 's500.txt', 'refused.txt', 'danger.crx']) {
    // (estimatedEndTime comes and goes with the measured speed.)
    const { id, filename, startTime, endTime, estimatedEndTime, byExtensionId, byExtensionName, ...item } = (await lib.item(name)) as any;
    t.record(name, { ...item, filename: filename.split('/').pop(), ended: endTime !== undefined });
    // Chrome merges onChanged deltas differently from run to run: record which ended up changed.
    const { filename: f, endTime: e, ...rest } = changes.get(id) ?? {};
    t.record(`${name} changed`, { state: rest.state ?? null, error: rest.error ?? null, paused: rest.paused ?? null, exists: rest.exists ?? null, danger: rest.danger ?? null, endTime: e !== undefined, filename: f?.current.split('/').pop() ?? null });
  }
  for (const key of ['state', 'paused', 'exists', 'danger', 'endTime', 'bytesReceived']) for (const k of [key, `-${key}`]) await lib.search({ orderBy: [k] });
  await lib.both({}, '{}', prepare);
  for (const q of [
    ...['in_progress', 'interrupted', 'complete'].map((state) => ({ state })),
    ...['safe', 'file', 'url'].map((danger) => ({ danger })),
    { paused: true }, { paused: false }, { exists: true }, { exists: false },
    ...['USER_CANCELED', 'SERVER_FORBIDDEN', 'NETWORK_FAILED', 'CRASH'].map((error) => ({ error })),
    { bytesReceived: 2000 }, { bytesReceived: 0 }, { totalBytes: 5000 }, { totalBytes: 0 },
    { state: 'in_progress', paused: true }, { state: 'interrupted', error: 'SERVER_FORBIDDEN' },
  ]) await lib.both(q, JSON.stringify(q), prepare);
  chrome.downloads.onChanged.removeListener(onChanged);
  await lib.finish();
}, { coversOptions: coversQuery('state', 'state=in_progress', 'state=interrupted', 'state=complete', 'danger', 'danger=safe', 'danger=file', 'paused', 'exists') });
