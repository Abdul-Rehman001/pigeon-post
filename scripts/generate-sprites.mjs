import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('web/public/sprites');
fs.mkdirSync(path.join(OUT_DIR, 'avatars'), { recursive: true });

// ---- Minimal pure-Node PNG encoder (RGBA 8-bit) ----
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, t, data, crc]);
}
function encodePNG(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---- Blueprint & supporting village palette ----
const C = {
  _: [0, 0, 0, 0],
  I: hex('#2B1D2F'), // ink outline
  P: hex('#F4E4C1'), // paper bg
  p: hex('#E6D0A0'), // paper shade
  W: hex('#FFF8E7'), // cream white
  U: hex('#8B5A3C'), // wood main
  u: hex('#643C26'), // wood dark
  L: hex('#B58057'), // wood light
  R: hex('#B33A3A'), // seal red
  r: hex('#852525'), // dark red
  s: hex('#D95F5F'), // light red / blush
  S: hex('#7EC4CF'), // sky
  b: hex('#5699A8'), // sky dark / slate blue
  B: hex('#A7DCE3'), // sky highlight
  G: hex('#6A994E'), // grass
  g: hex('#4B7235'), // grass dark
  E: hex('#92BE6C'), // grass highlight
  Y: hex('#E8B84A'), // gold / brass / beak
  y: hex('#C4922C'), // gold dark
  O: hex('#D4713B'), // fox orange
  o: hex('#A34D22'), // fox dark
  M: hex('#9CA8B3'), // pigeon grey
  m: hex('#74818D'), // pigeon dark
  N: hex('#CFD8DC'), // pigeon light
  T: hex('#9E8A78'), // stone grey
  t: hex('#736355'), // stone dark
  V: hex('#5E4B63'), // dusty plum
  K: hex('#F4D03F'), // bright sparkle yellow
  H: hex('#E0B892'), // warm tan
};

function hex(h) {
  const v = h.replace('#', '');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16), 255];
}

class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = Buffer.alloc(w * h * 4);
  }
  px(x, y, col) {
    const ix = Math.floor(x), iy = Math.floor(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    const c = typeof col === 'string' ? (C[col] ?? hex(col)) : col;
    if (!c || c[3] === 0) return;
    const i = (iy * this.w + ix) * 4;
    this.data[i] = c[0]; this.data[i + 1] = c[1]; this.data[i + 2] = c[2]; this.data[i + 3] = c[3];
  }
  clear(x, y, w, h) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const ix = Math.floor(x + dx), iy = Math.floor(y + dy);
        if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) continue;
        const i = (iy * this.w + ix) * 4;
        this.data[i + 3] = 0;
      }
    }
  }
  rect(x, y, w, h, col) {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) this.px(x + dx, y + dy, col);
  }
  box(x, y, w, h, fill, border = 'I') {
    this.rect(x, y, w, h, border);
    if (w > 2 && h > 2) this.rect(x + 1, y + 1, w - 2, h - 2, fill);
  }
  line(x0, y0, x1, y1, col) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    while (true) {
      this.px(x0, y0, col);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  stamp(rows, ox = 0, oy = 0) {
    for (let y = 0; y < rows.length; y++) {
      const row = rows[y];
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch !== '.' && ch !== ' ' && C[ch]) this.px(ox + x, oy + y, C[ch]);
      }
    }
  }
  blit(other, ox = 0, oy = 0) {
    for (let y = 0; y < other.h; y++) {
      for (let x = 0; x < other.w; x++) {
        const si = (y * other.w + x) * 4;
        if (other.data[si + 3] === 0) continue;
        this.px(ox + x, oy + y, [other.data[si], other.data[si + 1], other.data[si + 2], other.data[si + 3]]);
      }
    }
  }
  save(rel) {
    const out = path.join(OUT_DIR, rel);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, encodePNG(this.w, this.h, this.data));
  }
}

function makeSheet(frames, file) {
  const fw = frames[0].w, fh = frames[0].h;
  const sheet = new Canvas(fw * frames.length, fh);
  frames.forEach((f, idx) => sheet.blit(f, idx * fw, 0));
  sheet.save(file);
}

