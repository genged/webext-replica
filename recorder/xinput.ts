/**
 * Real keyboard and mouse input for the recorder, through the X server's XTEST extension.
 *
 * Playwright's input goes in through CDP, into a page; Chrome's own UI (shortcuts, the
 * toolbar, context menus, notification popups) never sees it. XTEST asks the X server to
 * treat an event as if it came from a keyboard or mouse, so Chrome gets ordinary input.
 * This is a minimal X11 client: it connects to the recorder's virtual display (Xvfb, from
 * $DISPLAY and $XAUTHORITY), reads the keyboard mapping, and sends XTEST FakeInput requests.
 * Protocol references: the X11 protocol (connection setup, QueryExtension = 98,
 * GetKeyboardMapping = 101, GetInputFocus = 43) and the XTEST extension (FakeInput = 2).
 */
import { readFileSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const KEY_PRESS = 2;
const KEY_RELEASE = 3;
const BUTTON_PRESS = 4;
const BUTTON_RELEASE = 5;
const MOTION = 6;

/** Keysyms for the names the recorder uses (X11 keysymdef.h). Letters and digits are their ASCII codes. */
const KEYSYMS: Record<string, number> = {
  control: 0xffe3,
  shift: 0xffe1,
  alt: 0xffe9,
  enter: 0xff0d,
  return: 0xff0d,
  escape: 0xff1b,
  tab: 0xff09,
  up: 0xff52,
  down: 0xff54,
  left: 0xff51,
  right: 0xff53,
  space: 0x20,
  backspace: 0xff08,
  delete: 0xffff,
};

const pad4 = (n: number) => (4 - (n % 4)) % 4;

/** The MIT-MAGIC-COOKIE-1 for a display number from an Xauthority file (big-endian records). */
function cookieFor(display: string): Buffer | undefined {
  const file = process.env.XAUTHORITY;
  if (!file) return undefined;
  const b = readFileSync(file);
  let at = 0;
  const field = () => {
    const n = b.readUInt16BE(at);
    const v = b.subarray(at + 2, at + 2 + n);
    at += 2 + n;
    return v;
  };
  while (at < b.length) {
    at += 2; // family
    field(); // address
    const number = field().toString();
    const name = field().toString();
    const data = field();
    if (name === 'MIT-MAGIC-COOKIE-1' && (number === display || number === '')) return Buffer.from(data);
  }
  return undefined;
}

export class XInput {
  private socket!: Socket;
  private buffered = Buffer.alloc(0);
  private waiting: Array<{ resolve: (reply: Buffer) => void; reject: (e: Error) => void }> = [];
  private setupDone?: (b: Buffer) => void;
  private xtest = 0;
  private minKeycode = 8;
  private keysymsPerKeycode = 0;
  private keymap: number[] = [];
  root = 0;
  width = 0;
  height = 0;

  /** Connect to $DISPLAY (":99" → /tmp/.X11-unix/X99) and look up XTEST and the keymap. */
  static async open(): Promise<XInput> {
    const x = new XInput();
    await x.init();
    return x;
  }

  private async init() {
    const display = /^:(\d+)/.exec(process.env.DISPLAY ?? '')?.[1];
    if (!display) throw new Error('xinput: $DISPLAY is not a local X display (run the recorder under xvfb-run)');
    this.socket = connect(`/tmp/.X11-unix/X${display}`);
    await new Promise<void>((resolve, reject) => {
      this.socket.once('connect', resolve);
      this.socket.once('error', reject);
    });
    this.socket.on('data', (d) => this.onData(d));
    this.socket.unref(); // don't keep the recorder alive

    // Connection setup: little-endian, protocol 11.0, with the display's cookie.
    const cookie = cookieFor(display);
    const name = Buffer.from(cookie ? 'MIT-MAGIC-COOKIE-1' : '');
    const data = cookie ?? Buffer.alloc(0);
    const req = Buffer.alloc(12 + name.length + pad4(name.length) + data.length + pad4(data.length));
    req.writeUInt8(0x6c, 0); // 'l': little-endian
    req.writeUInt16LE(11, 2);
    req.writeUInt16LE(0, 4);
    req.writeUInt16LE(name.length, 6);
    req.writeUInt16LE(data.length, 8);
    name.copy(req, 12);
    data.copy(req, 12 + name.length + pad4(name.length));
    const setup = await new Promise<Buffer>((resolve) => {
      this.setupDone = resolve;
      this.socket.write(req);
    });
    if (setup[0] !== 1) throw new Error(`xinput: the X server refused the connection: ${setup.subarray(8, 8 + setup[1]).toString()}`);
    const vendorLength = setup.readUInt16LE(24);
    const formats = setup[29];
    this.minKeycode = setup[34];
    const maxKeycode = setup[35];
    const screen = 40 + vendorLength + pad4(vendorLength) + formats * 8;
    this.root = setup.readUInt32LE(screen);
    this.width = setup.readUInt16LE(screen + 20);
    this.height = setup.readUInt16LE(screen + 22);

    // QueryExtension("XTEST")
    const ext = Buffer.from('XTEST');
    const q = Buffer.alloc(8 + ext.length + pad4(ext.length));
    q.writeUInt8(98, 0);
    q.writeUInt16LE(q.length / 4, 2);
    q.writeUInt16LE(ext.length, 4);
    ext.copy(q, 8);
    const ext_reply = await this.request(q);
    if (!ext_reply[8]) throw new Error('xinput: the X server has no XTEST extension');
    this.xtest = ext_reply[9];

    // GetKeyboardMapping(min..max)
    const count = maxKeycode - this.minKeycode + 1;
    const km = Buffer.alloc(8);
    km.writeUInt8(101, 0);
    km.writeUInt16LE(2, 2);
    km.writeUInt8(this.minKeycode, 4);
    km.writeUInt8(count, 5);
    const map = await this.request(km);
    this.keysymsPerKeycode = map[1];
    for (let i = 0; i < count * this.keysymsPerKeycode; i++) this.keymap.push(map.readUInt32LE(32 + i * 4));
  }

  private onData(d: Buffer) {
    this.buffered = Buffer.concat([this.buffered, d]);
    if (this.setupDone) {
      if (this.buffered.length < 8) return;
      const total = 8 + this.buffered.readUInt16LE(6) * 4;
      if (this.buffered.length < total) return;
      const done = this.setupDone;
      this.setupDone = undefined;
      const setup = this.buffered.subarray(0, total);
      this.buffered = this.buffered.subarray(total);
      done(setup);
    }
    for (;;) {
      if (this.buffered.length < 32) return;
      const kind = this.buffered[0];
      const total = kind === 1 ? 32 + this.buffered.readUInt32LE(4) * 4 : 32;
      if (this.buffered.length < total) return;
      const packet = this.buffered.subarray(0, total);
      this.buffered = this.buffered.subarray(total);
      // An error takes the place of the reply to the request that caused it. (Only requests
      // with replies are expected to fail: a window that closed while windows() asked about it.)
      if (kind === 0) {
        const e = new Error(`xinput: X error ${packet[1]} for request ${packet[10]}`);
        const w = this.waiting.shift();
        if (!w) throw e;
        w.reject(e);
      }
      if (kind === 1) this.waiting.shift()?.resolve(packet);
      // Events (kind >= 2) aren't selected, so none should arrive.
    }
  }

  private request(req: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      this.socket.write(req);
    });
  }

  /** A round trip: when it returns, the server has processed everything sent before. */
  private sync() {
    const r = Buffer.alloc(4);
    r.writeUInt8(43, 0); // GetInputFocus
    r.writeUInt16LE(1, 2);
    return this.request(r);
  }

  private fake(type: number, detail: number, x = 0, y = 0) {
    const r = Buffer.alloc(36);
    r.writeUInt8(this.xtest, 0);
    r.writeUInt8(2, 1); // FakeInput
    r.writeUInt16LE(9, 2);
    r.writeUInt8(type, 4);
    r.writeUInt8(detail, 5);
    r.writeUInt32LE(0, 8); // time: now
    r.writeUInt32LE(type === MOTION ? this.root : 0, 12);
    r.writeInt16LE(x, 24);
    r.writeInt16LE(y, 26);
    this.socket.write(r);
  }

  private keycode(name: string): number {
    const n = name.toLowerCase();
    const sym = KEYSYMS[n] ?? (n.length === 1 ? n.charCodeAt(0) : undefined);
    if (sym === undefined) throw new Error(`xinput: unknown key "${name}"`);
    const i = this.keymap.indexOf(sym);
    if (i < 0) throw new Error(`xinput: no key produces "${name}" in this keyboard map`);
    return this.minKeycode + Math.floor(i / this.keysymsPerKeycode);
  }

  /** Press a chord like "Control+Shift+Y" (modifiers held, then released in reverse). */
  async press(chord: string) {
    const codes = chord.split('+').map((k) => this.keycode(k));
    for (const c of codes) this.fake(KEY_PRESS, c);
    for (const c of [...codes].reverse()) this.fake(KEY_RELEASE, c);
    await this.sync();
  }

  /** Move the pointer to screen coordinates. */
  async move(x: number, y: number) {
    this.fake(MOTION, 0, Math.round(x), Math.round(y));
    await this.sync();
  }

  /** Click a mouse button (1 left, 3 right) at screen coordinates. */
  async click(x: number, y: number, button = 1) {
    this.fake(MOTION, 0, Math.round(x), Math.round(y));
    this.fake(BUTTON_PRESS, button);
    this.fake(BUTTON_RELEASE, button);
    await this.sync();
  }

  private small(opcode: number, window: number) {
    const r = Buffer.alloc(8);
    r.writeUInt8(opcode, 0);
    r.writeUInt16LE(2, 2);
    r.writeUInt32LE(window, 4);
    return this.request(r);
  }

  /**
   * The windows on screen: mapped, viewable children of the root, with their geometry
   * (QueryTree = 15, GetWindowAttributes = 3, GetGeometry = 14). With no window manager under
   * Xvfb, every Chrome window and popup is a direct child of the root.
   */
  async windows(): Promise<Array<{ id: number; x: number; y: number; width: number; height: number; overrideRedirect: boolean }>> {
    const tree = await this.small(15, this.root);
    const n = tree.readUInt16LE(16);
    const out = [];
    for (let i = 0; i < n; i++) {
      const id = tree.readUInt32LE(32 + i * 4);
      // BadWindow (3): it closed since QueryTree (a menu, while recorder/run.ts waits for one).
      const attrs = await this.small(3, id).catch(() => undefined);
      if (!attrs || attrs[26] !== 2) continue; // gone, or not viewable
      const g = await this.small(14, id).catch(() => undefined);
      if (!g) continue;
      out.push({ id, x: g.readInt16LE(12), y: g.readInt16LE(14), width: g.readUInt16LE(16), height: g.readUInt16LE(18), overrideRedirect: attrs[27] === 1 });
    }
    return out;
  }

  /**
   * A screenshot of part of the screen as a PNG (GetImage = 73, ZPixmap, from the root), for
   * finding Chrome's UI when writing cases. Assumes the 24/32-bit TrueColor visual Xvfb uses.
   */
  async screenshot(x: number, y: number, width: number, height: number): Promise<Buffer> {
    const r = Buffer.alloc(20);
    r.writeUInt8(73, 0);
    r.writeUInt8(2, 1); // ZPixmap
    r.writeUInt16LE(5, 2);
    r.writeUInt32LE(this.root, 4);
    r.writeInt16LE(x, 8);
    r.writeInt16LE(y, 10);
    r.writeUInt16LE(width, 12);
    r.writeUInt16LE(height, 14);
    r.writeUInt32LE(0xffffffff, 16); // all planes
    const reply = await this.request(r);
    const pixels = reply.subarray(32);
    // PNG: RGB rows, each prefixed by filter byte 0; BGRX in, RGB out.
    const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let row = 0; row < height; row++) {
      for (let col = 0; col < width; col++) {
        const i = (row * width + col) * 4;
        const o = row * (width * 3 + 1) + 1 + col * 3;
        raw[o] = pixels[i + 2];
        raw[o + 1] = pixels[i + 1];
        raw[o + 2] = pixels[i];
      }
    }
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const td = Buffer.concat([Buffer.from(type), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(td));
      return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // RGB
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }

  close() {
    this.socket.end();
  }
}
