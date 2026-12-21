import test from 'node:test';
import assert from 'node:assert/strict';
import { generateNodeDeskIconIco, generateNodeDeskIconPng } from './iconGenerator';

test('generateNodeDeskIconPng returns valid PNG header and non-empty bytes', () => {
  const png = generateNodeDeskIconPng(64);
  assert.ok(png.length > 200);
  assert.deepEqual(
    [...png.subarray(0, 8)],
    [137, 80, 78, 71, 13, 10, 26, 10],
  );
  assert.equal(png.readUInt32BE(16), 64);
  assert.equal(png.readUInt32BE(20), 64);
});

test('generateNodeDeskIconIco wraps valid 256x256 PNG inside Windows ICO container', () => {
  const ico = generateNodeDeskIconIco();
  assert.equal(ico.readUInt16LE(0), 0); // reserved
  assert.equal(ico.readUInt16LE(2), 1); // ICO type
  assert.equal(ico.readUInt16LE(4), 1); // 1 image
  assert.equal(ico[6], 0); // 256px width
  assert.equal(ico[7], 0); // 256px height
  const imgSize = ico.readUInt32LE(14);
  const imgOffset = ico.readUInt32LE(18);
  assert.equal(imgOffset, 22);
  assert.equal(imgOffset + imgSize, ico.length);
  assert.deepEqual(
    [...ico.subarray(22, 30)],
    [137, 80, 78, 71, 13, 10, 26, 10],
  );
});
