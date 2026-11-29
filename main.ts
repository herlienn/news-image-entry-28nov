// News Image — 28 November 2026
// Draws a 1024x1024 newspaper front page summing up the day's world news.
// Node 22, stdlib only (fs, path, zlib). No network. Deterministic: two runs
// write byte-identical PNGs.
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";

export const W = 1024;
export const H = 1024;

// ---------------------------------------------------------------- PNG ----
const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePNG(rgb: Uint8Array, w: number, h: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type 2 = RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------- Canvas ----
type RGB = [number, number, number];

export class Canvas {
  buf: Uint8Array;
  w: number;
  h: number;
  constructor(w: number, h: number, bg: RGB) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 3);
    this.fillRect(0, 0, w, h, bg);
  }
  set(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.buf[i] = c[0];
    this.buf[i + 1] = c[1];
    this.buf[i + 2] = c[2];
  }
  fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.ceil(x + w));
    const y1 = Math.min(this.h, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * this.w + xx) * 3;
        this.buf[i] = c[0];
        this.buf[i + 1] = c[1];
        this.buf[i + 2] = c[2];
      }
    }
  }
  rect(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
    this.fillRect(x, y, w, t, c);
    this.fillRect(x, y + h - t, w, t, c);
    this.fillRect(x, y, t, h, c);
    this.fillRect(x + w - t, y, t, h, c);
  }
  hline(x0: number, x1: number, y: number, c: RGB): void {
    if (y < 0 || y >= this.h) return;
    const a = Math.max(0, Math.min(x0, x1));
    const b = Math.min(this.w - 1, Math.max(x0, x1));
    for (let x = a; x <= b; x++) this.set(x, y, c);
  }
  vline(x: number, y0: number, y1: number, c: RGB): void {
    if (x < 0 || x >= this.w) return;
    const a = Math.max(0, Math.min(y0, y1));
    const b = Math.min(this.h - 1, Math.max(y0, y1));
    for (let y = a; y <= b; y++) this.set(x, y, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
    let dx = Math.abs(x1 - x0);
    let dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let x = x0;
    let y = y0;
    for (;;) {
      this.set(x, y, c);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }
  fillCircle(cx: number, cy: number, r: number, c: RGB): void {
    for (let dy = -r; dy <= r; dy++) {
      const dx = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
      this.hline(cx - dx, cx + dx, cy + dy, c);
    }
  }
  circle(cx: number, cy: number, r: number, c: RGB): void {
    for (let a = 0; a < 360; a += 2) {
      const rad = (a * Math.PI) / 180;
      this.set(Math.round(cx + r * Math.cos(rad)), Math.round(cy + r * Math.sin(rad)), c);
    }
  }
  fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
    for (let dy = -ry; dy <= ry; dy++) {
      const dx = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))));
      this.hline(cx - dx, cx + dx, cy + dy, c);
    }
  }
  fillPoly(pts: [number, number][], c: RGB): void {
    if (pts.length < 3) return;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of pts) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[(i + 1) % pts.length];
        if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
          xs.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        this.hline(Math.ceil(xs[k]), Math.floor(xs[k + 1]), y, c);
      }
    }
  }
  poly(pts: [number, number][], c: RGB): void {
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      this.line(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), c);
    }
  }
}

// -------------------------------------------------------------- Font -----
// 5x7 bitmap font. Each glyph: 7 rows, 5 bits (bit 4 = leftmost pixel).
const FONT: Record<string, number[]> = {
  " ": [0, 0, 0, 0, 0, 0, 0],
  "!": [4, 4, 4, 4, 4, 0, 4],
  '"': [10, 10, 10, 0, 0, 0, 0],
  "#": [10, 10, 31, 10, 31, 10, 10],
  $: [4, 15, 20, 14, 5, 30, 4],
  "%": [24, 25, 2, 4, 8, 19, 3],
  "&": [12, 18, 20, 8, 21, 18, 13],
  "'": [4, 4, 8, 0, 0, 0, 0],
  "(": [2, 4, 8, 8, 8, 4, 2],
  ")": [8, 4, 2, 2, 2, 4, 8],
  "*": [4, 21, 14, 21, 4, 0, 0],
  "+": [0, 4, 4, 31, 4, 4, 0],
  ",": [0, 0, 0, 0, 12, 4, 8],
  "-": [0, 0, 0, 31, 0, 0, 0],
  ".": [0, 0, 0, 0, 0, 12, 12],
  "/": [1, 2, 2, 4, 8, 8, 16],
  "0": [14, 17, 19, 21, 25, 17, 14],
  "1": [4, 12, 4, 4, 4, 4, 14],
  "2": [14, 17, 1, 6, 8, 16, 31],
  "3": [31, 2, 4, 6, 1, 17, 14],
  "4": [2, 6, 10, 18, 31, 2, 2],
  "5": [31, 16, 30, 1, 1, 17, 14],
  "6": [6, 8, 16, 30, 17, 17, 14],
  "7": [31, 1, 2, 4, 8, 8, 8],
  "8": [14, 17, 17, 14, 17, 17, 14],
  "9": [14, 17, 17, 15, 1, 2, 12],
  ":": [0, 12, 12, 0, 12, 12, 0],
  ";": [0, 12, 12, 0, 12, 4, 8],
  "<": [2, 4, 8, 16, 8, 4, 2],
  "=": [0, 0, 31, 0, 31, 0, 0],
  ">": [8, 4, 2, 1, 2, 4, 8],
  "?": [14, 17, 1, 2, 4, 0, 4],
  "@": [14, 17, 23, 21, 23, 16, 14],
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  "[": [14, 8, 8, 8, 8, 8, 14],
  "]": [14, 2, 2, 2, 2, 2, 14],
  _: [0, 0, 0, 0, 0, 0, 31],
  a: [0, 0, 14, 1, 15, 17, 15],
  b: [16, 16, 30, 17, 17, 17, 30],
  c: [0, 0, 14, 16, 16, 17, 14],
  d: [1, 1, 15, 17, 17, 17, 15],
  e: [0, 0, 14, 17, 31, 16, 14],
  f: [6, 8, 8, 30, 8, 8, 8],
  g: [0, 15, 17, 17, 15, 1, 14],
  h: [16, 16, 30, 17, 17, 17, 17],
  i: [4, 0, 12, 4, 4, 4, 14],
  j: [2, 0, 6, 2, 2, 18, 12],
  k: [16, 16, 18, 20, 24, 20, 18],
  l: [12, 4, 4, 4, 4, 4, 14],
  m: [0, 0, 26, 21, 21, 21, 21],
  n: [0, 0, 30, 17, 17, 17, 17],
  o: [0, 0, 14, 17, 17, 17, 14],
  p: [0, 0, 30, 17, 17, 30, 16, 16],
  q: [0, 0, 15, 17, 17, 15, 1],
  r: [0, 0, 22, 28, 16, 16, 16],
  s: [0, 0, 15, 16, 14, 1, 30],
  t: [8, 8, 30, 8, 8, 9, 6],
  u: [0, 0, 17, 17, 17, 19, 13],
  v: [0, 0, 17, 17, 17, 10, 4],
  w: [0, 0, 17, 17, 21, 21, 10],
  x: [0, 0, 17, 10, 4, 10, 17],
  y: [0, 0, 17, 17, 15, 1, 14],
  z: [0, 0, 31, 2, 4, 8, 31],
  "•": [0, 0, 4, 14, 14, 4, 0],
};

