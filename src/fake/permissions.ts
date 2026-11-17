/** chrome.permissions and the user's answer to a permission prompt (replica.permissions). */
import { isOrigin, type Browser } from './browser.js';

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

export function createPermissionsApi(b: Browser, prompt: PermissionPrompt) {
  const declared = () => new Set([...(b.manifest.permissions ?? []), ...(b.manifest.optional_permissions ?? [])]);
  const declaredOrigins = () => [...(b.manifest.host_permissions ?? []), ...(b.manifest.optional_host_permissions ?? [])];
  const check = (req: chrome.permissions.Permissions) => {
    if (!b.options.manifest) return;
    for (const p of req.permissions ?? []) {
      if (!declared().has(p)) throw new Error('Only permissions specified in the manifest may be requested.');
    }
    for (const o of req.origins ?? []) {
      if (!declaredOrigins().length) throw new Error('Only permissions specified in the manifest may be requested.');
    }
  };
  return {
    getAll: b.plain('permissions.getAll', () => ({ permissions: [...b.granted], origins: [...b.grantedOrigins] })),
    contains: b.plain('permissions.contains', (req: chrome.permissions.Permissions) => {
      return (req.permissions ?? []).every((p) => b.granted.has(p)) && (req.origins ?? []).every((o) => b.grantedOrigins.has(o) || b.hasHostAccess(o.replace(/\*/g, 'x')));
    }),
    request: b.plain('permissions.request', (req: chrome.permissions.Permissions) => {
      check(req);
      prompt.requests.push(structuredClone(req));
      const yes = typeof prompt.answer === 'function' ? prompt.answer(req) : prompt.answer;
      if (yes) grant(b, req);
      return yes;
    }),
    remove: b.plain('permissions.remove', (req: chrome.permissions.Permissions) => {
      const required = new Set(b.manifest.permissions ?? []);
      if ((req.permissions ?? []).some((p) => required.has(p))) throw new Error('You cannot remove required permissions.');
      revoke(b, req);
      return true;
    }),
    onAdded: b.event('permissions.onAdded'),
    onRemoved: b.event('permissions.onRemoved'),
  };
}
