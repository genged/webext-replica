/**
 * What both builds must do. 'maximized' stays untested: the recorder's X server has no window
 * manager (SPEC.md, "Known limits of the evidence"). If it is ever recorded, pick another.
 */
export function check({ createReplica, UnverifiedError, UnverifiedOptionsError }, assert) {
  const r = createReplica();
  let error;
  try {
    r.chrome.windows.create({ state: 'maximized' });
  } catch (e) {
    error = e;
  }
  assert.ok(error instanceof UnverifiedError && error instanceof UnverifiedOptionsError, `expected UnverifiedError, got ${error}`);
  assert.deepEqual(error.options, ['windows.create:state=maximized']);
  assert.match(error.message, /Allow with: replica\(\{ allowUnverified: \['windows\.create:state=maximized'\] \}\)/);
  assert.equal(r.takeBlocked().length, 1);
  const allowed = createReplica({ allowUnverified: ['windows.create:state'] });
  allowed.chrome.windows.create({ state: 'maximized' });
  assert.deepEqual(allowed.takeBlocked(), []);
}