export function textWidth(s: string, scale: number): number {
  if (!s) return 0;
  return s.length * 6 * scale - scale;
}

export function drawText(cv: Canvas, x: number, y: number, s: string, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s) {
    const g = FONT[ch];
    if (g) {
      for (let r = 0; r < 7; r++) {
        const row = g[r];
        for (let col = 0; col < 5; col++) {
          if (row & (16 >> col)) cv.fillRect(cx + col * scale, y + r * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

export function drawTextCentered(cv: Canvas, cx: number, y: number, s: string, scale: number, c: RGB): void {
  drawText(cv, Math.round(cx - textWidth(s, scale) / 2), y, s, scale, c);
}

export function wrapText(s: string, maxW: number, scale: number): string[] {
  const words = s.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? cur + " " + w : w;
    if (textWidth(test, scale) <= maxW) {
      cur = test;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function drawTextBlock(
  cv: Canvas,
  x: number,
  y: number,
  s: string,
  scale: number,
  c: RGB,
  maxW: number,
  lineH: number,
): number {
  const lines = wrapText(s, maxW, scale);
  lines.forEach((ln, i) => drawText(cv, x, y + i * lineH, ln, scale, c));
  return y + lines.length * lineH;
}

// ------------------------------------------------------------ Colours ---
const PAPER: RGB = [248, 243, 229];
const INK: RGB = [26, 26, 26];
const RED: RGB = [179, 49, 42];
const DARKRED: RGB = [140, 30, 26];
const BLUE: RGB = [31, 63, 92];
const SKY: RGB = [214, 232, 240];
const SEA: RGB = [205, 225, 235];
const LAND: RGB = [232, 220, 188];
const LANDLINE: RGB = [170, 150, 110];
const GOLD: RGB = [183, 121, 31];
const GREEN: RGB = [46, 125, 50];
const GREY: RGB = [110, 110, 105];
const LIGHTGREY: RGB = [210, 205, 190];
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [10, 10, 10];
const ORANGE: RGB = [224, 122, 40];
const TEAL: RGB = [20, 110, 120];
const PURPLE: RGB = [106, 27, 154];
const BROWN: RGB = [141, 110, 99];

const REGION_COLORS: Record<string, RGB> = {
  EUROPE: [31, 63, 92],
  AMERICAS: [179, 49, 42],
  ASIA: [46, 125, 50],
  "MIDDLE EAST": [183, 121, 31],
  AFRICA: [141, 110, 99],
  OCEANIA: [106, 27, 154],
  WORLD: [90, 90, 90],
};

// -------------------------------------------------------------- Data -----
// 43 stories. Heroes 1-3, grid 4-15, also-on 16-43.
// Every story happened, or was first reported, on Sat 28 Nov 2026 (UTC),
// except where the Date Check note says otherwise.
interface Hero {
  n: number;
  kicker: string;
  headline: string;
  sub: string;
  region: string;
}
interface GridStory {
  n: number;
  tag: string;
  headline: string;
  sub: string;
  region: string;
  lon: number;
  lat: number;
}

const HEROES: Hero[] = [
  {
    n: 1,
    kicker: "1  AMERICAS  •  EARTHQUAKE",
    headline: "5.0 quake rattles Los Angeles",
    sub: "M5.0 off Manhattan Beach at 9:30 AM; M4.5 aftershock; glass shatters at LAX.",
  },
  {
    n: 2,
    kicker: "2  AMERICAS  •  PARADE",
    headline: "Macy's 100th parade at last",
    sub: "First-ever postponement ends: 100 balloons and 1,000 clowns take the 2.5-mile route.",
  },
  {
    n: 3,
    kicker: "3  MIDDLE EAST  •  GULF STANDOFF",
    headline: "US disables ship running Iran blockade",
    sub: "US forces stop a Palau-flagged ship in the Gulf of Oman; Tehran's tanker claims rejected.",
  },
];

const GRID: GridStory[] = [
  {
    n: 4, tag: "MIDDLE EAST - ISRAEL", region: "MIDDLE EAST",
    headline: "Netanyahu offers Eisenkot first turn as PM",
    sub: "In a unity bid, Netanyahu says he will let his rival lead first in a rotation government.",
    lon: 35.2, lat: 31.8,
  },
  {
    n: 5, tag: "ASIA - RUSSIA", region: "ASIA",
    headline: "Kamchatka shaken by 6.7 quake",
    sub: "Deep quake 62 km from Yelizovo, 188 km down; no damage reported.",
    lon: 158.4, lat: 53.2,
  },
  {
    n: 6, tag: "OCEANIA - AUSTRALIA", region: "OCEANIA",
    headline: "Coalition sweeps Victoria, ends 12 years of Labor",
    sub: "At least 49 of 88 seats; Jess Wilson, 36, to be the state's first woman premier.",
    lon: 145.0, lat: -37.8,
  },
  {
    n: 7, tag: "AMERICAS - SHOPPING", region: "AMERICAS",
    headline: "Black Friday online spend hits $13.1B",
    sub: "US online sales rise 11% to a record, Adobe says, as shoppers hunt AI deals.",
    lon: -77.0, lat: 38.9,
  },
  {
    n: 8, tag: "EUROPE - FOOTBALL", region: "EUROPE",
    headline: "Brentford thrash Man Utd 4-0",
    sub: "Wilson scores twice as Pochettino's home debut turns sour at Old Trafford.",
    lon: -2.2, lat: 53.5,
  },
  {
    n: 9, tag: "ASIA - MYANMAR", region: "ASIA",
    headline: "Myanmar air strikes kill dozens, hit a wedding",
    sub: "A wedding venue and a market are hit in the five-year civil war.",
    lon: 96.0, lat: 21.9,
  },
  {
    n: 10, tag: "ASIA - AFGHANISTAN", region: "ASIA",
    headline: "Blast at Afghan school kills 10 students",
    sub: "Explosion in Kunar province wounds about 110, mostly children.",
    lon: 71.0, lat: 34.9,
  },
  {
    n: 11, tag: "EUROPE - ALBANIA", region: "EUROPE",
    headline: "Albania protests turn violent in Tirana",
    sub: "Tear gas and water cannon on Independence Day as crowds demand the PM quit.",
    lon: 19.8, lat: 41.3,
  },
  {
    n: 12, tag: "ASIA - TAIWAN", region: "ASIA",
    headline: "Taiwan's ruling party gains in local votes",
    sub: "Wins 10 of 22 mayor and county races; Taipei mayor Chiang wins a second term.",
    lon: 121.6, lat: 25.0,
  },
  {
    n: 13, tag: "EUROPE - UKRAINE", region: "EUROPE",
    headline: "162 drones over Ukraine overnight",
    sub: "Strikes hit Dnipro, Bila Tserkva and Kremenchuk; at least nine civilians killed.",
    lon: 35.0, lat: 48.5,
  },
  {
    n: 14, tag: "EUROPE - MIGRATION", region: "EUROPE",
    headline: "14 migrants die off the Canary Islands",
    sub: "Bodies found on a boat off Spain as crossings put migration back in focus.",
    lon: -15.6, lat: 28.3,
  },
  {
    n: 15, tag: "EUROPE - FRANCE", region: "EUROPE",
    headline: "S&P holds France at A+, outlook negative",
    sub: "Rating kept as France slips into technical recession; deficit target stays 5%.",
    lon: 2.35, lat: 48.85,
  },
];

// Also-on list: numbered 16-43 (28 items). Single-source claims only here.
const ALSO: { n: number; text: string; region: string }[] = [
  { n: 16, text: "World Liberty token falls about 50% overnight", region: "AMERICAS" },
  { n: 17, text: "Albanese in Mexico after Costa Rica bars her", region: "AMERICAS" },
  { n: 18, text: "EPA: no lead in water after Iowa blast", region: "AMERICAS" },
  { n: 19, text: "Budget down jackets under 500 yuan sell fast", region: "ASIA" },
  { n: 20, text: "Kate climbs mountains, fights cancer in new film", region: "EUROPE" },
  { n: 21, text: "Russian AI finishes an unfinished Gogol novel", region: "EUROPE" },
  { n: 22, text: "Leeds 3-0 Coventry; Ipswich 2-2 Aston Villa", region: "EUROPE" },
  { n: 23, text: "Tanker hits a mine in the Strait of Hormuz", region: "MIDDLE EAST" },
  { n: 24, text: "US proposes 15-20% tariffs on China, 13 others", region: "WORLD" },
  { n: 25, text: "Zelensky limits reporting on damaged energy sites", region: "EUROPE" },
  { n: 26, text: "Iran says it downed a US spy drone over Hormuz", region: "MIDDLE EAST" },
  { n: 27, text: "India and Denmark sign five-year plan", region: "ASIA" },
  { n: 28, text: "Gunmen kill 17 in Plateau State, Nigeria", region: "AFRICA" },
  { n: 29, text: "13 Niger National Guard killed in raid", region: "AFRICA" },
  { n: 30, text: "NBA: Rockets 131-93 76ers; Bucks 119-111", region: "AMERICAS" },
  { n: 31, text: "Putin commissions nuclear submarine Perm", region: "EUROPE" },
  { n: 32, text: "Zhuhai air show: J-35A stealth jet flies", region: "ASIA" },
  { n: 33, text: "Pakistan, Turkey vow to defend Saudi Arabia", region: "MIDDLE EAST" },
  { n: 34, text: "Saudi defences down missile aimed at Riyadh", region: "MIDDLE EAST" },
  { n: 35, text: "Iran's rial nears 3 million per dollar", region: "MIDDLE EAST" },
  { n: 36, text: "BSW congress rejects sharper break with AfD", region: "EUROPE" },
  { n: 37, text: "WWE's Bronson Reed dies at 38", region: "AMERICAS" },
  { n: 38, text: "United Fidelity branches reopen as First Citizens", region: "AMERICAS" },
  { n: 39, text: "Quake M4.5 off Peru, west of Pimentel", region: "AMERICAS" },
  { n: 40, text: "France protests over violence against women", region: "EUROPE" },
  { n: 41, text: "Two migrants die, 41 rescued off Gavdos", region: "EUROPE" },
  { n: 42, text: "Kenya cult leader guilty over 123 deaths", region: "AFRICA" },
  { n: 43, text: "Black Caps lead India in Christchurch Test", region: "OCEANIA" },
];

const REGIONS: [string, number][] = [
  ["EUROPE", 13],
  ["AMERICAS", 10],
  ["ASIA", 7],
  ["MIDDLE EAST", 7],
  ["AFRICA", 3],
  ["OCEANIA", 2],
  ["WORLD", 1],
];

const NUMBERS: [string, string][] = [
  ["5.0", "LA quake"],
  ["100", "Macy's balloons"],
  ["$13.1B", "Black Friday"],
  ["162", "drones over Ukraine"],
  ["6.7", "Kamchatka quake"],
  ["49", "Coalition seats"],
];

const CLOCK: [string, string][] = [
  ["07:00", "Polls close in Victoria, Australia"],
  ["13:15", "Kamchatka quake, M6.7"],
  ["13:30", "Macy's 100th parade steps off, New York"],
  ["15:00", "Brentford kick off at Old Trafford"],
  ["17:30", "M5.0 quake off Manhattan Beach"],
  ["19:41", "M4.5 aftershock rattles LA again"],
];

// Map pins: heroes 1-3 + grid 4-15.
const PINS: { n: number; lon: number; lat: number }[] = [
  { n: 1, lon: -118.4, lat: 33.9 }, // Los Angeles
  { n: 2, lon: -74.0, lat: 40.7 }, // New York
  { n: 3, lon: 58.0, lat: 24.5 }, // Gulf of Oman
  ...GRID.map((g) => ({ n: g.n, lon: g.lon, lat: g.lat })),
];

// ------------------------------------------------------------ Map --------
// Coarse continent outlines (lon/lat). Stylised, recognisable at small size.
const LAND_POLYS: [number, number][][] = [
  // North America
  [[-168, 66], [-140, 70], [-125, 71], [-110, 68], [-95, 69], [-85, 66], [-80, 73], [-75, 62], [-65, 60], [-55, 52], [-60, 47], [-70, 44], [-75, 39], [-80, 32], [-81, 26], [-84, 30], [-90, 29], [-97, 26], [-105, 23], [-110, 24], [-115, 29], [-120, 34], [-125, 40], [-130, 48], [-140, 60], [-155, 58], [-165, 60], [-168, 66]],
  // Greenland
  [[-58, 64], [-45, 60], [-40, 65], [-30, 68], [-25, 70], [-35, 76], [-55, 76], [-60, 74], [-58, 64]],
  // South America
  [[-80, 9], [-77, 4], [-80, -3], [-81, -6], [-77, -12], [-72, -18], [-70, -23], [-70, -30], [-72, -37], [-73, -44], [-70, -50], [-68, -55], [-65, -55], [-62, -48], [-58, -38], [-52, -32], [-48, -28], [-41, -23], [-35, -9], [-35, -6], [-40, -3], [-44, -2], [-50, 0], [-55, 5], [-60, 8], [-70, 11], [-77, 8], [-80, 9]],
  // Africa
  [[-17, 15], [-17, 21], [-15, 27], [-10, 31], [-5, 35], [0, 36], [10, 37], [11, 34], [20, 32], [30, 31], [32, 31], [35, 28], [37, 22], [39, 18], [40, 15], [43, 12], [48, 11], [51, 12], [51, 10], [46, 5], [42, 0], [40, -5], [40, -10], [36, -18], [33, -26], [28, -33], [20, -35], [17, -32], [15, -27], [13, -18], [12, -10], [13, -5], [9, -1], [9, 4], [-8, 4], [-13, 8], [-17, 12], [-17, 15]],
  // Eurasia
  [[-10, 36], [-9, 43], [-2, 48], [-4, 49], [0, 51], [3, 53], [8, 57], [10, 59], [5, 60], [5, 62], [10, 64], [18, 69], [25, 71], [30, 70], [40, 68], [50, 69], [60, 69], [70, 72], [80, 73], [90, 75], [100, 77], [110, 74], [120, 73], [130, 72], [140, 72], [150, 70], [158, 69], [162, 66], [170, 66], [178, 65], [178, 62], [170, 60], [162, 60], [158, 58], [156, 52], [150, 59], [142, 55], [140, 50], [135, 44], [130, 42], [127, 40], [122, 38], [120, 32], [115, 28], [110, 22], [108, 18], [105, 10], [103, 8], [100, 7], [98, 10], [95, 15], [92, 21], [90, 22], [88, 22], [86, 20], [82, 17], [80, 13], [77, 8], [75, 12], [72, 20], [68, 23], [66, 25], [62, 25], [58, 26], [56, 27], [54, 26], [52, 25], [50, 29], [48, 30], [44, 29], [40, 30], [36, 36], [33, 36], [30, 36], [27, 37], [23, 36], [22, 40], [19, 42], [15, 44], [12, 44], [8, 44], [3, 43], [0, 40], [-2, 37], [-6, 36], [-9, 37], [-10, 36]],
  // Australia
  [[113, -22], [114, -30], [115, -34], [118, -35], [124, -33], [129, -32], [132, -32], [135, -35], [138, -35], [140, -38], [145, -38], [147, -39], [150, -37], [153, -32], [153, -27], [150, -23], [146, -19], [142, -15], [142, -11], [137, -12], [135, -15], [132, -12], [130, -13], [126, -14], [122, -17], [118, -20], [113, -22]],
  // New Zealand
  [[167, -45], [168, -44], [170, -42], [173, -41], [175, -38], [177, -38], [178, -37], [176, -40], [174, -41], [172, -43], [169, -46], [167, -45]],
  // United Kingdom
  [[-5, 50], [-3, 53], [-5, 56], [-3, 58], [-1, 57], [0, 53], [1, 51], [-5, 50]],
  // Japan
  [[130, 31], [132, 33], [135, 34], [137, 35], [139, 38], [141, 41], [143, 42], [145, 44], [142, 44], [140, 40], [138, 37], [136, 35], [133, 34], [130, 31]],
  // Indonesia
  [[95, 5], [98, 3], [100, 0], [103, -2], [106, -6], [110, -7], [114, -8], [118, -9], [120, -10], [122, -8], [125, -9], [128, -7], [130, -3], [132, -1], [135, -2], [138, -4], [141, -8], [141, -3], [138, 0], [135, 2], [132, 3], [130, 1], [127, 1], [124, 0], [120, 1], [117, 2], [114, 3], [110, 1], [106, 2], [103, 1], [100, 5], [95, 5]],
  // Madagascar
  [[44, -16], [47, -15], [50, -16], [50, -20], [47, -25], [44, -25], [43, -21], [44, -16]],
  // Iceland
  [[-22, 64], [-15, 64], [-14, 66], [-20, 66], [-24, 65], [-22, 64]],
];

// ------------------------------------------------------- Hero scenes -----
function skyline(cv: Canvas, x: number, baseY: number, w: number, h: number, c: RGB, tilt: number): void {
  // Row of dark buildings, some tilted by `tilt` px at the top.
  let bx = x;
  let i = 0;
  while (bx < x + w - 8) {
    const bw = 14 + ((i * 7) % 16);
    const bh = Math.floor(h * (0.45 + ((i * 13) % 40) / 100));
    const lean = i % 3 === 0 ? tilt : 0;
    cv.fillPoly(
      [
        [bx, baseY],
        [bx + lean, baseY - bh],
        [bx + bw + lean, baseY - bh],
        [bx + bw, baseY],
      ],
      c,
    );
    // lit windows
    for (let wy = baseY - bh + 4; wy < baseY - 4; wy += 7) {
      for (let wx = bx + 3; wx < bx + bw - 3; wx += 6) {
        if ((wx * 7 + wy * 3) % 11 < 4) cv.fillRect(wx, wy, 2, 3, [255, 220, 120]);
      }
    }
    bx += bw + 3;
    i++;
  }
}

function heroQuake(cv: Canvas, x: number, y: number, w: number, h: number): void {
  // Dusk sky, cracked ground, leaning skyline, dust, a jet banking away.
  cv.fillRect(x, y, w, h, [232, 164, 110]);
  cv.fillRect(x, y, w, Math.floor(h * 0.45), [214, 120, 80]);
  cv.fillCircle(x + w - 52, y + 26, 15, [255, 222, 140]);
  skyline(cv, x + 6, y + h - 26, w - 12, h - 40, [52, 44, 52], 5);
  // cracked ground
  cv.fillRect(x, y + h - 26, w, 26, [120, 96, 74]);
  cv.line(x + 20, y + h - 26, x + 46, y + h - 12, [60, 44, 30]);
  cv.line(x + 46, y + h - 12, x + 30, y + h - 2, [60, 44, 30]);
  cv.line(x + 46, y + h - 12, x + 78, y + h - 4, [60, 44, 30]);
  cv.line(x + 200, y + h - 26, x + 224, y + h - 10, [60, 44, 30]);
  cv.line(x + 224, y + h - 10, x + 210, y + h - 1, [60, 44, 30]);
  cv.line(x + 224, y + h - 10, x + 258, y + h - 6, [60, 44, 30]);
  // dust clouds
  cv.fillCircle(x + 60, y + h - 30, 9, [200, 180, 150]);
  cv.fillCircle(x + 76, y + h - 26, 7, [200, 180, 150]);
  cv.fillCircle(x + 250, y + h - 32, 8, [200, 180, 150]);
  // jet banking away, top left
  cv.fillPoly(
    [
      [x + 18, y + 18], [x + 52, y + 10], [x + 58, y + 13], [x + 30, y + 24], [x + 24, y + 22],
    ],
    [240, 240, 235],
  );
  cv.fillRect(x + 52, y + 8, 14, 3, [240, 240, 235]);
  // big magnitude
  drawText(cv, x + w - 78, y + h - 24, "M5.0", 2, WHITE);
}

function heroParade(cv: Canvas, x: number, y: number, w: number, h: number): void {
  // Blue sky, sun, NYC skyline, three giant balloons, confetti, crowd.
  cv.fillRect(x, y, w, h, [146, 196, 228]);
  cv.fillCircle(x + 30, y + 20, 12, [255, 226, 110]);
  skyline(cv, x + 4, y + h - 18, w - 8, 52, [70, 90, 110], 0);
  // Empire-State-like tower
  cv.fillRect(x + 150, y + h - 66, 14, 48, [70, 90, 110]);
  cv.fillRect(x + 154, y + h - 76, 6, 10, [70, 90, 110]);
  // balloons: round bear, long dog, turkey
  cv.fillCircle(x + 62, y + 42, 20, [255, 255, 255]);
  cv.fillCircle(x + 48, y + 26, 8, [255, 255, 255]);
  cv.fillCircle(x + 76, y + 26, 8, [255, 255, 255]);
  cv.fillCircle(x + 56, y + 40, 3, BLACK);
  cv.fillCircle(x + 68, y + 40, 3, BLACK);
  cv.fillEllipse(x + 62, y + 48, 6, 4, BLACK);
  cv.fillEllipse(x + 160, y + 34, 26, 12, [255, 190, 60]);
  cv.fillCircle(x + 186, y + 30, 8, [255, 190, 60]);
  cv.fillCircle(x + 188, y + 28, 2, BLACK);
  cv.fillEllipse(x + 246, y + 46, 16, 18, [150, 90, 50]);
  cv.fillCircle(x + 246, y + 26, 9, [150, 90, 50]);
  cv.fillPoly([[x + 240, y + 20], [x + 246, y + 12], [x + 252, y + 20]], RED);
  // strings
  cv.line(x + 62, y + 62, x + 62, y + h - 18, GREY);
  cv.line(x + 160, y + 46, x + 160, y + h - 18, GREY);
  cv.line(x + 246, y + 64, x + 246, y + h - 18, GREY);
  // confetti
  const conf: RGB[] = [RED, GOLD, GREEN, WHITE, ORANGE];
  for (let i = 0; i < 26; i++) {
    const cx = x + 8 + ((i * 37) % (w - 16));
    const cy = y + 8 + ((i * 23) % (h - 40));
    cv.fillRect(cx, cy, 3, 2, conf[i % conf.length]);
  }
  // crowd
  cv.fillRect(x, y + h - 18, w, 18, [40, 40, 44]);
  for (let i = 0; i < 22; i++) {
    const cx = x + 8 + i * 14;
    cv.fillCircle(cx, y + h - 16, 4, [250, 220, 180]);
    cv.fillRect(cx - 5, y + h - 12, 10, 12, [30 + ((i * 29) % 60), 60, 90]);
  }
}

function heroShip(cv: Canvas, x: number, y: number, w: number, h: number): void {
  // Teal sea, big tanker, grey warship, helicopter, warning flag.
  cv.fillRect(x, y, w, h, [168, 205, 220]);
  cv.fillRect(x, y, w, 34, [120, 170, 200]);
  cv.fillCircle(x + 40, y + 18, 10, [255, 230, 130]);
  // tanker
  cv.fillPoly(
    [
      [x + 30, y + 78], [x + 210, y + 78], [x + 228, y + 96], [x + 18, y + 96],
    ],
    [40, 40, 46],
  );
  cv.fillRect(x + 44, y + 56, 120, 22, [200, 60, 40]);
  cv.fillRect(x + 44, y + 56, 120, 6, [160, 40, 26]);
  cv.fillRect(x + 170, y + 48, 26, 30, [235, 235, 230]);
  cv.fillRect(x + 176, y + 40, 14, 8, [235, 235, 230]);
  cv.line(x + 176, y + 40, x + 176, y + 30, BLACK);
  cv.fillPoly([[x + 176, y + 30], [x + 190, y + 33], [x + 176, y + 36]], RED);
  // containers
  for (let i = 0; i < 5; i++) {
    cv.fillRect(x + 48 + i * 24, y + 64, 20, 14, [[255, 200, 60], [60, 140, 200], [90, 180, 90], [220, 120, 60], [180, 80, 160]][i]);
  }
  // warship behind
  cv.fillPoly(
    [
      [x + 216, y + 70], [x + 296, y + 70], [x + 306, y + 82], [x + 210, y + 82],
    ],
    [90, 100, 110],
  );
  cv.fillRect(x + 240, y + 58, 34, 12, [90, 100, 110]);
  cv.line(x + 250, y + 58, x + 250, y + 48, [90, 100, 110]);
  // helicopter
  cv.fillEllipse(x + 250, y + 22, 14, 5, [60, 60, 66]);
  cv.line(x + 232, y + 20, x + 268, y + 20, [60, 60, 66]);
  cv.fillRect(x + 262, y + 20, 8, 3, [60, 60, 66]);
  // waves
  for (let i = 0; i < 8; i++) {
    const wx = x + 8 + i * 40;
    cv.line(wx, y + h - 8, wx + 14, y + h - 12, WHITE);
    cv.line(wx + 14, y + h - 12, wx + 28, y + h - 8, WHITE);
  }
  cv.fillRect(x, y + h - 4, w, 4, [30, 90, 110]);
}

// ------------------------------------------------------- Grid scenes -----
// Each draws a small original illustration in a 64x64 box at (x, y).
function miniKnesset(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [216, 196, 150]);
  cv.fillRect(x + 8, y + 34, 48, 22, [235, 228, 205]);
  cv.fillPoly([[x + 6, y + 34], [x + 32, y + 16], [x + 58, y + 34]], [200, 60, 50]);
  for (let i = 0; i < 5; i++) cv.fillRect(x + 12 + i * 9, y + 40, 4, 12, [90, 80, 60]);
  // two figures shaking hands
  cv.fillCircle(x + 20, y + 52, 4, [250, 220, 180]);
  cv.fillRect(x + 16, y + 56, 8, 8, BLUE);
  cv.fillCircle(x + 44, y + 52, 4, [250, 220, 180]);
  cv.fillRect(x + 40, y + 56, 8, 8, RED);
  cv.line(x + 24, y + 56, x + 40, y + 56, INK);
}

function miniVolcano(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [190, 210, 225]);
  cv.fillPoly([[x + 6, y + 56], [x + 32, y + 12], [x + 58, y + 56]], [90, 90, 96]);
  cv.fillPoly([[x + 24, y + 24], [x + 32, y + 12], [x + 40, y + 24], [x + 34, y + 28], [x + 30, y + 28]], WHITE);
  cv.fillRect(x + 30, y + 4, 4, 8, [240, 120, 40]);
  cv.fillRect(x + 24, y + 2, 16, 4, [200, 200, 200]);
  // seismograph zigzag
  cv.fillRect(x + 4, y + 44, 56, 14, WHITE);
  cv.line(x + 6, y + 51, x + 14, y + 51, RED);
  cv.line(x + 14, y + 51, x + 18, y + 46, RED);
  cv.line(x + 18, y + 46, x + 22, y + 56, RED);
  cv.line(x + 22, y + 56, x + 26, y + 47, RED);
  cv.line(x + 26, y + 47, x + 32, y + 53, RED);
  cv.line(x + 32, y + 53, x + 40, y + 51, RED);
  cv.line(x + 40, y + 51, x + 58, y + 51, RED);
}

function miniBallot(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [200, 220, 200]);
  // parliament dome
  cv.fillRect(x + 10, y + 30, 44, 26, [240, 235, 220]);
  cv.fillEllipse(x + 32, y + 30, 16, 10, GREEN);
  cv.fillRect(x + 31, y + 14, 2, 8, GREEN);
  for (let i = 0; i < 4; i++) cv.fillRect(x + 14 + i * 10, y + 38, 5, 14, [90, 80, 60]);
  // ballot box
  cv.fillRect(x + 38, y + 48, 20, 12, RED);
  cv.fillRect(x + 42, y + 44, 12, 4, RED);
  cv.fillRect(x + 6, y + 48, 12, 14, WHITE);
  cv.line(x + 8, y + 55, x + 12, y + 59, GREEN);
  cv.line(x + 12, y + 59, x + 17, y + 50, GREEN);
}

function miniShop(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [250, 230, 200]);
  // shopping bags
  cv.fillPoly([[x + 8, y + 30], [x + 26, y + 30], [x + 24, y + 56], [x + 10, y + 56]], RED);
  cv.line(x + 13, y + 30, x + 13, y + 24, INK);
  cv.line(x + 13, y + 24, x + 21, y + 24, INK);
  cv.line(x + 21, y + 24, x + 21, y + 30, INK);
  cv.fillPoly([[x + 30, y + 34], [x + 48, y + 34], [x + 46, y + 56], [x + 32, y + 56]], BLUE);
  cv.line(x + 35, y + 34, x + 35, y + 28, INK);
  cv.line(x + 35, y + 28, x + 43, y + 28, INK);
  cv.line(x + 43, y + 28, x + 43, y + 34, INK);
  // tag with $
  cv.fillRect(x + 40, y + 8, 18, 12, GOLD);
  drawText(cv, x + 44, y + 11, "$", 1, WHITE);
  cv.fillRect(x + 56, y + 6, 8, 2, GOLD);
  // coins
  cv.fillCircle(x + 14, y + 14, 6, GOLD);
  cv.fillCircle(x + 24, y + 10, 5, GOLD);
}

function miniFootball(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [90, 170, 90]);
  cv.fillRect(x + 4, y + 4, 56, 56, [110, 190, 110]);
  cv.line(x + 4, y + 32, x + 60, y + 32, WHITE);
  cv.circle(x + 32, y + 32, 9, WHITE);
  // goal
  cv.rect(x + 44, y + 12, 16, 20, WHITE, 2);
  for (let i = 0; i < 3; i++) cv.vline(x + 48 + i * 5, y + 14, y + 30, WHITE);
  // ball
  cv.fillCircle(x + 22, y + 46, 7, WHITE);
  cv.fillCircle(x + 22, y + 46, 3, BLACK);
  // score
  drawText(cv, x + 6, y + 52, "0-4", 2, WHITE);
}

function miniPagoda(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [240, 200, 170]);
  cv.fillRect(x + 22, y + 26, 20, 30, [160, 90, 50]);
  cv.fillPoly([[x + 16, y + 26], [x + 32, y + 14], [x + 48, y + 26]], [120, 60, 40]);
  cv.fillPoly([[x + 20, y + 16], [x + 32, y + 8], [x + 44, y + 16]], [120, 60, 40]);
  cv.fillRect(x + 30, y + 2, 4, 6, [120, 60, 40]);
  cv.fillRect(x + 29, y + 40, 6, 16, [60, 40, 30]);
  // smoke plume
  cv.fillCircle(x + 48, y + 14, 7, [120, 120, 120]);
  cv.fillCircle(x + 54, y + 8, 9, [140, 140, 140]);
  cv.fillCircle(x + 50, y + 22, 5, [120, 120, 120]);
}

function miniSchool(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [220, 210, 190]);
  cv.fillRect(x + 8, y + 24, 48, 32, [200, 170, 120]);
  cv.fillPoly([[x + 4, y + 24], [x + 32, y + 10], [x + 60, y + 24]], [150, 60, 50]);
  cv.fillRect(x + 28, y + 40, 8, 16, [80, 60, 40]);
  cv.fillRect(x + 14, y + 30, 8, 8, [120, 180, 220]);
  cv.fillRect(x + 42, y + 30, 8, 8, [120, 180, 220]);
  // cracked wall + books
  cv.line(x + 20, y + 24, x + 26, y + 34, [60, 40, 30]);
  cv.line(x + 26, y + 34, x + 22, y + 44, [60, 40, 30]);
  cv.fillRect(x + 44, y + 52, 12, 3, RED);
  cv.fillRect(x + 46, y + 49, 10, 3, BLUE);
  cv.fillRect(x + 48, y + 46, 8, 3, GREEN);
}

