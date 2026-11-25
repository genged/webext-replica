import { defineCase } from '../../harness/case.js';

/**
 * management.getPermissionWarningsByManifest: the install prompt's warnings. Each API
 * permission alone, the combinations where one warning absorbs another, and how host
 * permissions are listed.
 */
export default defineCase('management/permission-warnings', async (chrome, t) => {
  const warn = (m: Record<string, unknown>) =>
    t.attempt(() => chrome.management.getPermissionWarningsByManifest(JSON.stringify({ manifest_version: 3, name: 'x', version: '1', ...m })));
  const single = [
    'activeTab', 'alarms', 'background', 'bookmarks', 'browsingData', 'certificateProvider', 'clipboardRead', 'clipboardWrite',
    'contentSettings', 'contextMenus', 'cookies', 'debugger', 'declarativeContent', 'declarativeNetRequest',
    'declarativeNetRequestWithHostAccess', 'declarativeNetRequestFeedback', 'desktopCapture', 'dns', 'documentScan', 'downloads',
    'downloads.open', 'downloads.ui', 'downloads.shelf', 'favicon', 'fileBrowserHandler', 'fontSettings', 'gcm', 'geolocation',
    'history', 'identity', 'identity.email', 'idle', 'management', 'nativeMessaging', 'notifications', 'offscreen',
    'pageCapture', 'power', 'printerProvider', 'printing', 'printingMetrics', 'privacy', 'processes', 'proxy', 'readingList',
    'scripting', 'search', 'sessions', 'sidePanel', 'storage', 'system.cpu', 'system.display', 'system.memory', 'system.storage',
    'tabCapture', 'tabGroups', 'tabs', 'topSites', 'tts', 'ttsEngine', 'unlimitedStorage', 'userScripts', 'webAuthenticationProxy',
    'webNavigation', 'webRequest', 'webRequestBlocking', 'webRequestAuthProvider', 'loginState', 'platformKeys', 'enterprise.platformKeys',
    'enterprise.deviceAttributes', 'enterprise.hardwarePlatform', 'audio', 'wallpaper', 'vpnProvider', 'accessibilityFeatures.read',
    'accessibilityFeatures.modify', 'contextMenus', 'webRequestFilterResponse', 'devtools', 'input',
  ];
  for (const p of single) await warn({ permissions: [p] });
  const combos = [
    ['tabs', 'history'], ['tabs', 'webNavigation'], ['tabs', 'sessions'], ['history', 'sessions'], ['tabs', 'history', 'sessions'],
    ['tabs', 'topSites'], ['history', 'topSites'], ['tabs', 'favicon'], ['webNavigation', 'history'], ['sessions', 'webNavigation'],
    ['tabs', 'tabGroups'], ['tabGroups', 'history'], ['tabs', 'readingList'], ['clipboardRead', 'clipboardWrite'],
    ['downloads', 'downloads.open'], ['downloads', 'downloads.ui'], ['bookmarks', 'history'], ['tabs', 'pageCapture'],
    ['tabs', 'tabCapture'], ['tabs', 'debugger'], ['declarativeNetRequestFeedback', 'tabs'], ['accessibilityFeatures.read', 'accessibilityFeatures.modify'],
    ['identity', 'identity.email'], ['notifications', 'tabs', 'bookmarks', 'history', 'management', 'downloads', 'tabGroups', 'nativeMessaging', 'downloads.open'],
    ['contentSettings', 'privacy', 'proxy'], ['geolocation', 'clipboardRead', 'tts', 'tabs'],
    // Absorption.
    ['topSites', 'favicon'], ['processes', 'tabs'], ['declarativeNetRequestFeedback', 'history'], ['sessions', 'topSites'],
    ['sessions', 'favicon'], ['tabs', 'sessions', 'webNavigation'], ['processes', 'sessions'], ['declarativeNetRequestFeedback', 'sessions'],
    ['debugger', 'tabCapture'], ['debugger', 'history'], ['clipboardWrite', 'clipboardRead', 'accessibilityFeatures.modify'],
    // The order of every warning: three manifests that between them hold each one.
    [
      'ttsEngine', 'tabGroups', 'system.storage', 'readingList', 'privacy', 'notifications', 'nativeMessaging', 'management',
      'identity.email', 'history', 'geolocation', 'downloads.open', 'downloads', 'desktopCapture', 'declarativeNetRequest',
      'contentSettings', 'clipboardRead', 'bookmarks', 'accessibilityFeatures.read',
    ],
    [
      'ttsEngine', 'tabGroups', 'system.storage', 'readingList', 'privacy', 'notifications', 'nativeMessaging', 'management',
      'identity.email', 'tabs', 'geolocation', 'downloads.open', 'downloads', 'desktopCapture', 'declarativeNetRequest',
      'contentSettings', 'clipboardWrite', 'bookmarks', 'accessibilityFeatures.modify', 'debugger',
    ],
    ['topSites', 'clipboardRead', 'clipboardWrite', 'accessibilityFeatures.read', 'accessibilityFeatures.modify', 'bookmarks', 'favicon', 'readingList', 'tabGroups', 'geolocation', 'notifications'],
    ['favicon', 'bookmarks', 'tabGroups', 'notifications', 'geolocation'],
    ['tabs', 'sessions', 'bookmarks', 'geolocation', 'notifications', 'desktopCapture'],
  ];
  for (const c of combos) await warn({ permissions: c });
  const hosts = [
    ['https://a.test/*'], ['http://a.test/*', 'https://a.test/*'], ['https://a.test/*', 'https://b.test/*'],
    ['https://a.test/*', 'https://b.test/*', 'https://c.test/*'], ['https://a.test/*', 'https://b.test/*', 'https://c.test/*', 'https://d.test/*'],
    ['https://a.test/*', 'https://b.test/*', 'https://c.test/*', 'https://d.test/*', 'https://e.test/*'],
    ['https://d.test/*', 'https://c.test/*', 'https://b.test/*', 'https://a.test/*'],
    ['https://*.a.test/*'], ['https://*.a.test/*', 'https://*.b.test/*'], ['https://*.a.test/*', 'https://a.test/*'],
    ['https://*/*'], ['*://*/*'], ['http://*/*'], ['file:///*'], ['<all_urls>'], ['http://localhost/*'], ['http://127.0.0.1/*'],
    ['https://a.test:8080/*'], ['https://a.test/path/*'], ['https://www.a.test/*'], ['https://*.com/*'], ['https://a.co.uk/*', 'https://b.co.uk/*'],
    ['chrome://favicon/*'], ['https://a.test/*', '<all_urls>'],
  ];
  for (const h of hosts) await warn({ host_permissions: h });
  await warn({ permissions: ['tabs'], host_permissions: ['https://a.test/*'] });
  await warn({ permissions: ['tabs'], host_permissions: ['<all_urls>'] });
  await warn({ permissions: ['history', 'cookies'], host_permissions: ['<all_urls>'] });
  await warn({ permissions: ['webRequest', 'webNavigation'], host_permissions: ['<all_urls>'] });
  for (const p of ['topSites', 'favicon', 'declarativeNetRequest', 'declarativeNetRequestFeedback', 'processes', 'desktopCapture', 'bookmarks', 'sessions', 'debugger', 'readingList', 'tabGroups']) {
    await warn({ permissions: [p], host_permissions: ['<all_urls>'] });
  }
  await warn({ permissions: ['tabs', 'sessions'], host_permissions: ['<all_urls>'] });
  await warn({ permissions: ['geolocation', 'notifications', 'bookmarks'], host_permissions: ['https://a.test/*'] });
  await warn({ permissions: ['debugger'], host_permissions: ['https://a.test/*'] });
  await warn({ host_permissions: ['https://a.test/*', 'https://*.a.test/*', 'https://b.test/*'] });
  await warn({ host_permissions: ['https://b.test/*', 'https://a.test/*', 'https://*.b.test/*', 'https://*.a.test/*'] });
  await warn({ host_permissions: ['https://*.b.test/*', 'https://a.test/*'] });
  await warn({ host_permissions: ['https://b.test/*', 'https://a.test/*'] });
  await warn({ host_permissions: ['https://b.test/*', 'https://a.test/*', 'https://c.test/*'] });
  await warn({ host_permissions: ['https://a.test/*', 'http://b.test:81/x', 'https://B.TEST/*'] });
  await warn({ host_permissions: ['https://*.a.test/*', 'https://www.a.test/*'] });
  await warn({ host_permissions: ['*://*.a.test/*', 'https://*.b.test/*', 'https://*.c.test/*', 'https://*.d.test/*'] });
  await warn({ host_permissions: ['https://*.a.test/*', 'https://b.test/*', 'https://c.test/*'] });
  await warn({ host_permissions: ['https://a.test/*', 'file:///*'] });
  await warn({ host_permissions: ['https://a.test/*'], permissions: ['tabs'], optional_permissions: ['history'] });
  // Wildcards over public suffixes: multi-label (co.uk), private (github.io), and below one.
  for (const h of [['https://*.co.uk/*'], ['https://*.uk/*'], ['https://*.github.io/*'], ['https://*.a.co.uk/*'], ['https://*.alice.github.io/*'], ['https://*.co.uk/*', 'https://a.test/*']]) {
    await warn({ host_permissions: h });
  }
  // Malformed content_scripts, and Manifest V2 hosts listed among permissions.
  await warn({ content_scripts: { a: 1 } });
  await warn({ content_scripts: 'x' });
  await warn({ content_scripts: [{ matches: 'https://cs.test/*', js: ['a.js'] }] });
  await warn({ content_scripts: [{ js: ['a.js'] }] });
  await warn({ content_scripts: [] });
  await t.attempt(() => chrome.management.getPermissionWarningsByManifest(JSON.stringify({ manifest_version: 2, name: 'x', version: '1', permissions: ['tabs', 'https://a.test/*', '<all_urls>'] })));
  await t.attempt(() => chrome.management.getPermissionWarningsByManifest(JSON.stringify({ manifest_version: 2, name: 'x', version: '1', permissions: ['https://a.test/*', 'https://b.test/*'] })));
  await t.attempt(() => chrome.management.getPermissionWarningsByManifest(JSON.stringify({ manifest_version: 3, name: 'x', version: '1', permissions: ['https://a.test/*'] })));
  await warn({ content_scripts: [{ matches: ['https://cs.test/*'], js: ['a.js'] }] });
  await warn({ content_scripts: [{ matches: ['https://cs.test/*'], js: ['a.js'] }], host_permissions: ['https://a.test/*'] });
  await warn({ optional_permissions: ['tabs'], optional_host_permissions: ['<all_urls>'] });
  await warn({ permissions: ['tabs', 'tabs'] });
  await warn({ permissions: [{ usbDevices: [] }] });
  await warn({ host_permissions: ['not a pattern'] });
  await warn({ permissions: ['declarativeNetRequest', 'topSites', 'favicon'] });
  await warn({ permissions: ['history', 'favicon'] });
  await warn({ permissions: ['tabs', 'sessions', 'favicon', 'topSites'] });
  // Manifests Chrome can't make an extension from, and text that isn't JSON.
  const raw = (s: string) => t.attempt(() => chrome.management.getPermissionWarningsByManifest(s));
  for (const m of [
    { name: 'x', version: '1' }, { manifest_version: 3, name: 'x' }, { manifest_version: 3, version: '1' }, { manifest_version: 2, name: 'x', version: '1', permissions: ['tabs'] },
    { manifest_version: 4, name: 'x', version: '1' }, { manifest_version: 3, name: '', version: '1' }, { manifest_version: 3, name: 'x', version: 'abc' },
    { manifest_version: 3, name: 'x', version: '1', permissions: 'tabs' }, { manifest_version: 3, name: 'x', version: '1', host_permissions: 'https://a.test/*' },
  ]) await raw(JSON.stringify(m));
  for (const s of ['', '{', '{"a":1,}', '{"a":1} x', "{'a':1}", 'nul', '1', '"x"', 'null', '{"a":}', '{"a" 1}', '\n\n  {"name": x}']) await raw(s);
}, { extension: 'minimal' });
