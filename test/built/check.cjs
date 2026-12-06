// The built package (dist/cjs/), as a CommonJS project requires it. Run by test:examples.
const { strict: assert } = require('node:assert');
const pkg = require('../../dist/cjs/index.js');
const { untestedOptions } = require('../../dist/cjs/generated/untested-options.js');
assert.deepEqual(untestedOptions, require('../../untested-options.json'));
import('./shared.mjs').then(({ check }) => {
  check(pkg, assert);
  console.log('dist (CommonJS): untested options fail until allowed');
});