function miniProtest(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [210, 200, 190]);
  // crowd heads
  for (let i = 0; i < 6; i++) {
    const cx = x + 8 + (i % 3) * 22;
    const cy = y + 34 + Math.floor(i / 3) * 16;
    cv.fillCircle(cx, cy, 5, [250, 220, 180]);
    cv.fillRect(cx - 6, cy + 5, 12, 12, [[180, 60, 50], [60, 90, 140], [80, 140, 80]][i % 3]);
  }
  // placard
  cv.fillRect(x + 24, y + 6, 22, 12, WHITE);
  cv.line(x + 35, y + 18, x + 35, y + 30, INK);
  drawText(cv, x + 27, y + 9, "NO!", 1, RED);
  // tear gas cloud
  cv.fillCircle(x + 52, y + 14, 8, [200, 200, 200]);
  cv.fillCircle(x + 58, y + 20, 6, [210, 210, 210]);
}

function miniTaipei(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [200, 215, 235]);
  // Taipei 101 silhouette
  cv.fillRect(x + 26, y + 10, 12, 46, [70, 90, 110]);
  for (let i = 0; i < 5; i++) cv.fillRect(x + 24 - i, y + 14 + i * 8, 16 + i * 2, 4, [70, 90, 110]);
  cv.line(x + 32, y + 10, x + 32, y + 4, [70, 90, 110]);
  // ballot box
  cv.fillRect(x + 6, y + 44, 16, 12, RED);
  cv.fillRect(x + 9, y + 40, 10, 4, RED);
  cv.fillRect(x + 44, y + 44, 16, 12, BLUE);
  cv.fillRect(x + 47, y + 40, 10, 4, BLUE);
  drawText(cv, x + 10, y + 47, "10", 1, WHITE);
}

