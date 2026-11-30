import { defineCase } from '../../harness/case.js';
import { library } from './library.js';

/**
 * Without a limit, search() and erase() stop at 1000 downloads; limit 0 means all of them.
 * Only counts are recorded. The downloads succeed, each with its own name: starting this
 * many that fail (403) back to back crashes the extension's worker in Chrome, and with one
 * name for all of them nearly all stay in progress.
 */
export default defineCase('downloads/query-limit', async (chrome, t) => {
  const lib = library(chrome, t, {});
  await lib.start();
  const count = (q: Record<string, unknown>) => t.quiet(async () => (await lib.d.search(q)).length as number);
  const fill = async () => {
    await lib.clear();
    await t.quiet(async () => {
      for (let i = 0; i < 1002; i += 6) {
        await Promise.all(Array.from({ length: 6 }, (_, k) => lib.d.download({ url: t.url('files.test', '/apple.txt'), filename: `many-${i + k}.txt`, conflictAction: 'overwrite' })));
      }
    });
    for (let i = 0; i < 100 && (await count({ limit: 0, state: 'complete' })) < 1002; i++) await t.wait(100);
    t.record('complete', await count({ limit: 0, state: 'complete' }));
  };
  await fill();
  for (const q of [{}, { limit: 0 }, { limit: 1000 }, { limit: 1001 }, { limit: 5000 }, { orderBy: ['startTime'] }, { limit: 0, orderBy: ['startTime'] }, { mime: 'text/plain' }]) t.record(`search ${JSON.stringify(q)}`, await count(q));
  // Delete the files first: an erased download's file stays on disk.
  for (const q of [{}, { limit: 1001 }, { limit: 0 }]) {
    await t.quiet(async () => {
      for (const i of await lib.d.search({ limit: 0 })) await lib.d.removeFile(i.id);
    });
    const erased = await t.quiet(async () => ((await lib.d.erase(q)) as number[]).length);
    t.record(`erase ${JSON.stringify(q)}`, { erased, left: await count({ limit: 0 }) });
    if (q.limit !== 0) await fill();
  }
  await lib.finish();
});
