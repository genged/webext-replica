/**
 * Blank images of a given size, for tabs.captureVisibleTab: the replica renders nothing, but
 * the image it returns has the size Chrome's would have (tabs/capture-rect) and decodes.
 */
import { deflateSync } from 'node:zlib';

/** CRC-32 as PNG chunks use it (zlib.crc32 needs Node 20.15). */
function crc32(bytes: Uint8Array): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

/** A white 1-bit greyscale PNG. */
export function blankPng(width: number, height: number): string {
  const chunk = (type: string, data: Uint8Array) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    out.set(data, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 1; // bit depth; colour type 0 (greyscale), deflate, no filter method, no interlace
  // Each row: a filter byte (0: none), then one bit per pixel (1: white).
  const stride = 1 + Math.ceil(width / 8);
  const rows = Buffer.alloc(stride * height, 0xff);
  for (let y = 0; y < height; y++) rows[y * stride] = 0;
  return base64(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', new Uint8Array(0)),
  ]));
}

/** A mid-grey baseline greyscale JPEG: every 8x8 block is "no change from the last, no detail". */
export function blankJpeg(width: number, height: number): string {
  const u16 = (n: number) => [n >> 8, n & 0xff];
  // A Huffman table with one 1-bit code ("0") for symbol 0: a DC difference of 0, and for AC
  // coefficients "end of block". So a block is the two bits 00.
  const huffman = (id: number) => [0xff, 0xc4, ...u16(20), id, 1, ...new Array(15).fill(0), 0];
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8);
  const scan = new Uint8Array(Math.ceil(blocks / 4)); // zero bits; the last byte is padded with ones
  const rest = (blocks * 2) % 8;
  if (rest) scan[scan.length - 1] = 0xff >> rest;
  return base64(Uint8Array.from([
    0xff, 0xd8, // start of image
    0xff, 0xdb, ...u16(67), 0, ...new Array(64).fill(1), // quantization table 0
    0xff, 0xc0, ...u16(11), 8, ...u16(height), ...u16(width), 1, 1, 0x11, 0, // frame: one component
    ...huffman(0x00), // DC table 0
    ...huffman(0x10), // AC table 0
    0xff, 0xda, ...u16(8), 1, 1, 0x00, 0, 63, 0, // scan
    ...scan,
    0xff, 0xd9, // end of image
  ]));
}
