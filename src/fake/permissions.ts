/** chrome.permissions and the user's answer to a permission prompt. Verified by cases/permissions/basics. */
import { isOrigin, isValidPattern, type Browser } from './browser.js';
import { knownPermissions } from '../generated/type-data.js';

export class PermissionPrompt {
  /** How the simulated user answers chrome.permissions.request. */
  answer: boolean | ((req: chrome.permissions.Permissions) => boolean) = false;
  requests: chrome.permissions.Permissions[] = [];
}

export function grant(b: Browser, perms: chrome.permissions.Permissions) {
  const added: chrome.permissions.Permissions = { permissions: [], origins: [] };
  for (const p of perms.permissions ?? []) if (!b.granted.has(p)) (b.granted.add(p), added.permissions!.push(p));
  for (const o of perms.origins ?? []) if (!b.grantedOrigins.has(o)) (b.grantedOrigins.add(o), added.origins!.push(o));
  if (added.permissions!.length || added.origins!.length) b.event('permissions.onAdded').dispatch(added);
}

export function revoke(b: Browser, perms: chrome.permissions.Permissions) {
  const removed: chrome.permissions.Permissions = { permissions: [], origins: [] };
  for (const p of perms.permissions ?? []) if (b.granted.delete(p)) removed.permissions!.push(p);
  for (const o of perms.origins ?? []) if (b.grantedOrigins.delete(o)) removed.origins!.push(o);
  if (removed.permissions!.length || removed.origins!.length) b.event('permissions.onRemoved').dispatch(removed);
}

/** Split a list like ['tabs', 'https://*.example.com/*'] into the Permissions shape. */
export function toPermissions(list: string[] | chrome.permissions.Permissions): chrome.permissions.Permissions {
  if (!Array.isArray(list)) return list;
  return { permissions: list.filter((p) => !isOrigin(p)) as chrome.permissions.Permissions['permissions'], origins: list.filter(isOrigin) };
}

const known = new Set(knownPermissions);

export function createPermissionsApi(b: Browser, prompt: PermissionPrompt) {
  const api = b.api.bind(b);
  const check = (req: chrome.permissions.Permissions) => {
    for (const p of req.permissions ?? []) if (!known.has(p)) throw new Error(`'${p}' is not a recognized permission.`);
    for (const o of req.origins ?? []) {
      if (!isValidPattern(o)) throw new Error(`Invalid value for origin pattern ${o}: ${o.includes('://') ? 'Invalid host wildcard.' : 'Missing scheme separator.'}`);
    }
  };
  const declared = (req: chrome.permissions.Permissions) => {
    if (!b.options.manifest) return;
    const perms = new Set([...(b.manifest.permissions ?? []), ...(b.manifest.optional_permissions ?? [])]);
    const origins = [...(b.manifest.host_permissions ?? []), ...(b.manifest.optional_host_permissions ?? [])];
    for (const p of req.permissions ?? []) if (!perms.has(p)) throw new Error('Only permissions specified in the manifest may be requested.');
    for (const o of req.origins ?? []) if (!origins.some((d) => d === '<all_urls>' || d === o)) throw new Error('Only permissions specified in the manifest may be requested.');
  };
  const allOrigins = () => {
    const out = new Set(b.grantedOrigins);
    for (const cs of (b.manifest.content_scripts as Array<{ matches?: string[] }> | undefined) ?? []) for (const m of cs.matches ?? []) out.add(m);
    return out;
  };
  return {
    // permissions/basics: names sorted; origins include content_scripts match patterns.
    getAll: api('permissions', 'getAll', () => ({ origins: [...allOrigins()].sort(), permissions: [...b.granted].sort() })),
    contains: api('permissions', 'contains', (req: chrome.permissions.Permissions) => {
      check(req);
      const origins = allOrigins();
      return (req.permissions ?? []).every((p) => b.granted.has(p)) && (req.origins ?? []).every((o) => origins.has(o) || origins.has('<all_urls>'));
    }),
    request: api('permissions', 'request', (req: chrome.permissions.Permissions) => {
      check(req);
      // permissions/basics: outside a user gesture (e.g. from the service worker), Chrome refuses.
      if (!b.contexts.inGesture()) throw new Error('This function must be called during a user gesture');
      declared(req);
      const missing = { permissions: (req.permissions ?? []).filter((p) => !b.granted.has(p)), origins: (req.origins ?? []).filter((o) => !b.grantedOrigins.has(o)) };
      if (!missing.permissions.length && !missing.origins.length) return true;
      prompt.requests.push(structuredClone(req));
      const yes = typeof prompt.answer === 'function' ? prompt.answer(req) : prompt.answer;
      if (yes) grant(b, req);
      return yes;
    }),
    remove: api('permissions', 'remove', (req: chrome.permissions.Permissions) => {
      check(req);
      const required = new Set(b.manifest.permissions ?? []);
      if ((req.permissions ?? []).some((p) => required.has(p))) throw new Error('You cannot remove required permissions.');
      declared(req);
      revoke(b, req);
      return true;
    }),
    onAdded: b.event('permissions.onAdded'),
    onRemoved: b.event('permissions.onRemoved'),
  };
}