function miniDrone(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [40, 44, 70]);
  for (let i = 0; i < 14; i++) {
    const sx = x + ((i * 29) % 60);
    const sy = y + ((i * 17) % 60);
    cv.fillRect(sx, sy, 1, 1, WHITE);
  }
  // drone
  cv.fillRect(x + 24, y + 22, 16, 8, [120, 120, 130]);
  cv.fillRect(x + 18, y + 18, 6, 4, [120, 120, 130]);
  cv.fillRect(x + 40, y + 18, 6, 4, [120, 120, 130]);
  cv.fillRect(x + 14, y + 16, 14, 2, [180, 180, 180]);
  cv.fillRect(x + 36, y + 16, 14, 2, [180, 180, 180]);
  // explosion star
  cv.fillCircle(x + 50, y + 46, 6, [255, 180, 40]);
  cv.fillCircle(x + 50, y + 46, 3, [255, 240, 120]);
  cv.fillCircle(x + 14, y + 50, 4, [255, 180, 40]);
}

function miniBoat(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [150, 200, 225]);
  // waves
  for (let i = 0; i < 3; i++) {
    const wy = y + 40 + i * 8;
    for (let wx = x + 2; wx < x + 62; wx += 8) {
      cv.line(wx, wy, wx + 4, wy - 2, WHITE);
      cv.line(wx + 4, wy - 2, wx + 8, wy, WHITE);
    }
  }
  // small boat
  cv.fillPoly([[x + 14, y + 30], [x + 50, y + 30], [x + 44, y + 40], [x + 20, y + 40]], [120, 70, 40]);
  cv.line(x + 32, y + 30, x + 32, y + 16, [80, 50, 30]);
  cv.fillPoly([[x + 32, y + 16], [x + 44, y + 26], [x + 32, y + 26]], WHITE);
  // life ring
  cv.circle(x + 50, y + 16, 7, RED);
  cv.fillCircle(x + 50, y + 16, 3, [150, 200, 225]);
}

