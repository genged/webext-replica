import { defineCase } from '../../harness/case.js';

/** The MIME type and pixel size of a PNG or JPEG data URL, read from the image's header. */
function describe(dataUrl: string): { type: string; width: number; height: number } {
  const [head, base64] = dataUrl.split(',');
  const type = head.slice(5, head.indexOf(';'));
  const bin = atob(base64);
  const u16 = (i: number) => (bin.charCodeAt(i) << 8) | bin.charCodeAt(i + 1);
  if (type === 'image/png') return { type, width: u16(18), height: u16(22) }; // IHDR, below 65536
  // JPEG: segments from byte 2, each FF <marker> <length>; a start-of-frame holds the size.
  for (let i = 2; i < bin.length; ) {
    const marker = bin.charCodeAt(i + 1);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { type, width: u16(i + 7), height: u16(i + 5) };
    }
    i += 2 + u16(i + 2);
  }
  return { type, width: -1, height: -1 };
}

/** tabs.captureVisibleTab with `rect` and `scale`: the size of the image they give. */
export default defineCase('tabs/capture-rect', async (chrome, t) => {
  const win = await t.createWindow();
  // At most 2 captures per second (tabs/capture-language): space them out.
  const shoot = async (label: string, options: Record<string, unknown>) => {
    try {
      const url = await t.quiet(() => chrome.tabs.captureVisibleTab(win.id!, options as any));
      t.record(label, describe(url));
    } catch (e) {
      t.record(label, `error: ${(e as Error).message}`);
    }
    await t.wait(600);
  };
  const full = describe(await t.quiet(() => chrome.tabs.captureVisibleTab(win.id!, { format: 'png' as any })));
  await t.wait(600);
  t.record('whole view', full);
  const rect = { x: 10, y: 20, width: 100, height: 50 };
  await shoot('rect png', { format: 'png', rect });
  await shoot('rect jpeg', { format: 'jpeg', rect });
  await shoot('rect, default format', { rect });
  // scale multiplies the rect: its image is twice, or half, as large.
  await shoot('rect, scale 2', { format: 'png', rect, scale: 2 });
  await shoot('rect, scale 0.5', { format: 'png', rect, scale: 0.5 });
  // The scaled rect is rounded outward to whole pixels: 3.3..36.3 by 6.6..23.1 is 34x18.
  await shoot('rect, scale 0.33', { format: 'png', rect, scale: 0.33 });
  // In 32-bit floats: 100 * 0.07 is 7 there, and just over 7 (so 8 pixels) in doubles.
  await shoot('100x100, scale 0.07', { format: 'png', rect: { x: 0, y: 0, width: 100, height: 100 }, scale: 0.07 });
  await shoot('rect, scale 0.001', { format: 'png', rect, scale: 0.001 });
  // Without a rect, scale does nothing. An empty rect, or a scale of 0, is no rect.
  await shoot('scale 0.5, no rect', { format: 'png', scale: 0.5 });
  await shoot('scale 2, no rect', { format: 'png', scale: 2 });
  await shoot('rect, scale 0', { format: 'png', rect, scale: 0 });
  await shoot('rect with no width', { format: 'png', rect: { x: 0, y: 0, width: 0, height: 50 } });
  await shoot('rect with no height', { format: 'png', rect: { x: 0, y: 0, width: 50, height: 0 } });
  // A rect that reaches past the view is cut to it; one that starts past it fails.
  await shoot('past the right edge', { format: 'png', rect: { x: full.width - 40, y: 0, width: 100, height: 50 } });
  await shoot('past the bottom edge', { format: 'png', rect: { x: 0, y: full.height - 30, width: 100, height: 50 } });
  await shoot('last pixel', { format: 'png', rect: { x: full.width - 1, y: full.height - 1, width: 100, height: 50 } });
  await shoot('larger than the view', { format: 'png', rect: { x: 0, y: 0, width: 5000, height: 5000 } });
  await shoot('starts at the right edge', { format: 'png', rect: { x: full.width, y: 0, width: 100, height: 50 } });
  await shoot('outside', { format: 'png', rect: { x: 5000, y: 5000, width: 100, height: 50 } });
  // It is the scaled rect that is cut to the view: 120..1320 by 240..840 leaves 1160x480,
  // and at 50 times it starts below the view.
  await shoot('rect, scale 12', { format: 'png', rect, scale: 12 });
  await shoot('rect, scale 50', { format: 'png', rect, scale: 50 });
  const corner = { x: full.width - 41, y: full.height - 31, width: 100, height: 50 };
  await shoot('corner, scale 2', { format: 'png', rect: corner, scale: 2 });
  await shoot('corner, scale 0.33', { format: 'png', rect: corner, scale: 0.33 });
  await t.wait(600);
  // A capture that fails counts toward the quota of 2 per second.
  const burst = await t.quiet(() => Promise.allSettled([{ x: 5000, y: 0, width: 1, height: 1 }, { x: 5000, y: 0, width: 1, height: 1 }, rect]
    .map((r) => chrome.tabs.captureVisibleTab(win.id!, { rect: r } as any))));
  t.record('burst', burst.map((r) => (r.status === 'fulfilled' ? 'ok' : String((r.reason as Error).message))));
  await t.wait(1100);
  // Validation: whole numbers from 0 for the rect, all four of them; a number from 0 for scale.
  await t.attempt(() => chrome.tabs.captureVisibleTab(win.id!, { rect: { x: -1, y: 0, width: 10, height: 10 } } as any));
  await t.attempt(() => chrome.tabs.captureVisibleTab(win.id!, { rect: { x: 0, y: 0, width: 10.5, height: 10 } } as any));
  await t.attempt(() => chrome.tabs.captureVisibleTab(win.id!, { rect: { x: 0, y: 0, width: 10 } } as any));
  await t.attempt(() => chrome.tabs.captureVisibleTab(win.id!, { rect: {} } as any));
  await t.attempt(() => chrome.tabs.captureVisibleTab(win.id!, { scale: -1 } as any));
  await t.attempt(() => chrome.tabs.captureVisibleTab(win.id!, { scale: '2' } as any));
}, {
  covers: ['tabs.captureVisibleTab'],
  coversOptions: {
    'tabs.captureVisibleTab': ['options.rect', 'options.rect.x', 'options.rect.y', 'options.rect.width', 'options.rect.height', 'options.scale'],
  },
});