// ---- 1. Avatars (16x16 crisp pixel characters) ----
const avatars = {
  pigeon: [
    '......IIII......',
    '.....IMNNMI.....',
    '....IMNWWNI.....',
    '....IMNIANI.....',
    '....IMNNNMIY....',
    '.....IMMMMII....',
    '....IBBGGMI.....',
    '...IMNNNNNMI....',
    '...IMNMMMNNI....',
    '..IMMmMMMmmMI...',
    '..IMmMMMMMmMI...',
    '..IIMMMMMMMII...',
    '...IIIMMMIII....',
    '.....IR.RI......',
    '....IRR.RRI.....',
    '................',
  ],
  fox: [
    '..II........II..',
    '.IOOI......IOOI.',
    '.IOWI.IIII.IWOI.',
    '.IOOIOOOOOOIOOI.',
    '.IOOOOOOOOOOOOI.',
    '..IOOWOOOOOWOI..',
    '..IOOIOWWOIOOI..',
    '..IWWOOOOOOWWI..',
    '..IWWOWIIWOWWI..',
    '...IWWWWWWWWI...',
    '...IIOWWWWOII...',
    '....IOOWWOOI....',
    '...IOOOOOOOOI...',
    '...IooOOOOooI...',
    '....III..III....',
    '................',
  ],
  frog: [
    '................',
    '...III....III...',
    '..IGWGI..IGWGI..',
    '..IGIGI..IGIGI..',
    '..IGGGIGIGGGGI..',
    '.IGGGGGGGGGGGGI.',
    '.IGGEEGGGGEEGGI.',
    '.IGGsGGIIGGsGGI.',
    '.IGGGGGGGGGGGGI.',
    '.IGGWWPPPPWWGGI.',
    '..IGWWWWWWWWGI..',
    '..IGgWWWWWWgGI..',
    '...IGgWWWWgGI...',
    '...IIgGGGGgII...',
    '..IgggI..IgggI..',
    '................',
  ],
  owl: [
    '...II......II...',
    '..IUUIIIIIUUUI..',
    '..IUUUUUUUUUUI..',
    '..IUWWUIUWWUUI..',
    '..IUWIUIUIWUI...',
    '..IUWWUIUWWUUI..',
    '..IUUUYYYYUUUI..',
    '..IUUUUIYUUUUI..',
    '..IuUPPPPPPuUI..',
    '.IuUPPuPPuPPuUI.',
    '.IuUPPPuPPPPuUI.',
    '.IuUPPuPPuPPuUI.',
    '..IIuPPPPPPuII..',
    '....IYI..IYI....',
    '...IYYI..IYYI...',
    '................',
  ],
  cat: [
    '..II......II....',
    '.IYYI....IYYI...',
    '.IYSI.II.ISYI...',
    '.IYYIYYYYIYYI...',
    '.IYYYYYYYYYYI...',
    '..IYIYYYYIYI....',
    '..IYYsYYsYYI....',
    '.IYYYIYYIYYYI...',
    '.IYYYYYYYYYYI...',
    '..IIWWYYWWII....',
    '...IYYYYYYYYI...',
    '...IyyYYYYyyI...',
    '...IYYI..IYYI...',
    '...IWWII..IIW...',
    '....III...II....',
    '................',
  ],
  mushroom: [
    '................',
    '.....IIIIII.....',
    '...IIRRRRRRII...',
    '..IRRWWRRRRWR...',
    '.IRRWWRRRRRRRI..',
    '.IRRRRRRRWWRRI..',
    'IRRRWWRRRRRRRRI.',
    'IRRRRRRRRRWWRRI.',
    'IIIIIIIIIIIIIIII',
    '...IWWWWWWWWI...',
    '...IWWWIWIWWWI..',
    '...IWWsWWWsWWI..',
    '...IWWWWWWWWI...',
    '...IPPPPPPPPI...',
    '....IIIIIIII....',
    '................',
  ],
  bee: [
    '......I..I......',
    '.....IWIIWI.....',
    '....IWWIIWWI....',
    '...IIWWIIWWII...',
    '..IYYYYYYYYYYI..',
    '..IYIYYYYYYIYI..',
    '..IYYsYYYYsYYI..',
    '.IIYYYYYYYYYYII.',
    '.IIIIIIIIIIIIII.',
    '.IYYYYYYYYYYYYI.',
    '.IIIIIIIIIIIIII.',
    '.IYYYYYYYYYYYYI.',
    '..IIIIIIIIIIII..',
    '...IIYYYYYYII...',
    '.....II..II.....',
    '................',
  ],
  duck: [
    '................',
    '......IIIII.....',
    '.....IWWWWWI....',
    '....IWWWWWWWI...',
    '....IWWWIWWWI...',
    '....IWWWWWYYYO..',
    '....IWWWWYYYYI..',
    '.....IWWWWWWII..',
    '...IIWWWWWWWWI..',
    '..IWWWWPPWWWWWII',
    '.IWWWPPPPPPWWWWI',
    '.IWWWWWPPWWWWWWI',
    '..IWWWWWWWWWWWI.',
    '...IIIIIIIIIII..',
    '....IYYI..IYYI..',
    '................',
  ],
};
for (const [id, rows] of Object.entries(avatars)) {
  const c = new Canvas(16, 16);
  c.stamp(rows, 0, 0);
  c.save(`avatars/${id}.png`);
}

