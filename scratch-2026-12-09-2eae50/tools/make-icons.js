// Draws the app icon (a white rising line on cobalt) into PNG files. Run: node tools/make-icons.js
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG_TOP = [0x1c, 0x4f, 0xf0];
const BG_BOTTOM = [0x0d, 0x2f, 0xb8];
// Points of the line in a 0..1 box, kept inside the centre so masks never clip it.
const LINE = [[0.22, 0.66], [0.4, 0.5], [0.54, 0.58], [0.78, 0.32]];
const STROKE = 0.065;
const DOT = 0.075;
const BASE_Y = 0.76;
const SUB = 4; // 4x4 samples per pixel for smooth edges

function distToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function inMark(x, y) {
  for (let i = 0; i < LINE.length - 1; i += 1) if (distToSegment(x, y, LINE[i], LINE[i + 1]) <= STROKE / 2) return true;
  const [ex, ey] = LINE[LINE.length - 1];
  if (Math.hypot(x - ex, y - ey) <= DOT) return true;
  return Math.abs(y - BASE_Y) <= 0.014 && x >= 0.2 && x <= 0.8;
}

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size) {
  const rows = [];
  for (let py = 0; py < size; py += 1) {
    const row = Buffer.alloc(1 + size * 3);
    const t = py / (size - 1);
    const bg = BG_TOP.map((c, i) => c + (BG_BOTTOM[i] - c) * t);
    for (let px = 0; px < size; px += 1) {
      let hits = 0;
      for (let sy = 0; sy < SUB; sy += 1) {
        for (let sx = 0; sx < SUB; sx += 1) {
          if (inMark((px + (sx + 0.5) / SUB) / size, (py + (sy + 0.5) / SUB) / size)) hits += 1;
        }
      }
      const a = hits / (SUB * SUB);
      bg.forEach((c, i) => { row[1 + px * 3 + i] = Math.round(c * (1 - a) + 255 * a); });
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../icons/', import.meta.url);
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(new URL(name, out), png(size));
  console.log(`wrote icons/${name}`);
}
