import { defineCase } from '../../harness/case.js';

/** chrome.management with the permission: other extensions, enabling and disabling one, errors. */
export default defineCase(
  'management/others',
  async (chrome, t) => {
    const c = chrome as any;
    for (const ev of [chrome.management.onEnabled, chrome.management.onDisabled]) t.listen(ev);
    // getAll's order follows extension IDs, which come from the install path and so differ
    // between machines: record the extensions by name, and (all enabled) whether they came in
    // ID order. With one disabled, two extensions can't tell "by ID" from "enabled first, then
    // by ID", and which is true would depend on the IDs.
    const all = async (label: string, order: boolean) => {
      const list = await t.quiet(() => chrome.management.getAll());
      const ids = list.map((e) => e.id);
      const byName = [...list].sort((a, b) => a.name.localeCompare(b.name));
      t.record(label, order ? { byName, idOrder: ids.join() === [...ids].sort().join() } : { byName });
      return list;
    };
    const other = (await all('getAll', true)).find((e) => e.id !== chrome.runtime.id)!.id;
    const missing = 'a'.repeat(32);
    await chrome.management.get(other);
    await t.attempt(() => chrome.management.get(missing));
    await t.attempt(() => chrome.management.get('nope'));
    await chrome.management.getPermissionWarningsById(other);
    await t.attempt(() => chrome.management.getPermissionWarningsById(missing));
    await chrome.management.setEnabled(other, false);
    await chrome.management.get(other);
    await all('getAll, one disabled', false);
    await chrome.management.setEnabled(other, false);
    await chrome.management.setEnabled(other, true);
    await chrome.management.get(other);
    await t.attempt(() => chrome.management.setEnabled(missing, true));
    await t.attempt(() => chrome.management.uninstall(missing));
    await t.attempt(() => chrome.management.launchApp(other));
    await t.attempt(() => chrome.management.launchApp(missing));
    await t.attempt(() => chrome.management.setLaunchType(other, 'OPEN_AS_REGULAR_TAB' as any));
    await t.attempt(() => chrome.management.createAppShortcut(other));
    t.record('setLaunchType, gesture', await t.host({ op: 'gesture', call: 'management.setLaunchType', args: [other, 'OPEN_AS_REGULAR_TAB'] }));
    t.record('setLaunchType missing, gesture', await t.host({ op: 'gesture', call: 'management.setLaunchType', args: [missing, 'OPEN_AS_REGULAR_TAB'] }));
    t.record('createAppShortcut, gesture', await t.host({ op: 'gesture', call: 'management.createAppShortcut', args: [other] }));
    t.record('createAppShortcut missing, gesture', await t.host({ op: 'gesture', call: 'management.createAppShortcut', args: [missing] }));
    t.record('enums', { LaunchType: c.management.LaunchType, ExtensionType: c.management.ExtensionType, ExtensionInstallType: c.management.ExtensionInstallType, ExtensionDisabledReason: c.management.ExtensionDisabledReason });
  },
  { covers: ['management.getAll'] },
);
