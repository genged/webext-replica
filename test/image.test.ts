import { inflateSync } from 'node:zlib';
import { expect, test } from 'vitest';
import { blankJpeg, blankPng } from '../src/fake/image.js';

test('blankPng is a PNG of the given size whose data fills every row', () => {
  const png = Buffer.from(blankPng(34, 18), 'base64');
  expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([34, 18]);
  const idat = png.indexOf('IDAT');
  const rows = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
  expect(rows.length).toBe(18 * (1 + 5)); // a filter byte and 34 bits per row
});

test('blankJpeg is a JPEG of the given size with two bits per 8x8 block', () => {
  const jpeg = Buffer.from(blankJpeg(34, 18), 'base64');
  expect([jpeg[0], jpeg[1]]).toEqual([0xff, 0xd8]);
  const frame = jpeg.indexOf(Buffer.from([0xff, 0xc0]));
  expect([jpeg.readUInt16BE(frame + 7), jpeg.readUInt16BE(frame + 5)]).toEqual([34, 18]);
  // 5 x 3 blocks: 30 bits, so 4 bytes, the last padded with two 1 bits.
  expect([...jpeg.subarray(-6)]).toEqual([0, 0, 0, 0x03, 0xff, 0xd9]);
});