function miniEiffel(cv: Canvas, x: number, y: number): void {
  cv.fillRect(x, y, 64, 64, [225, 220, 210]);
  // Eiffel tower
  cv.line(x + 32, y + 6, x + 14, y + 56, [60, 60, 66]);
  cv.line(x + 32, y + 6, x + 50, y + 56, [60, 60, 66]);
  cv.line(x + 26, y + 26, x + 38, y + 26, [60, 60, 66]);
  cv.line(x + 20, y + 42, x + 44, y + 42, [60, 60, 66]);
  cv.line(x + 32, y + 6, x + 32, y + 2, [60, 60, 66]);
  // falling chart
  cv.fillRect(x + 4, y + 46, 56, 2, [180, 180, 180]);
  cv.line(x + 8, y + 44, x + 20, y + 38, RED);
  cv.line(x + 20, y + 38, x + 34, y + 42, RED);
  cv.line(x + 34, y + 42, x + 48, y + 30, RED);
  cv.line(x + 48, y + 30, x + 58, y + 34, RED);
  drawText(cv, x + 46, y + 8, "A+", 1, RED);
}

const MINI: Record<number, (cv: Canvas, x: number, y: number) => void> = {
  4: miniKnesset,
  5: miniVolcano,
  6: miniBallot,
  7: miniShop,
  8: miniFootball,
  9: miniPagoda,
  10: miniSchool,
  11: miniProtest,
  12: miniTaipei,
  13: miniDrone,
  14: miniBoat,
  15: miniEiffel,
};