// ---- 2. Village Landmarks ----
function drawMailboxBase(c, flagUp = false, letterPeek = 0, bounceY = 0) {
  // Ground shadow
  c.rect(10, 29, 12, 2, 'g');
  // Post
  c.box(14, 16, 4, 14, 'U', 'I');
  c.line(15, 17, 15, 28, 'L');
  // Box body
  const by = 7 + bounceY;
  c.box(6, by, 20, 12, 'b', 'I');
  c.rect(7, by + 1, 18, 3, 'S');
  c.rect(7, by + 2, 18, 1, 'B');
  // Rounded top edge carved
  c.clear(6, by, 1, 1); c.clear(25, by, 1, 1);
  c.px(7, by, 'I'); c.px(24, by, 'I');
  // Door arch on left side
  c.box(7, by + 4, 7, 7, 'm', 'I');
  c.rect(8, by + 5, 5, 5, 'M');
  c.px(11, by + 7, 'Y');
  // Flag
  if (flagUp) {
    c.box(18, by - 5, 2, 12, 'R', 'I');
    c.box(19, by - 5, 7, 5, 'R', 'I');
    c.rect(20, by - 4, 5, 1, 's');
  } else {
    c.box(17, by + 7, 10, 2, 'R', 'I');
    c.box(24, by + 5, 3, 5, 'R', 'I');
  }
  // Tiny envelope peeking out if mail arrived
  if (letterPeek > 0) {
    const ex = 8 - letterPeek;
    c.box(ex, by + 3, 7, 5, 'W', 'I');
    c.line(ex + 1, by + 4, ex + 3, by + 6, 'p');
    c.line(ex + 5, by + 4, ex + 3, by + 6, 'p');
    c.px(ex + 3, by + 5, 'R');
  }
}

{
  const c = new Canvas(32, 32);
  drawMailboxBase(c, false, 0, 0);
  c.save('mailbox-idle.png');
}
{
  const frames = [];
  for (let f = 0; f < 4; f++) {
    const c = new Canvas(32, 32);
    const bounce = f === 1 ? -1 : f === 3 ? 0 : 0;
    const peek = f === 0 ? 2 : f === 1 ? 3 : f === 2 ? 2 : 3;
    drawMailboxBase(c, true, peek, bounce);
    // Sparkles around flag
    if (f % 2 === 0) {
      c.px(27, 1, 'K'); c.px(28, 2, 'W'); c.px(27, 3, 'K'); c.px(26, 2, 'W');
      c.px(3, 5, 'K');
    } else {
      c.px(29, 4, 'K'); c.px(4, 2, 'K'); c.px(5, 3, 'W'); c.px(3, 3, 'W');
    }
    frames.push(c);
  }
  makeSheet(frames, 'mailbox-alert.png');
}

// Writing Desk (48x32)
{
  const c = new Canvas(48, 32);
  // Shadow
  c.rect(4, 28, 40, 3, 'g');
  // Legs
  c.box(6, 17, 4, 12, 'u', 'I');
  c.box(38, 17, 4, 12, 'u', 'I');
  // Under-panel drawer
  c.box(10, 17, 28, 6, 'U', 'I');
  c.rect(11, 18, 26, 1, 'L');
  c.box(22, 19, 4, 2, 'Y', 'I');
  // Desktop surface
  c.box(3, 12, 42, 6, 'U', 'I');
  c.rect(4, 13, 40, 2, 'L');
  c.rect(4, 15, 40, 1, 'U');
  // Parchment sheet on desk
  c.box(16, 7, 16, 8, 'P', 'I');
  c.rect(17, 8, 14, 6, 'W');
  c.line(19, 10, 27, 10, 't');
  c.line(19, 12, 25, 12, 't');
  // Red wax seal stamp
  c.box(26, 11, 4, 4, 'R', 'I');
  c.px(27, 12, 's');
  // Ink bottle
  c.box(8, 8, 5, 6, 'V', 'I');
  c.rect(9, 7, 3, 2, 'I');
  c.px(9, 10, 'S');
  // Quill feather
  c.line(11, 8, 16, 2, 'I');
  c.line(12, 8, 16, 3, 'W');
  c.px(15, 2, 'W'); c.px(14, 3, 'W'); c.px(13, 5, 'P');
  // Stacked letters on right
  c.box(34, 9, 9, 5, 'P', 'I');
  c.box(35, 7, 8, 4, 'W', 'I');
  c.px(39, 9, 'R');
  // Little candle
  c.box(39, 4, 3, 4, 'W', 'I');
  c.px(40, 3, 'I'); c.px(40, 2, 'K'); c.px(40, 1, 'O');
  c.save('desk.png');
}

