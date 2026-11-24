import { defineCase } from '../../harness/case.js';

/**
 * chrome.privacy: every setting's default, then set to another value (onChange), set again
 * to the same value, cleared (onChange back), and the errors.
 */
export default defineCase('privacy/basics', async (chrome, t) => {
  const p = chrome.privacy as any;
  const settings: Array<[string, string]> = [];
  for (const group of Object.keys(p).sort()) {
    if (!p[group] || typeof p[group] !== 'object') continue;
    for (const name of Object.keys(p[group]).sort()) if (p[group][name] && typeof p[group][name].get === 'function') settings.push([group, name]);
  }
  t.record('settings', settings.map(([g, n]) => `${g}.${n}`));
  await t.quiet(async () => {
    for (const [g, n] of settings) await p[g][n].clear({});
  });
  const other = (n: string, v: unknown) => {
    if (typeof v === 'boolean') return !v;
    if (n === 'webRTCIPHandlingPolicy') return v === 'disable_non_proxied_udp' ? 'default' : 'disable_non_proxied_udp';
    if (n === 'autofillSettings') return [{ urlPattern: 'https://a.test/*', blockedTypes: ['payments'] }];
    return v;
  };
  for (const [g, n] of settings) {
    const s = p[g][n];
    t.listen(s.onChange);
    const before = await s.get({});
    await t.attempt(() => s.set({ value: other(n, before.value) }));
    await s.get({});
    await t.attempt(() => s.set({ value: other(n, before.value) }));
    await s.clear({});
    await s.get({});
    await s.clear({});
  }
  const pred = p.network.networkPredictionEnabled;
  await t.attempt(() => pred.set({ value: 'yes' }));
  await t.attempt(() => pred.set({}));
  await t.attempt(() => pred.set({ value: false, scope: 'incognito_persistent' }));
  await t.attempt(() => pred.set({ value: false, scope: 'incognito_session_only' }));
  await t.attempt(() => pred.set({ value: false, scope: 'regular_only' }));
  await t.attempt(() => pred.get({ incognito: true }));
  await t.attempt(() => pred.clear({ scope: 'regular_only' }));
  await t.attempt(() => pred.clear({ scope: 'incognito_session_only' }));
  await t.attempt(() => p.network.webRTCIPHandlingPolicy.set({ value: 'nope' }));
  await t.attempt(() => p.services.autofillSettings.set({ value: 'x' }));
  await t.attempt(() => p.services.autofillSettings.set({ value: [{}] }));
  await t.attempt(() => p.services.autofillSettings.set({ value: [{ urlPattern: 'https://a.test/*' }] }));
  await t.attempt(() => p.services.autofillSettings.set({ value: [{ urlPattern: 'https://a.test/*', blockedTypes: ['payments'], extra: 1 }] }));
  await t.attempt(() => p.services.autofillSettings.clear({}));
  await t.attempt(() => pred.get());
  await t.attempt(() => pred.clear());
  await t.attempt(() => pred.get({ bogus: 1 }));
  await t.attempt(() => pred.set({ value: false, scope: 'nope' }));
  await t.attempt(() => pred.set({ value: false, bogus: 1 }));
  await t.attempt(() => pred.clear({ scope: 'nope' }));
  await t.attempt(() => p.websites.topicsEnabled.set({ value: true }));
  await t.attempt(() => p.websites.fledgeEnabled.set({ value: true }));
  // Setting a value equal to the default: only levelOfControl changes.
  for (const n of ['topicsEnabled', 'fledgeEnabled', 'adMeasurementEnabled']) {
    await p.websites[n].set({ value: false });
    await p.websites[n].get({});
    await p.websites[n].clear({});
  }
  // autofillEnabled took control of the address and credit card settings; clearing it doesn't release them.
  await p.services.autofillAddressEnabled.get({});
  await t.quiet(async () => {
    for (const [g, n] of settings) await p[g][n].clear({});
  });
});