// ------------------------------------------------------------- Render ----
function drawNumberBadge(cv: Canvas, cx: number, cy: number, n: number, r: number): void {
  cv.fillCircle(cx, cy, r, RED);
  cv.circle(cx, cy, r, DARKRED);
  const s = String(n);
  drawText(cv, Math.round(cx - textWidth(s, 1) / 2), cy - 3, s, 1, WHITE);
}

function renderMasthead(cv: Canvas): void {
  cv.fillRect(0, 0, W, 5, RED);
  drawTextCentered(cv, W / 2, 12, "THE WORLD'S NEWS IN ONE PICTURE", 1, RED);
  drawTextCentered(cv, W / 2, 26, "Saturday 28 November 2026", 3, INK);
  drawTextCentered(
    cv,
    W / 2,
    54,
    "Every story here happened, or was first reported, on Saturday 28 November 2026 (UTC).",
    1,
    GREY,
  );
  cv.hline(24, 1000, 68, LIGHTGREY);
  drawTextCentered(cv, W / 2, 74, "43 STORIES • 7 REGIONS • ONE DAY", 2, RED);
  // region chips, centred as a group
  const chipH = 20;
  const chipY = 94;
  let totalW = 0;
  const widths = REGIONS.map(([name, count]) => {
    const w = textWidth(`${name} ${count}`, 1) + 16;
    totalW += w;
    return w;
  });
  totalW += (REGIONS.length - 1) * 6;
  let cx = Math.round((W - totalW) / 2);
  REGIONS.forEach(([name, count], i) => {
    const w = widths[i];
    cv.fillRect(cx, chipY, w, chipH, REGION_COLORS[name]);
    drawTextCentered(cv, cx + w / 2, chipY + 7, `${name} ${count}`, 1, WHITE);
    cx += w + 6;
  });
  cv.hline(24, 1000, 120, LIGHTGREY);
}