// Cottage / Friends' house (32x32 base + 4-frame smoke sheet)
function drawHouse(c, smokePhase = 0) {
  c.rect(3, 29, 26, 2, 'g');
  // Chimney
  c.box(21, 5, 5, 9, 'T', 'I');
  c.rect(22, 6, 1, 6, 't');
  // Chimney smoke puffs (stepped!)
  const sy = smokePhase;
  c.box(22, 3 - (sy % 3), 3, 2, 'W', 'M');
  if (sy >= 1) c.box(24, 1 - (sy % 2), 2, 2, 'W', 'M');

  // Roof (red shingles stepped pyramid)
  for (let i = 0; i < 8; i++) {
    const w = 14 + i * 2;
    const x = 16 - Math.floor(w / 2);
    const y = 7 + i;
    c.rect(x, y, w, 1, 'I');
    if (w > 2) c.rect(x + 1, y, w - 2, 1, i % 2 === 0 ? 'R' : 'r');
  }
  c.rect(9, 7, 14, 1, 'I');
  // Roof highlight line
  c.line(10, 8, 21, 8, 's');

  // Walls
  c.box(6, 15, 20, 15, 'P', 'I');
  c.rect(7, 16, 18, 13, 'P');
  c.rect(7, 16, 18, 1, 'p');
  // Timber beams
  c.rect(6, 15, 2, 15, 'U');
  c.rect(24, 15, 2, 15, 'U');
  c.rect(6, 29, 20, 1, 'I');
  c.rect(6, 15, 1, 15, 'I');
  c.rect(25, 15, 1, 15, 'I');

  // Door
  c.box(13, 20, 6, 10, 'U', 'I');
  c.rect(14, 21, 4, 8, 'u');
  c.px(17, 25, 'Y');

  // Glowing cozy windows
  c.box(8, 20, 4, 4, 'K', 'I');
  c.rect(9, 21, 2, 2, 'Y');
  c.box(20, 20, 4, 4, 'K', 'I');
  c.rect(21, 21, 2, 2, 'Y');
}
{
  const c = new Canvas(32, 32);
  drawHouse(c, 0);
  c.save('house.png');
}
{
  const frames = [0, 1, 2, 3].map((p) => {
    const c = new Canvas(32, 32);
    drawHouse(c, p);
    return c;
  });
  makeSheet(frames, 'house-smoke.png');
}

// Keepsake Box (32x32)
{
  const c = new Canvas(32, 32);
  c.rect(4, 28, 24, 3, 'g');
  // Main wooden chest
  c.box(5, 15, 22, 14, 'U', 'I');
  c.rect(6, 16, 20, 2, 'u');
  c.rect(6, 24, 20, 4, 'u');
  // Lid
  c.box(4, 10, 24, 6, 'U', 'I');
  c.rect(5, 11, 22, 2, 'L');
  // Vertical brass straps
  c.rect(8, 10, 2, 19, 'y');
  c.rect(22, 10, 2, 19, 'y');
  // Lock clasp
  c.box(14, 14, 4, 5, 'Y', 'I');
  c.px(15, 16, 'I'); c.px(16, 16, 'I');
  // Red ribbon bow on top
  c.box(11, 7, 4, 3, 'R', 'I');
  c.box(17, 7, 4, 3, 'R', 'I');
  c.box(14, 8, 4, 3, 's', 'I');
  // Peek corner of a letter
  c.box(12, 11, 8, 2, 'W', 'I');
  c.save('keepsake-box.png');
}

// Signpost (32x32)
{
  const c = new Canvas(32, 32);
  c.rect(10, 28, 12, 3, 'g');
  c.box(14, 10, 4, 20, 'U', 'I');
  c.rect(15, 11, 1, 18, 'L');
  // Pointing board right
  c.box(6, 10, 18, 6, 'P', 'I');
  c.rect(7, 11, 16, 4, 'H');
  c.line(24, 10, 27, 13, 'I');
  c.line(24, 15, 27, 13, 'I');
  c.rect(23, 11, 2, 4, 'H');
  c.px(25, 12, 'H'); c.px(25, 13, 'H');
  c.px(26, 13, 'I');
  c.line(9, 13, 19, 13, 'u');
  // Lower board left
  c.box(10, 18, 14, 5, 'U', 'I');
  c.rect(11, 19, 12, 3, 'L');
  c.px(9, 19, 'I'); c.px(8, 20, 'I'); c.px(9, 21, 'I');
  c.px(9, 20, 'L');
  c.save('signpost.png');
}

