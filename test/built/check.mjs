// The built package (dist/), as an ESM project imports it: the shipped list of untested
// options is the repo's, and a call using one fails until allowed. Run by test:examples.
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { check } from './shared.mjs';

const root = new URL('../../', import.meta.url);
const pkg = await import(new URL('dist/index.js', root));
const { untestedOptions } = await import(new URL('dist/generated/untested-options.js', root));
assert.deepEqual(untestedOptions, JSON.parse(readFileSync(new URL('untested-options.json', root), 'utf8')));
check(pkg, assert);
console.log('dist (ESM): untested options fail until allowed');
