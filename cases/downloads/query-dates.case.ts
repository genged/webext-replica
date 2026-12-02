import { defineCase } from '../../harness/case.js';
import { coversQuery, library } from './library.js';

/**
 * Date filters compare strings with the ISO times that downloads report: only that format
 * works as a date, and nothing is invalid. A download that hasn't ended counts as ended in
 * 1601. (Times aren't in the recording, only which downloads matched.)
 */
export default defineCase('downloads/query-dates', async (chrome, t) => {
  const lib = library(chrome, t, { 'one.txt': '/apple.txt', 'two.txt': '/banana.txt', 'three.json': '/cherry.json', 'running.txt': '/stall.txt' });
  await lib.start();
  for (const [field, filters] of [['startTime', ['startedAfter', 'startedBefore', 'startTime']], ['endTime', ['endedAfter', 'endedBefore', 'endTime']]] as const) {
    for (const filter of filters) {
      // Read the time again for each: erasing starts over with new downloads.
      const formats: Array<[string, (iso: string) => string]> = [
        ['its exact time', (iso) => iso],
        ['1 ms earlier', (iso) => new Date(Date.parse(iso) - 1).toISOString()],
        ['1 ms later', (iso) => new Date(Date.parse(iso) + 1).toISOString()],
        ['with +00:00 for Z', (iso) => iso.replace('Z', '+00:00')],
        ['without Z', (iso) => iso.replace('Z', '')],
        ['in lower case', (iso) => iso.toLowerCase()],
        ['in milliseconds', (iso) => String(Date.parse(iso))],
      ];
      for (const [label, format] of formats) {
        const time = (await lib.item('two.txt') as any)[field];
        await lib.both({ [filter]: format(time) }, `${filter}: two.txt, ${label}`);
      }
      for (const value of ['', 'garbage', '0', '4102444800000', '2000', '2099', '2099-01-01', '2099-01-01T00:00:00.000Z', 'Thu, 01 Jan 2099 00:00:00 GMT', '1601-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z']) {
        await lib.both({ [filter]: value }, `${filter}: "${value}"`);
      }
    }
  }
  const one = await lib.item('one.txt');
  const three = await lib.item('three.json');
  await lib.both({ startedAfter: one.startTime, startedBefore: three.startTime }, 'started between one.txt and three.json');
  await lib.both({ startedAfter: 5 });
  await lib.finish();
}, { coversOptions: coversQuery('startedAfter', 'startedBefore', 'startTime', 'endedAfter', 'endedBefore', 'endTime') });