// Tree (24x32)
{
  const c = new Canvas(24, 32);
  c.rect(5, 29, 14, 2, 'g');
  c.box(9, 18, 6, 12, 'U', 'I');
  c.rect(10, 19, 2, 10, 'L');
  // Canopy puffs
  c.box(4, 9, 16, 11, 'G', 'I');
  c.box(7, 4, 10, 8, 'G', 'I');
  c.box(2, 12, 20, 6, 'G', 'I');
  c.rect(5, 10, 14, 9, 'G');
  c.rect(8, 5, 8, 6, 'G');
  c.rect(3, 13, 18, 4, 'G');
  // Highlights
  c.rect(8, 6, 5, 2, 'E');
  c.rect(5, 11, 6, 2, 'E');
  c.rect(13, 10, 4, 2, 'E');
  // Shading
  c.rect(4, 17, 16, 2, 'g');
  c.rect(15, 13, 4, 4, 'g');
  // Tiny red berries/apples
  c.px(7, 14, 'R'); c.px(16, 11, 'R'); c.px(11, 9, 'R');
  c.save('tree.png');
}

// Meadow flowers (16x16)
{
  const c = new Canvas(16, 16);
  // Grass tufts
  c.line(3, 14, 3, 11, 'g'); c.line(6, 14, 6, 9, 'g');
  c.line(11, 14, 11, 10, 'g'); c.line(13, 14, 13, 12, 'g');
  // Flower 1 (red)
  c.box(5, 6, 3, 3, 'R', 'R'); c.px(6, 7, 'K');
  // Flower 2 (cream)
  c.box(10, 8, 3, 3, 'W', 'W'); c.px(11, 9, 'Y');
  // Flower 3 (sky blue)
  c.px(3, 10, 'S'); c.px(2, 10, 'B'); c.px(4, 10, 'B'); c.px(3, 9, 'B'); c.px(3, 11, 'K');
  c.save('flower.png');
}

// Cloud (48x16)
{
  const c = new Canvas(48, 16);
  c.box(6, 8, 36, 7, 'W', 'B');
  c.box(12, 4, 18, 7, 'W', 'B');
  c.box(24, 6, 12, 5, 'W', 'B');
  c.rect(7, 9, 34, 5, 'W');
  c.rect(13, 5, 16, 5, 'W');
  c.rect(25, 7, 10, 4, 'W');
  c.save('cloud.png');
}

// ---- 3. Carrier travel sprite sheets (4 frames of 24x24) ----
{
  // Superfast mail: winged speeding parcel
  const frames = [0, 1, 2, 3].map((f) => {
    const c = new Canvas(24, 24);
    const by = f % 2 === 0 ? 7 : 6;
    // Speed lines
    const lx = f % 2 === 0 ? 0 : 1;
    c.line(lx, by + 2, lx + 4, by + 2, 'R');
    c.line(lx + 1, by + 5, lx + 3, by + 5, 'Y');
    c.line(lx, by + 8, lx + 4, by + 8, 'S');
    // Parcel box
    c.box(6, by, 13, 10, 'H', 'I');
    c.rect(7, by + 1, 11, 2, 'P');
    // Tape & red stamp
    c.rect(12, by + 1, 2, 8, 'R');
    c.rect(7, by + 5, 11, 2, 'R');
    c.box(14, by + 2, 3, 2, 'S', 'I');
    // Little fluttering wings
    const wy = f % 2 === 0 ? by - 3 : by + 1;
    c.box(10, wy, 6, 3, 'W', 'I');
    c.rect(11, wy + 1, 4, 1, 'B');
    return c;
  });
  makeSheet(frames, 'carrier-superfast-travel.png');
}

{
  // Letter: bobbing wax-sealed envelope
  const frames = [0, 1, 2, 3].map((f) => {
    const c = new Canvas(24, 24);
    const by = f === 1 ? 6 : f === 3 ? 8 : 7;
    // Ground dust puff
    c.px(4 + (f % 2), 18, 'P'); c.px(6, 19, 'p');
    // Envelope body
    c.box(4, by, 16, 11, 'P', 'I');
    c.rect(5, by + 1, 14, 9, 'W');
    // Flap V
    c.line(5, by + 1, 11, by + 6, 'p');
    c.line(18, by + 1, 12, by + 6, 'p');
    // Red wax seal
    c.box(10, by + 4, 4, 4, 'R', 'I');
    c.px(11, by + 5, 's');
    return c;
  });
  makeSheet(frames, 'carrier-letter-travel.png');
}

