/**
 * chrome.privacy: browser settings as types.ChromeSetting objects (privacy/basics).
 *
 * - get() answers { value, levelOfControl }: 'controllable_by_this_extension' until the
 *   extension sets it, then 'controlled_by_this_extension'. clear() gives it back.
 * - onChange fires when the value or the level of control changes (setting the current value
 *   still fires once, as the extension takes control); setting it again fires nothing.
 * - A value of the wrong type fails at once with "Invalid invocation". The extension has no
 *   incognito access, so set() with an incognito scope and get({incognito: true}) fail
 *   (clear() with one succeeds).
 * - The Privacy Sandbox settings (topics, FLEDGE, ad measurement) can't be turned on.
 * - autofillEnabled also sets autofillCreditCardEnabled and autofillAddressEnabled (their
 *   onChange first); clearing it releases only itself.
 * - protectedContentEnabled exists only on Windows and ChromeOS, so it's absent here.
 */
import type { Browser } from './browser.js';
import { schemas } from '../generated/schemas.js';

const DEFAULTS: Record<string, Record<string, unknown>> = {
  network: { networkPredictionEnabled: true, webRTCIPHandlingPolicy: 'default' },
  services: {
    alternateErrorPagesEnabled: true,
    autofillAddressEnabled: true,
    autofillCreditCardEnabled: true,
    autofillEnabled: true,
    autofillSettings: [],
    passwordSavingEnabled: true,
    safeBrowsingEnabled: true,
    safeBrowsingExtendedReportingEnabled: false,
    searchSuggestEnabled: true,
    spellingServiceEnabled: false,
    translationServiceEnabled: true,
  },
  websites: {
    adMeasurementEnabled: false,
    doNotTrackEnabled: false,
    fledgeEnabled: false,
    hyperlinkAuditingEnabled: true,
    referrersEnabled: true,
    thirdPartyCookiesAllowed: true,
    topicsEnabled: false,
  },
};

const PRIVACY_SANDBOX = new Set(['topicsEnabled', 'fledgeEnabled', 'adMeasurementEnabled']);
const NO_INCOGNITO = 'You do not have permission to access incognito preferences.';
const INCOGNITO_SCOPES = new Set(['incognito_persistent', 'incognito_session_only']);
const SCOPES = new Set(['regular', 'regular_only', ...INCOGNITO_SCOPES]);

/** Does `v` fit the setting's schema? (The binding only says "Invalid invocation".) */
function fits(spec: any, v: unknown): boolean {
  if (spec.$ref) {
    const t = schemas.privacy.types.find((x: { id: string }) => x.id === spec.$ref);
    return fits(t, v);
  }
  if (spec.enum) return typeof v === 'string' && spec.enum.includes(v);
  if (spec.type === 'boolean') return typeof v === 'boolean';
  if (spec.type === 'string') return typeof v === 'string';
  if (spec.type === 'array') return Array.isArray(v) && v.every((x) => fits(spec.items, x));
  if (spec.type === 'object') {
    // privacy/basics: autofillSettings entries need every property and no others.
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const props: Record<string, any> = spec.properties ?? {};
    if (Object.entries(props).some(([k, p]) => !p.optional && !(k in v))) return false;
    return Object.entries(v).every(([k, x]) => props[k] && fits(props[k], x));
  }
  return true;
}

interface SettingState {
  group: string;
  name: string;
  value?: unknown; // set by this extension
  controlled: boolean;
}

export function createPrivacyApi(b: Browser) {
  const props = schemas.privacy.properties as Record<string, { properties: Record<string, { value: [string, unknown] }> }>;
  const states = new Map<string, SettingState>();
  const view = (s: SettingState) => ({
    levelOfControl: s.controlled ? 'controlled_by_this_extension' : 'controllable_by_this_extension',
    value: structuredClone(s.controlled ? s.value : DEFAULTS[s.group][s.name]),
  });
  const event = (s: SettingState) => `privacy.${s.group}.${s.name}.onChange`;
  /** Apply a change, firing onChange if what get() reports changed. */
  const apply = (s: SettingState, controlled: boolean, value?: unknown) => {
    const before = JSON.stringify(view(s));
    s.controlled = controlled;
    s.value = value;
    if (JSON.stringify(view(s)) !== before) b.event(event(s)).dispatch(view(s));
  };
  const out: Record<string, Record<string, unknown>> = {};
  for (const [group, g] of Object.entries(props)) {
    out[group] = {};
    for (const [name, prop] of Object.entries(g.properties)) {
      if (!(name in (DEFAULTS[group] ?? {}))) continue; // protectedContentEnabled: not on Linux
      const s: SettingState = { group, name, controlled: false };
      states.set(`${group}.${name}`, s);
      const spec = prop.value[1];
      // privacy/basics: argument errors name the type: "types.ChromeSetting.get(object details, …)".
      const api = (fn: string, impl: (...a: any[]) => unknown) => b.api('types', fn, impl, { owner: 'ChromeSetting', displayOwner: true, behavior: `privacy.${group}.${name}.${fn}` });
      const setImpl = api('set', (d: { value: unknown; scope?: string }) => {
        if (d.scope && INCOGNITO_SCOPES.has(d.scope)) throw new Error(NO_INCOGNITO);
        if (PRIVACY_SANDBOX.has(name) && d.value === true) throw new Error('Extensions aren’t allowed to enable Privacy Sandbox APIs.');
        if (name === 'autofillEnabled') {
          for (const linked of ['autofillCreditCardEnabled', 'autofillAddressEnabled']) apply(states.get(`services.${linked}`)!, true, d.value);
        }
        apply(s, true, structuredClone(d.value));
        return undefined;
      });
      out[group][name] = {
        get: api('get', (d: { incognito?: boolean }) => {
          if (d.incognito) throw new Error(NO_INCOGNITO);
          return view(s);
        }),
        // privacy/basics: the ChromeSetting binding checks the value before the call goes out.
        set: function (this: unknown, ...args: unknown[]) {
          // Anything malformed (a missing or ill-typed value, an unknown scope, another
          // property) is the same bare "Invalid invocation" (privacy/basics).
          const d = args[0] as { value?: unknown; scope?: unknown } | undefined;
          const ok =
            !!d && typeof d === 'object' && 'value' in d && fits(spec, d.value) &&
            Object.keys(d).every((k) => k === 'value' || k === 'scope') &&
            (d.scope === undefined || (typeof d.scope === 'string' && SCOPES.has(d.scope)));
          if (!ok) {
            b.gate(`privacy.${group}.${name}.set`);
            throw new Error('Invalid invocation');
          }
          return (setImpl as (...a: unknown[]) => unknown).apply(this, args);
        },
        clear: api('clear', (d: { scope?: string }) => {
          // privacy/basics: clearing an incognito scope succeeds (there is nothing to clear).
          if (d.scope && INCOGNITO_SCOPES.has(d.scope)) return undefined;
          apply(s, false);
          return undefined;
        }),
        onChange: b.event(`privacy.${group}.${name}.onChange`),
      };
    }
  }
  return out;
}

/** The onChange events chrome.privacy fires. */
export const PRIVACY_EVENTS = Object.entries(DEFAULTS).flatMap(([g, o]) => Object.keys(o).map((n) => `privacy.${g}.${n}.onChange`));