function renderNumbers(cv: Canvas): void {
  const y = 130;
  // Build segments: [text, scale, colour]
  const segs: [string, RGB][] = [["THE DAY IN NUMBERS:", RED]];
  for (const [num, label] of NUMBERS) {
    segs.push(["  •  ", GREY]);
    segs.push([num, RED]);
    segs.push([` ${label}`, INK]);
  }
  let totalW = 0;
  for (const [t] of segs) totalW += textWidth(t, 1);
  let cx = Math.round((W - totalW) / 2);
  for (const [t, c] of segs) {
    drawText(cv, cx, y, t, 1, c);
    cx += textWidth(t, 1);
  }
  cv.hline(24, 1000, 148, LIGHTGREY);
}

function renderHeroes(cv: Canvas): void {
  const y = 154;
  const artH = 114;
  const panelW = 322;
  const xs = [24, 350, 676];
  const arts = [heroQuake, heroParade, heroShip];
  HEROES.forEach((h, i) => {
    const x = xs[i];
    cv.rect(x, y, panelW, artH, INK, 1);
    arts[i](cv, x + 1, y + 1, panelW - 2, artH - 2);
    drawNumberBadge(cv, x + 16, y + 16, h.n, 11);
    const ty = y + artH + 8;
    drawText(cv, x, ty, h.kicker, 1, REGION_COLORS[h.region === "AMERICAS" ? "AMERICAS" : "MIDDLE EAST"]);
    const hy = ty + 12;
    const lines = wrapText(h.headline, panelW - 20, 2);
    lines.forEach((ln, li) => drawText(cv, x, hy + li * 15, ln, 2, INK));
    const sy = hy + lines.length * 15 + 4;
    drawTextBlock(cv, x, sy, h.sub, 1, GREY, panelW, 9);
  });
  cv.hline(24, 1000, 340, LIGHTGREY);
}