{
  // Pigeon: flapping village pigeon with scroll
  const frames = [0, 1, 2, 3].map((f) => {
    const c = new Canvas(24, 24);
    const by = f === 0 ? 7 : f === 1 ? 6 : f === 2 ? 7 : 8;
    // Tail
    c.box(2, by + 4, 4, 3, 'm', 'I');
    // Body
    c.box(5, by + 2, 10, 7, 'M', 'I');
    c.rect(6, by + 3, 8, 4, 'N');
    // Neck + head
    c.box(13, by - 2, 6, 6, 'M', 'I');
    c.rect(14, by - 1, 4, 4, 'N');
    c.rect(14, by + 2, 4, 1, 'G'); // iridescent sheen
    c.px(17, by, 'I'); // eye
    // Beak
    c.box(19, by + 1, 3, 2, 'Y', 'I');
    // Wing (cycles up/mid/down)
    if (f === 0) {
      c.box(7, by - 4, 6, 5, 'N', 'I');
      c.rect(8, by - 3, 4, 3, 'm');
    } else if (f === 1) {
      c.box(6, by + 2, 7, 4, 'N', 'I');
      c.rect(7, by + 3, 5, 2, 'm');
    } else if (f === 2) {
      c.box(7, by + 6, 6, 5, 'N', 'I');
      c.rect(8, by + 7, 4, 3, 'm');
    } else {
      c.box(7, by + 1, 6, 4, 'N', 'I');
      c.rect(8, by + 2, 4, 2, 'm');
    }
    // Tied scroll dangling from feet
    c.px(10, by + 9, 'R'); c.px(12, by + 9, 'R');
    c.box(9, by + 10, 7, 4, 'P', 'I');
    c.rect(12, by + 10, 1, 4, 'R');
    return c;
  });
  makeSheet(frames, 'carrier-pigeon-travel.png');
}

// ---- 4. Full opening animation sprite sheets (48x48 frames) ----

// Superfast Mail: 4 frames - parcel drops, lid rattles, lid pops with sparkles, open glowing box!
{
  const frames = [0, 1, 2, 3].map((f) => {
    const c = new Canvas(48, 48);
    // Warm paper halo shadow
    c.rect(10, 39, 28, 4, 'p');

    if (f === 0) {
      // Parcel intact, slight bounce in
      c.box(11, 18, 26, 20, 'H', 'I');
      c.rect(12, 19, 24, 3, 'P');
      c.rect(22, 19, 4, 18, 'R');
      c.rect(12, 27, 24, 4, 'R');
      c.box(29, 21, 5, 4, 'S', 'I');
      // Motion arrows above
      c.line(24, 6, 24, 14, 'R');
      c.line(21, 11, 24, 14, 'R');
      c.line(27, 11, 24, 14, 'R');
    } else if (f === 1) {
      // Parcel squashes and rattles before popping!
      c.box(9, 21, 30, 17, 'H', 'I');
      c.rect(10, 22, 28, 3, 'P');
      c.rect(22, 22, 4, 15, 'R');
      c.rect(10, 29, 28, 4, 'R');
      // Lid lifting slightly
      c.box(9, 17, 30, 5, 'P', 'I');
      c.rect(10, 18, 28, 2, 'H');
      // Shake lines
      c.line(6, 24, 6, 30, 'I');
      c.line(41, 24, 41, 30, 'I');
      c.rect(14, 16, 20, 1, 'K');
    } else if (f === 2) {
      // POP! Lid flies up, confetti & sparkles burst!
      // Box body
      c.box(11, 24, 26, 14, 'H', 'I');
      c.rect(22, 25, 4, 12, 'R');
      // Dark inside
      c.rect(12, 25, 24, 3, 'u');
      // Letter shooting up
      c.box(15, 13, 18, 13, 'W', 'I');
      c.line(18, 17, 29, 17, 't');
      c.line(18, 20, 27, 20, 't');
      // Lid tilted high above
      c.box(10, 5, 28, 5, 'P', 'I');
      c.rect(22, 5, 4, 5, 'R');
      // Confetti burst!
      const dots = [
        [6, 10, 'R'], [8, 14, 'K'], [4, 20, 'S'], [40, 9, 'R'],
        [38, 15, 'K'], [42, 21, 'G'], [12, 2, 'K'], [36, 3, 'S'],
        [7, 4, 'G'], [41, 12, 'Y'],
      ];
      dots.forEach(([x, y, col]) => c.rect(x, y, 2, 2, col));
    } else {
      // Settled open parcel with glowing letter ready to read
      c.box(11, 26, 26, 13, 'H', 'I');
      c.rect(22, 27, 4, 11, 'R');
      c.rect(12, 27, 24, 3, 'u');
      // Big bright letter rising cleanly out of box
      c.box(13, 8, 22, 20, 'P', 'I');
      c.rect(14, 9, 20, 18, 'W');
      c.box(21, 12, 6, 4, 'R', 'I');
      c.line(17, 19, 31, 19, 't');
      c.line(17, 22, 29, 22, 't');
      c.line(17, 25, 26, 25, 't');
      // Corner sparkles
      c.box(6, 10, 2, 2, 'K', 'K');
      c.box(40, 13, 2, 2, 'K', 'K');
      c.box(8, 22, 2, 2, 'S', 'S');
      c.box(38, 24, 2, 2, 'R', 'R');
    }
    return c;
  });
  makeSheet(frames, 'open-superfast.png');
}

