import zlib from 'node:zlib';

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function insideRoundedRect(x: number, y: number, w: number, h: number, r: number): boolean {
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const cx = Math.min(Math.max(x, r), w - 1 - r);
  const cy = Math.min(Math.max(y, r), h - 1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function insideCircle(x: number, y: number, cx: number, cy: number, r: number): boolean {
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

export function generateNodeDeskIconPng(size = 256): Buffer {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const bgRadius = Math.round(size * 0.22);

  // Clean geometric NodeDesk emblem: 3 server nodes connected in a shield/hub triangle
  const top = { x: size * 0.5, y: size * 0.27 };
  const left = { x: size * 0.28, y: size * 0.67 };
  const right = { x: size * 0.72, y: size * 0.67 };
  const center = { x: size * 0.5, y: size * 0.52 };
  const lineHalf = size * 0.032;
  const outerNodeR = size * 0.095;
  const centerNodeR = size * 0.068;

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type None

    for (let x = 0; x < size; x += 1) {
      const idx = rowStart + 1 + x * 4;
      if (!insideRoundedRect(x, y, size, size, bgRadius)) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      // Subtle architectural teal gradient (#0f766e -> #0d4f52)
      const t = (x * 0.35 + y * 0.65) / size;
      let r = Math.round(15 + (11 - 15) * t);
      let g = Math.round(118 + (79 - 118) * t);
      let b = Math.round(110 + (82 - 110) * t);

      // Soft inner border highlight
      if (!insideRoundedRect(x, y, size, size, bgRadius) || !insideRoundedRect(x - 4, y - 4, size - 8, size - 8, Math.max(4, bgRadius - 4))) {
        r = Math.min(255, r + 26);
        g = Math.min(255, g + 28);
        b = Math.min(255, b + 28);
      }

      // White connecting edges
      const onEdge =
        distToSegment(x, y, top.x, top.y, left.x, left.y) <= lineHalf ||
        distToSegment(x, y, top.x, top.y, right.x, right.y) <= lineHalf ||
        distToSegment(x, y, left.x, left.y, right.x, right.y) <= lineHalf ||
        distToSegment(x, y, top.x, top.y, center.x, center.y) <= lineHalf * 0.72 ||
        distToSegment(x, y, left.x, left.y, center.x, center.y) <= lineHalf * 0.72 ||
        distToSegment(x, y, right.x, right.y, center.x, center.y) <= lineHalf * 0.72;

      const onWhiteNode =
        insideCircle(x, y, top.x, top.y, outerNodeR) ||
        insideCircle(x, y, left.x, left.y, outerNodeR) ||
        insideCircle(x, y, right.x, right.y, outerNodeR) ||
        insideCircle(x, y, center.x, center.y, centerNodeR);

      const onInnerCut =
        insideCircle(x, y, top.x, top.y, outerNodeR * 0.45) ||
        insideCircle(x, y, left.x, left.y, outerNodeR * 0.45) ||
        insideCircle(x, y, right.x, right.y, outerNodeR * 0.45);

      if (onWhiteNode && !onInnerCut) {
        r = 248;
        g = 250;
        b = 252;
      } else if (onEdge && !onInnerCut) {
        r = 226;
        g = 245;
        b = 242;
      } else if (onInnerCut) {
        r = 15;
        g = 118;
        b = 110;
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function generateNodeDeskIconIco(): Buffer {
  // Modern Windows Vista–11 & electron-builder natively support PNG-encoded 256x256 ICO entries
  const png = generateNodeDeskIconPng(256);

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = icon
  header.writeUInt16LE(1, 4); // count = 1 image

  const entry = Buffer.alloc(16);
  entry[0] = 0; // width 0 represents 256px in ICO format
  entry[1] = 0; // height 0 represents 256px in ICO format
  entry[2] = 0; // palette count
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(png.length, 8); // image size
  entry.writeUInt32LE(6 + 16, 12); // offset to image data

  return Buffer.concat([header, entry, png]);
}