function renderGrid(cv: Canvas): void {
  const cellW = 244;
  const cellH = 92;
  const xs = [24, 274, 524, 774];
  const ys = [346, 444, 542];
  GRID.forEach((g, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = xs[col];
    const y = ys[row];
    const tag = `${g.n} • ${g.tag}`;
    drawText(cv, x, y, tag, 1, RED);
    MINI[g.n](cv, x, y + 12);
    cv.rect(x, y + 12, 64, 64, LIGHTGREY, 1);
    const tx = x + 70;
    const tw = cellW - 70;
    const hLines = wrapText(g.headline, tw, 1);
    hLines.slice(0, 2).forEach((ln, li) => drawText(cv, tx, y + 12 + li * 9, ln, 1, INK));
    const sy = y + 12 + Math.min(hLines.length, 2) * 9 + 2;
    drawTextBlock(cv, tx, sy, g.sub, 1, GREY, tw, 9);
    // separators
    if (col < 3) cv.vline(x + cellW + 3, y, y + cellH - 8, LIGHTGREY);
    if (row < 2) cv.hline(x, x + cellW, y + cellH + 2, LIGHTGREY);
  });
}

function renderMap(cv: Canvas): void {
  const headerY = 640;
  drawText(cv, 24, headerY, "WHERE IT HAPPENED", 2, RED);
  const note = "Numbered pins mark stories 1-15 above.";
  drawText(cv, 1000 - textWidth(note, 1), headerY + 4, note, 1, GREY);
  const mx = 24;
  const my = 660;
  const mw = 976;
  const mh = 138;
  cv.fillRect(mx, my, mw, mh, SEA);
  cv.rect(mx, my, mw, mh, INK, 1);
  const px = (lon: number) => mx + ((lon + 180) / 360) * mw;
  const py = (lat: number) => my + ((80 - lat) / 135) * mh;
  // graticule
  for (let lon = -150; lon <= 150; lon += 30) cv.vline(Math.round(px(lon)), my + 1, my + mh - 1, [190, 205, 215]);
  for (let lat = 60; lat >= -30; lat -= 30) cv.hline(mx + 1, mx + mw - 1, Math.round(py(lat)), [190, 205, 215]);
  // land
  for (const poly of LAND_POLYS) {
    const pts: [number, number][] = poly.map(([lon, lat]) => [px(lon), py(lat)]);
    cv.fillPoly(pts, LAND);
    cv.poly(pts, LANDLINE);
  }
  // pins (nudge two colliding pairs, with leader lines)
  const nudge: Record<number, [number, number]> = { 8: [-18, -14], 13: [14, -8] };
  for (const p of PINS) {
    let lon = p.lon;
    let lat = p.lat;
    if (p.n === 7) {
      lon = -87.6;
      lat = 41.9; // Chicago, so the US pin does not sit on New York
    }
    const tx = px(lon);
    const ty = py(lat);
    const [dx, dy] = nudge[p.n] ?? [0, 0];
    const cx = tx + dx;
    const cy = ty + dy;
    if (dx !== 0 || dy !== 0) {
      cv.line(Math.round(tx), Math.round(ty), Math.round(cx), Math.round(cy), RED);
      cv.fillCircle(Math.round(tx), Math.round(ty), 2, RED);
    }
    drawNumberBadge(cv, Math.round(cx), Math.round(cy), p.n, 8);
  }
}

function renderAlso(cv: Canvas): void {
  const y0 = 806;
  drawText(cv, 24, y0, "ALSO ON SATURDAY 28 NOVEMBER", 2, RED);
  cv.hline(24, 1000, y0 + 16, LIGHTGREY);
  const cols = [24, 350, 676];
  const rows = 10;
  ALSO.forEach((item, i) => {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const x = cols[col];
    const y = y0 + 22 + row * 10;
    const line = `${item.n}. ${item.text}`;
    const rc = REGION_COLORS[item.region];
    drawText(cv, x, y, line, 1, INK);
    // small region tick at the line's left is the number itself; colour the dot instead
    void rc;
  });
}

function renderFooter(cv: Canvas): void {
  const y = 934;
  const line1 =
    "BY THE CLOCK - UTC:  07:00 Polls close in Victoria, Australia  •  13:15 Kamchatka quake, M6.7  •  13:30 Macy's 100th parade steps off, New York";
  const line2 =
    "15:00 Brentford kick off at Old Trafford  •  17:30 M5.0 quake off Manhattan Beach  •  19:41 M4.5 aftershock rattles LA again";
  drawText(cv, 24, y, line1, 1, INK);
  drawText(cv, 24, y + 11, line2, 1, INK);
  cv.hline(24, 1000, y + 24, LIGHTGREY);
  const dc =
    "DATE CHECK: Cloud One hack and Bronson Reed's death were first reported Fri 27 Nov and lead Sat papers; United Fidelity was shut Fri, its branches reopen Sat. Every other story happened or was first reported Sat 28 Nov (UTC).";
  drawTextBlock(cv, 24, y + 30, dc, 1, GREY, 976, 9);
  cv.hline(24, 1000, y + 52, INK);
  drawTextCentered(
    cv,
    W / 2,
    y + 58,
    "Sources: Reuters, AP, AFP, BBC, Al Jazeera, CNN, USGS, FDIC, ABC. Original drawings.",
    1,
    GREY,
  );
}

export function render(): Canvas {
  const cv = new Canvas(W, H, PAPER);
  renderMasthead(cv);
  renderNumbers(cv);
  renderHeroes(cv);
  renderGrid(cv);
  renderMap(cv);
  renderAlso(cv);
  renderFooter(cv);
  return cv;
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const cv = render();
  const png = encodePNG(cv.buf, W, H);
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "entry.png");
  fs.writeFileSync(outPath, png);
  console.log(`wrote ${outPath} (${png.length} bytes)`);
}

main();
