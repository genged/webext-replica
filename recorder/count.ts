/** Print how many cases the filters select (for tools/run-recorder.mjs). */
import { cases } from '../cases/index.js';
import { selectCases } from './shards.js';

console.log(selectCases(cases.map((c) => c.name), process.argv.slice(2)).length);