// Letter: 6 frames - sealed envelope, seal cracks, seal breaks, flap opens, letter peeks, page unfolds!
{
  const frames = [0, 1, 2, 3, 4, 5].map((f) => {
    const c = new Canvas(48, 48);
    c.rect(7, 39, 34, 4, 'p');

    if (f <= 2) {
      // Closed envelope
      c.box(6, 15, 36, 24, 'P', 'I');
      c.rect(7, 16, 34, 22, 'W');
      // Bottom fold shadows
      c.line(7, 37, 23, 25, 'p');
      c.line(40, 37, 24, 25, 'p');
      // Top flap
      c.line(7, 16, 24, 28, 'I');
      c.line(40, 16, 24, 28, 'I');
      for (let i = 0; i < 12; i++) {
        c.rect(7 + i, 16 + i, 34 - i * 2, 1, 'P');
      }
      c.line(7, 16, 24, 28, 'I');
      c.line(40, 16, 24, 28, 'I');
      if (f === 0) {
        // Intact red wax seal
        c.box(19, 23, 10, 10, 'R', 'I');
        c.rect(21, 25, 6, 6, 's');
        c.rect(22, 26, 4, 4, 'R');
      } else if (f === 1) {
        // Seal starts cracking
        c.box(19, 23, 10, 10, 'R', 'I');
        c.rect(21, 25, 6, 6, 's');
        c.line(23, 23, 24, 27, 'I');
        c.line(24, 27, 22, 32, 'I');
        c.px(25, 22, 'K'); c.px(18, 28, 'K');
      } else {
        // Seal snaps in two halves!
        c.box(16, 23, 6, 9, 'R', 'I');
        c.box(26, 24, 6, 9, 'R', 'I');
        c.px(23, 21, 'r'); c.px(25, 34, 'r');
        c.px(14, 22, 'K'); c.px(33, 23, 'K');
      }
    } else if (f === 3) {
      // Flap lifts upward!
      // Envelope body
      c.box(6, 18, 36, 21, 'P', 'I');
      c.rect(7, 19, 34, 19, 'W');
      // Open triangle flap pointing up
      for (let i = 0; i < 12; i++) {
        c.rect(6 + i, 18 - i, 36 - i * 2, 1, 'I');
        if (34 - i * 2 > 0) c.rect(7 + i, 18 - i, 34 - i * 2, 1, 'P');
      }
      c.line(6, 18, 24, 6, 'I'); c.line(41, 18, 24, 6, 'I');
      // Letter edge visible inside
      c.box(10, 19, 28, 12, 'W', 'I');
      c.line(13, 23, 33, 23, 't');
      c.line(13, 26, 29, 26, 't');
      // Broken wax pieces resting below
      c.box(12, 35, 4, 3, 'R', 'I');
      c.box(32, 36, 3, 2, 'R', 'I');
    } else if (f === 4) {
      // Letter slides high out of envelope
      c.box(6, 22, 36, 17, 'P', 'I');
      c.rect(7, 23, 34, 15, 'p');
      c.box(10, 7, 28, 23, 'P', 'I');
      c.rect(11, 8, 26, 21, 'W');
      c.line(14, 13, 32, 13, 't');
      c.line(14, 17, 30, 17, 't');
      c.line(14, 21, 26, 21, 't');
      c.px(33, 9, 'K'); c.px(8, 11, 'K');
    } else {
      // Full page unfolded cleanly
      c.box(8, 5, 32, 34, 'P', 'I');
      c.rect(9, 6, 30, 32, 'W');
      // Fold crease line
      c.line(9, 22, 38, 22, 'p');
      // Decorative red seal header mark
      c.box(21, 9, 6, 5, 'R', 'I');
      c.px(23, 11, 's');
      // Text lines
      c.line(13, 18, 34, 18, 't');
      c.line(13, 26, 34, 26, 't');
      c.line(13, 30, 31, 30, 't');
      c.line(13, 34, 27, 34, 't');
      // Tiny sparkle
      c.box(4, 8, 2, 2, 'K', 'K');
      c.box(42, 12, 2, 2, 'K', 'K');
    }
    return c;
  });
  makeSheet(frames, 'open-letter.png');
}

