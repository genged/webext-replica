/**
 * chrome.management: this extension and the other extensions installed in the browser.
 * Measured by management/self, management/self-minimal, management/others and
 * management/permission-warnings. All the extensions are unpacked ("development").
 */
import type { Browser } from './browser.js';
import type { Manifest } from '../manifest.js';
import { manifestPermissions, manifestProblem, permissionWarnings } from './permission-warnings.js';
import { serdeJsonError } from './serde-json.js';

interface Installed {
  id: string;
  manifest: Manifest;
  enabled: boolean;
}

const notFound = (id: string) => new Error(`Failed to find extension with id ${id}.`);
const isHost = (p: string) => p === '<all_urls>' || p.includes('://');

export class ExtensionRegistry {
  readonly others = new Map<string, Installed>();
  constructor(private b: Browser) {
    for (const e of b.options.extensions ?? []) {
      const where = `ReplicaOptions.extensions: "${e.id}"`;
      if (typeof e.id !== 'string' || !/^[a-p]{32}$/.test(e.id)) throw new Error(`${where} is not an extension ID (32 letters a-p)`);
      if (e.id === b.extensionId) throw new Error(`${where} is this extension's own ID`);
      if (this.others.has(e.id)) throw new Error(`${where} is listed twice`);
      this.others.set(e.id, { id: e.id, manifest: e.manifest, enabled: e.enabled ?? true });
    }
  }

  /**
   * Every extension, in ID order (management/others, with all of them enabled). Disabled ones
   * come after the enabled ones: that follows Chromium's code, it isn't measured (the case
   * can't tell the two orders apart with two extensions).
   */
  all(): Installed[] {
    const self: Installed = { id: this.b.extensionId, manifest: this.b.manifest, enabled: true };
    const list = [self, ...this.others.values()];
    const byId = (a: Installed, c: Installed) => (a.id < c.id ? -1 : a.id > c.id ? 1 : 0);
    return [...list.filter((e) => e.enabled).sort(byId), ...list.filter((e) => !e.enabled).sort(byId)];
  }

  find(id: string): Installed {
    const e = this.all().find((x) => x.id === id);
    if (!e) throw notFound(id);
    return e;
  }

  /** The permissions an extension holds now: this one's granted set, another's manifest. */
  held(e: Installed): { permissions: string[]; hosts: string[] } {
    if (e.id === this.b.extensionId) {
      const fromScripts = manifestPermissions({ content_scripts: e.manifest.content_scripts }).hosts;
      return { permissions: [...this.b.granted], hosts: [...this.b.grantedOrigins, ...fromScripts] };
    }
    return manifestPermissions(e.manifest);
  }

  /** chrome.management.ExtensionInfo (management/self, management/others). */
  info(e: Installed): chrome.management.ExtensionInfo {
    const m = e.manifest as Record<string, any>;
    const base = `chrome-extension://${e.id}/`;
    const optionsPage = m.options_ui?.page ?? m.options_page;
    const apiPermissions = e.id === this.b.extensionId ? [...this.b.granted] : (m.permissions ?? []).filter((p: string) => !isHost(p));
    // Explicit host permissions only, not content-script matches (management/self). A Manifest
    // V2 extension lists them among its permissions.
    const hostPermissions =
      e.id === this.b.extensionId ? [...this.b.grantedOrigins] : m.manifest_version === 2 ? (m.permissions ?? []).filter(isHost) : (m.host_permissions ?? []);
    const info: Record<string, unknown> = {
      description: m.description ?? '',
      enabled: e.enabled,
      homepageUrl: m.homepage_url ?? '',
      hostPermissions: [...new Set<string>(hostPermissions)].sort(),
      id: e.id,
      installType: 'development',
      isApp: false,
      mayDisable: true,
      name: m.name,
      offlineEnabled: false,
      optionsUrl: optionsPage ? base + String(optionsPage).replace(/^\//, '') : '',
      permissions: [...new Set<string>(apiPermissions)].sort(),
      shortName: m.short_name ?? m.name,
      type: 'extension',
      version: m.version,
      versionName: m.version_name ?? '',
    };
    if (m.icons && typeof m.icons === 'object') {
      info.icons = Object.keys(m.icons)
        .map(Number)
        .sort((a, c) => a - c)
        .map((size) => ({ size, url: `chrome://extension-icon/${e.id}/${size}/0` }));
    }
    if (!e.enabled) Object.assign(info, { disabledReason: 'unknown', mayEnable: true });
    return info as unknown as chrome.management.ExtensionInfo;
  }
}

/** A JSON manifest string, as getPermissionWarningsByManifest parses it. */
function parseManifest(text: string): Record<string, any> {
  const syntax = serdeJsonError(text);
  if (syntax) throw new Error(syntax);
  const m = JSON.parse(text);
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('Failed to parse manifest.');
  const problem = manifestProblem(m);
  if (problem) throw new Error(problem);
  return m;
}

export function createManagementApi(b: Browser) {
  const reg = (b.management = new ExtensionRegistry(b));
  const api = (fn: string, impl: (...args: any[]) => unknown) => b.api('management', fn, impl);
  /** Calls about apps: the recorder's extensions aren't apps (management/others). */
  const appOnly = (fn: string, needsGesture: boolean) =>
    api(fn, (id: string) => {
      if (needsGesture && !b.contexts.inGesture()) throw new Error(`chrome.management.${fn} requires a user gesture.`);
      reg.find(id);
      throw new Error(`Extension ${id} is not an App.`);
    });
  return {
    getSelf: api('getSelf', () => reg.info(reg.find(b.extensionId))),
    get: api('get', (id: string) => reg.info(reg.find(id))),
    getAll: api('getAll', () => reg.all().map((e) => reg.info(e))),
    getPermissionWarningsById: api('getPermissionWarningsById', (id: string) => {
      const held = reg.held(reg.find(id));
      return permissionWarnings(held.permissions, held.hosts);
    }),
    getPermissionWarningsByManifest: api('getPermissionWarningsByManifest', (text: string) => {
      const p = manifestPermissions(parseManifest(text));
      return permissionWarnings(p.permissions, p.hosts);
    }),
    setEnabled: api('setEnabled', (id: string, enabled: boolean) => {
      const e = reg.find(id);
      // Setting the current state does nothing (management/others). An extension disabling
      // itself isn't recorded (it would end the recorder's case).
      if (e.enabled === enabled) return undefined;
      if (id === b.extensionId) throw b.unsupported('management.setEnabled');
      reg.others.get(id)!.enabled = enabled;
      b.event(enabled ? 'management.onEnabled' : 'management.onDisabled').dispatch(reg.info(reg.others.get(id)!));
      return undefined;
    }),
    uninstall: api('uninstall', (id: string) => {
      reg.find(id);
      // Only the missing-ID error is recorded: uninstalling the recorder's other extension
      // would take it away from every later case.
      throw b.unsupported('management.uninstall');
    }),
    launchApp: appOnly('launchApp', false),
    setLaunchType: appOnly('setLaunchType', true),
    createAppShortcut: appOnly('createAppShortcut', true),
    onEnabled: b.event('management.onEnabled'),
    onDisabled: b.event('management.onDisabled'),
  };
}