// Pigeon: 8 frames - flies down, wings up, lands, hops, unties red ribbon, scroll unrolls!
{
  const frames = [0, 1, 2, 3, 4, 5, 6, 7].map((f) => {
    const c = new Canvas(48, 48);
    // Ground line
    c.rect(5, 38, 38, 4, 'G');
    c.rect(5, 39, 38, 2, 'E');
    c.rect(5, 41, 38, 2, 'g');

    function drawPigeon(px, py, wingState, withScroll = true) {
      // Feet
      c.rect(px + 6, py + 15, 2, 4, 'R');
      c.rect(px + 10, py + 15, 2, 4, 'R');
      // Tail
      c.box(px - 3, py + 9, 6, 4, 'm', 'I');
      // Body
      c.box(px + 1, py + 5, 16, 11, 'M', 'I');
      c.rect(px + 2, py + 6, 14, 9, 'N');
      // Head
      c.box(px + 12, py - 2, 9, 9, 'M', 'I');
      c.rect(px + 13, py - 1, 7, 7, 'N');
      c.rect(px + 13, py + 4, 7, 2, 'G'); // green neck shimmer
      c.px(px + 18, py + 1, 'I'); // eye
      c.box(px + 21, py + 2, 4, 3, 'Y', 'I'); // beak
      // Wings
      if (wingState === 'up') {
        c.box(px + 2, py - 6, 10, 9, 'N', 'I');
        c.rect(px + 3, py - 5, 8, 6, 'm');
      } else if (wingState === 'mid') {
        c.box(px + 3, py + 5, 11, 7, 'N', 'I');
        c.rect(px + 4, py + 6, 9, 5, 'm');
      } else {
        c.box(px + 4, py + 7, 10, 6, 'M', 'I');
        c.rect(px + 5, py + 8, 8, 4, 'm');
      }
      if (withScroll) {
        c.box(px + 6, py + 18, 12, 5, 'P', 'I');
        c.rect(px + 11, py + 18, 2, 5, 'R');
      }
    }

    if (f === 0) {
      drawPigeon(4, 7, 'up', true);
    } else if (f === 1) {
      drawPigeon(9, 11, 'mid', true);
    } else if (f === 2) {
      drawPigeon(13, 15, 'up', true);
      c.px(8, 28, 'W'); c.px(30, 26, 'W');
    } else if (f === 3) {
      drawPigeon(14, 19, 'rest', true);
      // Landing dust
      c.box(10, 36, 3, 2, 'P', 'P');
      c.box(34, 36, 3, 2, 'P', 'P');
    } else if (f === 4) {
      // Pigeon steps back slightly, scroll sits in foreground
      drawPigeon(8, 19, 'rest', false);
      c.box(22, 30, 16, 7, 'P', 'I');
      c.rect(29, 30, 2, 7, 'R');
      // Ribbon bow untying
      c.line(27, 28, 33, 28, 'R');
      c.px(30, 26, 'K');
    } else if (f === 5) {
      // Ribbon drifts away, scroll begins unrolling
      drawPigeon(6, 19, 'rest', false);
      c.box(20, 24, 20, 13, 'P', 'I');
      c.rect(21, 25, 18, 11, 'W');
      c.box(19, 23, 22, 3, 'H', 'I');
      c.box(19, 35, 22, 3, 'H', 'I');
      // Floating red ribbon
      c.line(38, 16, 42, 18, 'R');
      c.line(40, 17, 43, 14, 'R');
    } else if (f === 6) {
      // Scroll unrolls tall!
      drawPigeon(5, 19, 'mid', false);
      c.box(19, 13, 23, 24, 'P', 'I');
      c.rect(20, 14, 21, 22, 'W');
      c.box(18, 11, 25, 4, 'H', 'I');
      c.box(18, 35, 25, 4, 'H', 'I');
      c.line(23, 19, 37, 19, 't');
      c.line(23, 23, 35, 23, 't');
      c.line(23, 27, 36, 27, 't');
    } else {
      // Final frame: proud pigeon + fully open glowing scroll!
      drawPigeon(5, 19, 'rest', false);
      c.box(19, 9, 24, 28, 'P', 'I');
      c.rect(20, 10, 22, 26, 'W');
      c.box(18, 7, 26, 4, 'H', 'I');
      c.box(18, 35, 26, 4, 'H', 'I');
      c.box(28, 13, 6, 4, 'R', 'I');
      c.line(23, 20, 38, 20, 't');
      c.line(23, 24, 36, 24, 't');
      c.line(23, 28, 37, 28, 't');
      c.line(23, 32, 33, 32, 't');
      // Sparkles
      c.box(14, 8, 2, 2, 'K', 'K');
      c.box(43, 4, 2, 2, 'K', 'K');
    }
    return c;
  });
  makeSheet(frames, 'open-pigeon.png');
}

console.log('Generated Pigeon Post sprite sheets in', OUT_DIR);
