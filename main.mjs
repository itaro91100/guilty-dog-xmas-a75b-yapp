// SPDX-License-Identifier: MIT
// Caught Red-Pawed: a guilty dog beside the wrecked Christmas dinner.
// Fully procedural, offline, no dependencies: draws at 2x, downsamples,
// and encodes a 1024x1024 PNG by hand (zlib + CRC32 from node builtins).
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || join(HERE, 'output');
const S = 2;                 // supersample factor
const W = 1024 * S, H = 1024 * S;
const px = new Uint8ClampedArray(W * H * 4);

// deterministic rng so every run paints the identical picture
let seed = 20261225;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const rr = (a, b) => a + rnd() * (b - a);

function blend(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 4, t = Math.min(1, a), u = 1 - t;
  px[i] = r * t + px[i] * u;
  px[i + 1] = g * t + px[i + 1] * u;
  px[i + 2] = b * t + px[i + 2] * u;
  px[i + 3] = 255;
}
const C = (hex, a = 1) => [
  parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16), a,
];
function paint(x, y, col) { blend(x | 0, y | 0, col[0], col[1], col[2], col[3]); }

function rect(x, y, w, h, col) {
  const x0 = Math.max(0, (x * S) | 0), y0 = Math.max(0, (y * S) | 0);
  const x1 = Math.min(W, ((x + w) * S) | 0), y1 = Math.min(H, ((y + h) * S) | 0);
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) paint(i, j, col);
}

// rotated ellipse, optionally only a ring (ring = inner normalized radius)
function ellipse(cx, cy, rx, ry, rot, col, ring = 0) {
  const rad = Math.max(rx, ry) * S + 2;
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const x0 = Math.max(0, (cx * S - rad) | 0), x1 = Math.min(W - 1, (cx * S + rad) | 0);
  const y0 = Math.max(0, (cy * S - rad) | 0), y1 = Math.min(H - 1, (cy * S + rad) | 0);
  for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
    const dx = i / S - cx, dy = j / S - cy;
    const u = (dx * cos + dy * sin) / rx, v = (-dx * sin + dy * cos) / ry;
    const d = u * u + v * v;
    if (d <= 1 && d >= ring * ring) paint(i, j, col);
  }
}
const disc = (cx, cy, r, col) => ellipse(cx, cy, r, r, 0, col);
const ringDisc = (cx, cy, r, wdt, col) => ellipse(cx, cy, r, r, 0, col, 1 - wdt / r);

function poly(pts, col) {
  let minY = 1e9, maxY = -1e9, minX = 1e9, maxX = -1e9;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const x0 = Math.max(0, (minX * S) | 0), x1 = Math.min(W - 1, (maxX * S) | 0);
  const y0 = Math.max(0, (minY * S) | 0), y1 = Math.min(H - 1, (maxY * S) | 0);
  for (let j = y0; j <= y1; j++) {
    const y = j / S, nodes = [];
    for (let k = 0, n = pts.length; k < n; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[(k + 1) % n];
      if ((ay <= y && by > y) || (by <= y && ay > y))
        nodes.push(ax + (y - ay) / (by - ay) * (bx - ax));
    }
    nodes.sort((a, b) => a - b);
    for (let k = 0; k + 1 < nodes.length; k += 2) {
      const a = Math.max(x0, (nodes[k] * S) | 0), b = Math.min(x1, (nodes[k + 1] * S) | 0);
      for (let i = a; i <= b; i++) paint(i, j, col);
    }
  }
}

function line(x1, y1, x2, y2, wdt, col) {
  const steps = Math.max(2, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * S));
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    disc(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, wdt / 2, col);
  }
}
function curve(pts, wdt, col) {           // quadratic bezier through 3 pts, or polyline
  if (pts.length === 3) {
    const [a, b, c] = pts;
    let prev = a;
    for (let k = 1; k <= 48; k++) {
      const t = k / 48, u = 1 - t;
      const p = [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0],
                 u * u * a[1] + 2 * u * t * b[1] + t * t * c[1]];
      line(prev[0], prev[1], p[0], p[1], wdt, col);
      prev = p;
    }
  } else for (let k = 0; k + 1 < pts.length; k++)
    line(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], wdt, col);
}
function polyOutline(pts, wdt, col) {
  for (let k = 0; k < pts.length; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    line(a[0], a[1], b[0], b[1], wdt, col);
  }
}
// soft blob shadow / glow: concentric fading ellipses
function soft(cx, cy, rx, ry, rot, col, steps = 14) {
  for (let k = steps; k >= 1; k--) {
    const t = k / steps;
    ellipse(cx, cy, rx * t, ry * t, rot, [col[0], col[1], col[2], col[3] / steps * 1.6]);
  }
}

// ---------------------------------------------------------------- palette
const INK = C('#3a2113'), INK2 = C('#4a2c18');
const WALL_A = [122, 44, 40], WALL_B = [84, 28, 30];
const FLOOR_A = [146, 92, 52], FLOOR_B = [104, 60, 32];
const FUR = C('#d99a4e'), FUR_D = C('#b97a33'), FUR_L = C('#f2c078');
const CREAM = C('#f7e3bd'), CRAN = C('#b3122e'), CRAN_D = C('#7d0a20');
const PINE = C('#1f6b3a'), PINE_D = C('#144d28'), PINE_L = C('#2f8a4c');
const GOLD = C('#f4b942'), RED = C('#c1272d'), WHITE = C('#fff8ec');

// ---------------------------------------------------------------- room
for (let j = 0; j < H; j++) {
  const y = j / S, t = Math.min(1, y / 700);
  const col = y < 700
    ? [WALL_A[0] + (WALL_B[0] - WALL_A[0]) * t,
       WALL_A[1] + (WALL_B[1] - WALL_A[1]) * t,
       WALL_A[2] + (WALL_B[2] - WALL_A[2]) * t, 1]
    : (() => { const u = (y - 700) / 324; return [
        FLOOR_A[0] + (FLOOR_B[0] - FLOOR_A[0]) * u,
        FLOOR_A[1] + (FLOOR_B[1] - FLOOR_A[1]) * u,
        FLOOR_A[2] + (FLOOR_B[2] - FLOOR_A[2]) * u, 1]; })();
  for (let i = 0; i < W; i++) paint(i, j, col);
}
// wallpaper damask dots + wainscot rail
for (let y = 40; y < 660; y += 64) for (let x = 32; x < 1024; x += 64)
  disc(x + ((y / 64 | 0) % 2) * 32, y, 5, C('#ffffff', 0.05));
rect(0, 664, 1024, 14, C('#5d1f22'));
rect(0, 664, 1024, 4, C('#8a4a3a'));
// floor planks converging
for (let k = -6; k <= 14; k++) line(512 + k * 40, 700, 512 + k * 150, 1024, 3, C('#000000', 0.18));
for (const y of [742, 800, 872, 956]) line(0, y, 1024, y, 3, C('#000000', 0.15));
// rug under the crime scene
ellipse(520, 918, 470, 108, 0, C('#7d1f2b'));
ellipse(520, 918, 470, 108, 0, C('#e8c98a'), 0.955);
ellipse(520, 918, 400, 86, 0, C('#93262f'));
ellipse(520, 918, 400, 86, 0, C('#e8c98a', 0.5), 0.97);
for (let k = 0; k < 26; k++) {
  const a = k / 26 * Math.PI * 2;
  disc(520 + Math.cos(a) * 435, 918 + Math.sin(a) * 97, 6, C('#e8c98a', 0.8));
}
// warm lamplight pool + vignette
soft(512, 430, 620, 520, 0, C('#ffcf87', 0.16), 18);
soft(512, 512, 760, 760, 0, C('#1a0505', 0.0), 2);
for (let j = 0; j < H; j += 2) for (let i = 0; i < W; i += 2) {
  const dx = i / S - 512, dy = j / S - 500;
  const d = Math.hypot(dx, dy) / 760;
  if (d > 0.72) {
    const a = Math.min(0.42, (d - 0.72) * 1.15);
    blend(i, j, 16, 4, 4, a); blend(i + 1, j, 16, 4, 4, a);
    blend(i, j + 1, 16, 4, 4, a); blend(i + 1, j + 1, 16, 4, 4, a);
  }
}

// sagging string lights across the top, one strand pulled down to the dog
function stringLights(pts, sag) {
  const bulbs = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#ff9f1c'];
  for (let sIdx = 0; sIdx + 1 < pts.length; sIdx++) {
    const a = pts[sIdx], b = pts[sIdx + 1];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + sag];
    curve([a, mid, b], 4, C('#241612'));
    for (let k = 1; k < 9; k++) {
      const t = k / 9, u = 1 - t;
      const x = u * u * a[0] + 2 * u * t * mid[0] + t * t * b[0];
      const y = u * u * a[1] + 2 * u * t * mid[1] + t * t * b[1];
      const col = bulbs[(k + sIdx * 3) % bulbs.length];
      soft(x, y + 14, 26, 26, 0, C(col, 0.35), 8);
      line(x, y, x, y + 9, 4, C('#241612'));
      ellipse(x, y + 17, 8, 11, 0, C(col));
      disc(x - 3, y + 13, 3, C('#ffffff', 0.85));
    }
  }
}
stringLights([[-10, 26], [330, 8], [680, 22], [1034, 6]], 74);

// ---------------------------------------------------------------- tree
// leaning hard left, star crooked, baubles escaping across the floor
function tree() {
  soft(168, 856, 190, 34, 0, C('#000000', 0.35), 12);
  poly([[150, 806], [196, 806], [188, 858], [158, 858]], C('#6b3a1e'));
  polyOutline([[150, 806], [196, 806], [188, 858], [158, 858]], 5, INK);
  const tiers = [
    [96, 128, 300, 470], [108, 330, 262, 560], [122, 500, 226, 700], [132, 640, 196, 812],
  ];
  // trunk axis leans: top x=96, base x=172
  for (const [tx, ty, half, by] of tiers) {
    const bx = tx + (by - ty) * 0.16;
    const pts = [[tx, ty], [bx + half, by], [bx + half * 0.55, by - 26],
                 [bx + half * 0.28, by + 6], [bx, by - 30], [bx - half * 0.3, by + 4],
                 [bx - half * 0.58, by - 24], [bx - half, by]];
    poly(pts, PINE_D);
    const inner = pts.map(([x, y]) => [x * 0.94 + tx * 0.06, y - 14]);
    poly(inner, PINE);
    polyOutline(pts, 6, C('#0d3319'));
    for (let k = 0; k < 46; k++) {           // needle strokes
      const t = rnd(), y = ty + (by - ty) * t;
      const spread = half * t * 0.92, cx = tx + (y - ty) * 0.16;
      const x = cx + rr(-spread, spread);
      line(x, y, x + rr(-16, 16), y + rr(10, 26), 4,
           rnd() < 0.5 ? C('#2f8a4c', 0.7) : C('#0f3d1e', 0.7));
    }
  }
  // garland swoops + baubles
  const gar = [[70, 300], [210, 392], [52, 500], [262, 596], [86, 716], [300, 788]];
  for (let k = 0; k + 1 < gar.length; k++) {
    const a = gar[k], b = gar[k + 1];
    curve([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 52], b], 7, GOLD);
    curve([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 52], b], 3, C('#ffe3a3'));
  }
  const baubleCols = ['#c1272d', '#f4b942', '#4cc9f0', '#ef476f', '#e8e8f0'];
  for (let k = 0; k < 34; k++) {
    const t = Math.pow(rnd(), 0.8), y = 190 + t * 600;
    const cx = 96 + (y - 128) * 0.16, spread = (60 + t * 210) * 0.88;
    const x = cx + rr(-spread, spread), r = rr(9, 16);
    const col = baubleCols[k % baubleCols.length];
    soft(x, y, r * 2.2, r * 2.2, 0, C(col, 0.3), 6);
    disc(x, y, r, C(col));
    disc(x - r * 0.35, y - r * 0.35, r * 0.32, C('#ffffff', 0.9));
    ringDisc(x, y, r, 2.5, C('#000000', 0.25));
  }
  // crooked star, hanging by one point
  const sx = 84, sy = 104, star = [];
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + k * Math.PI / 5 + 0.5;
    const r = k % 2 ? 20 : 46;
    star.push([sx + Math.cos(a) * r, sy + Math.sin(a) * r]);
  }
  soft(sx, sy, 74, 74, 0, C('#ffd166', 0.4), 10);
  poly(star, GOLD); polyOutline(star, 5, C('#9a6a14'));
  disc(sx, sy, 9, C('#ffe3a3'));
  // escaped baubles + toppled presents at the base
  for (const [x, y, r, col] of [[352, 884, 15, '#c1272d'], [402, 916, 12, '#4cc9f0'],
                                [318, 928, 11, '#f4b942'], [452, 884, 10, '#ef476f']]) {
    soft(x, y + r * 0.8, r * 1.5, r * 0.45, 0, C('#000000', 0.3), 6);
    disc(x, y, r, C(col)); disc(x - r * 0.35, y - r * 0.35, r * 0.3, C('#ffffff', 0.9));
  }
  const gift = (x, y, w, h, rot, body, ribbon) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (dx, dy) => [x + dx * c - dy * s, y + dx * s + dy * c];
    const pts = [P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2)];
    soft(x, y + h * 0.55, w * 0.62, 14, 0, C('#000000', 0.3), 8);
    poly(pts, C(body)); polyOutline(pts, 5, INK);
    line(...P(-w / 2, 0), ...P(w / 2, 0), 12, C(ribbon));
    line(...P(0, -h / 2), ...P(0, h / 2), 12, C(ribbon));
    ellipse(...P(-13, -h / 2 - 8), 15, 9, rot - 0.6, C(ribbon));
    ellipse(...P(13, -h / 2 - 8), 15, 9, rot + 0.6, C(ribbon));
  };
  gift(272, 862, 104, 78, 0.22, '#1f6b3a', '#f4b942');
  gift(96, 902, 88, 64, -0.5, '#7d1f2b', '#e8c98a');
  gift(368, 826, 72, 54, 0.9, '#274690', '#ef476f');
}
tree();

// ---------------------------------------------------------------- table
// right side: cloth dragged half off, everything sliding toward the dog
function table() {
  soft(856, 866, 230, 36, 0, C('#000000', 0.35), 12);
  // legs, one kicked crooked
  poly([[700, 640], [726, 640], [720, 862], [694, 862]], C('#5d3418'));
  poly([[972, 640], [998, 640], [1030, 858], [1002, 864]], C('#5d3418'));
  poly([[700, 640], [726, 640], [720, 862], [694, 862]], C('#000000', 0));
  polyOutline([[700, 640], [726, 640], [720, 862], [694, 862]], 5, INK);
  polyOutline([[972, 640], [998, 640], [1030, 858], [1002, 864]], 5, INK);
  // tabletop slab tilted down toward the dog (left edge lower)
  const top = [[648, 618], [1024, 566], [1024, 606], [648, 662]];
  poly(top, C('#7a4a24')); polyOutline(top, 6, INK);
  // cloth: white, dragged, corner hanging to the floor on the left
  const cloth = [[660, 612], [1024, 558], [1024, 640], [900, 668], [812, 640],
                 [742, 700], [700, 812], [656, 824], [668, 700], [646, 648]];
  poly(cloth, C('#f3ead8'));
  polyOutline(cloth, 5, C('#b8a888'));
  for (let k = 0; k < 7; k++) {              // cloth folds
    const x = 700 + k * 46;
    curve([[x, 606 - k * 7], [x - 8, 648 - k * 6], [x - 16, 690 - k * 5]], 5, C('#d9cbae', 0.8));
  }
  // red runner sliding off with the plates
  poly([[676, 600], [1024, 548], [1024, 580], [690, 634]], C('#a51f2b'));
  poly([[676, 600], [1024, 548], [1024, 560], [682, 612]], C('#c1272d'));
  // cranberry sauce: a glossy smear across cloth, dripping off the edge
  ellipse(806, 596, 118, 26, -0.14, CRAN);
  ellipse(806, 592, 118, 24, -0.14, C('#d7263d'), 0.55);
  ellipse(742, 612, 52, 16, -0.2, CRAN);
  for (const [x, y, len] of [[700, 640, 96], [736, 632, 60], [676, 656, 128]]) {
    line(x, y, x - 6, y + len, 13, CRAN);
    disc(x - 6, y + len + 6, 10, CRAN);
    line(x - 3, y + 8, x - 8, y + len - 6, 4, C('#ff8fa3', 0.8));
  }
  disc(760, 584, 7, C('#ff8fa3', 0.9)); disc(852, 578, 6, C('#ff8fa3', 0.9));
  // surviving dishes, all askew
  const plate = (x, y, rx, ry, rot, food) => {
    ellipse(x, y, rx, ry, rot, C('#e8e2d2'));
    ellipse(x, y, rx, ry, rot, C('#b8a888'), 0.9);
    ellipse(x, y, rx * 0.72, ry * 0.72, rot, C('#f7f2e4'));
    if (food) food(x, y);
  };
  plate(934, 552, 74, 26, -0.13, (x, y) => {          // roast potatoes escaping
    for (let k = 0; k < 7; k++)
      ellipse(x + rr(-46, 46), y + rr(-10, 8), rr(13, 19), rr(9, 13), rr(0, 3), C('#c98a3d'));
    for (let k = 0; k < 7; k++)
      ellipse(x + rr(-46, 46), y + rr(-12, 4), 8, 5, rr(0, 3), C('#e8b36a'));
  });
  plate(790, 566, 58, 21, -0.16, (x, y) => {          // sprouts, half spilled
    for (let k = 0; k < 8; k++) {
      const sx = x + rr(-38, 38), sy = y + rr(-8, 8);
      disc(sx, sy, rr(9, 13), C('#5a8a3a'));
      disc(sx - 3, sy - 3, 4, C('#8fbf5f'));
    }
  });
  // gravy boat on its side, gravy pooling
  ellipse(982, 612, 66, 18, -0.1, C('#6b3410', 0.9));
  ellipse(982, 608, 48, 13, -0.1, C('#8a4d1c'));
  ellipse(958, 588, 44, 26, 0.5, C('#e8e2d2'));
  ellipse(958, 588, 44, 26, 0.5, C('#b8a888'), 0.86);
  ellipse(936, 574, 18, 12, 0.5, C('#6b3410'));
  curve([[992, 566], [1024, 560], [1022, 592]], 9, C('#e8e2d2'));
  // toppled candle, flame out, wax puddle; one candle still bravely lit
  line(884, 596, 946, 578, 20, C('#f3ead8'));
  line(884, 596, 946, 578, 20, C('#b8a888', 0.0));
  ellipse(884, 596, 12, 12, 0, C('#e8dcc2'));
  curve([[884, 590], [868, 566], [880, 544]], 4, C('#9a9a9a', 0.65));
  curve([[884, 590], [896, 562], [888, 540]], 3, C('#bbbbbb', 0.5));
  rect(1002, 486, 20, 66, C('#f3ead8'));
  ellipse(1012, 486, 10, 5, 0, C('#e8dcc2'));
  soft(1012, 458, 44, 52, 0, C('#ffb347', 0.5), 10);
  ellipse(1012, 462, 10, 20, 0.12, C('#ff9f1c'));
  ellipse(1012, 468, 5, 11, 0.12, C('#ffe3a3'));
  // wine glass mid-fall off the edge, red arc behind it
  curve([[700, 560], [648, 596], [612, 660]], 7, C('#a51f2b', 0.75));
  curve([[712, 548], [664, 580], [632, 640]], 4, C('#d7263d', 0.6));
  ellipse(606, 678, 30, 20, 0.9, C('#cfe8ef', 0.55));
  ellipse(606, 678, 30, 20, 0.9, C('#ffffff', 0.8), 0.9);
  ellipse(600, 686, 22, 13, 0.9, C('#a51f2b', 0.85));
  line(626, 662, 650, 636, 6, C('#cfe8ef', 0.8));
  ellipse(656, 630, 20, 7, -0.7, C('#cfe8ef', 0.6));
  // cutlery scattered
  for (const [x, y, a] of [[726, 640, 0.7], [880, 634, -0.4], [962, 648, 1.2]]) {
    line(x, y, x + Math.cos(a) * 52, y + Math.sin(a) * 52, 7, C('#cfd6dd'));
    ellipse(x + Math.cos(a) * 62, y + Math.sin(a) * 62, 13, 8, a, C('#e8edf2'));
  }
}
table();

// broken plates on the floor + shards
function shards() {
  const shard = (x, y, r, rot) => {
    const pts = [];
    for (let k = 0; k < 5; k++) {
      const a = rot + k / 5 * Math.PI * 1.5;
      pts.push([x + Math.cos(a) * r * rr(0.6, 1), y + Math.sin(a) * r * 0.42 * rr(0.6, 1)]);
    }
    soft(x, y + 8, r, r * 0.3, 0, C('#000000', 0.25), 6);
    poly(pts, C('#f0e9d8')); polyOutline(pts, 4, C('#a89878'));
    line(x - r * 0.4, y, x + r * 0.3, y - r * 0.12, 3, C('#c9b995'));
  };
  shard(640, 876, 62, 0.4); shard(716, 922, 48, 2.2); shard(588, 934, 40, 4.0);
  shard(782, 884, 34, 1.1); shard(706, 972, 44, 5.2); shard(948, 946, 38, 2.8);
  // peas everywhere, the true casualties
  for (let k = 0; k < 42; k++) {
    const x = rr(430, 980), y = rr(830, 986);
    disc(x, y, rr(6, 10), C('#5a8a3a'));
    disc(x - 2, y - 3, 3, C('#a8d97a'));
  }
  // cranberry paw-print trail: table -> dog. The evidence.
  const paw = (x, y, rot, s, col) => {
    ellipse(x, y, 17 * s, 14 * s, rot, col);
    for (let k = -1; k <= 1; k++) {
      const a = rot + k * 0.55 - Math.PI / 2;
      ellipse(x + Math.cos(a) * 24 * s, y + Math.sin(a) * 20 * s, 7.5 * s, 9.5 * s, a, col);
    }
  };
  paw(884, 938, -2.2, 1.0, C('#b3122e', 0.92));
  paw(796, 972, -2.5, 1.05, C('#b3122e', 0.88));
  paw(700, 940, -2.1, 1.0, C('#b3122e', 0.8));
  paw(612, 974, -2.4, 0.95, C('#b3122e', 0.68));
  paw(524, 944, -2.2, 0.9, C('#b3122e', 0.5));
}
shards();

// the turkey: upside down on the rug, legs in the air, one leg missing
function turkey() {
  const x = 842, y = 824;
  soft(x, y + 66, 170, 40, 0, C('#000000', 0.4), 12);
  ellipse(x, y + 58, 150, 34, 0, CRAN_D);                    // sauce lake
  ellipse(x - 20, y + 52, 120, 26, 0, CRAN);
  ellipse(x - 52, y + 46, 52, 14, -0.1, C('#d7263d'));
  disc(x - 96, y + 42, 8, C('#ff8fa3', 0.9));
  // body, breast down, rump up
  ellipse(x, y, 128, 92, -0.18, C('#8a4d1c'));
  ellipse(x - 8, y - 14, 112, 78, -0.18, C('#a85f24'));
  ellipse(x - 34, y - 40, 66, 40, -0.35, C('#c47a33'));
  ellipse(x - 52, y - 56, 34, 18, -0.4, C('#e09a4e', 0.85));
  ellipse(x, y, 128, 92, -0.18, INK, 0.965);
  for (let k = 0; k < 26; k++) {                              // crispy skin flecks
    const a = rr(0, Math.PI * 2), r = Math.sqrt(rnd()) * 0.85;
    disc(x + Math.cos(a) * 112 * r, y - 10 + Math.sin(a) * 72 * r, rr(3, 7),
         rnd() < 0.5 ? C('#6b3410', 0.55) : C('#e8b36a', 0.6));
  }
  // wing flopped out
  ellipse(x + 104, y + 34, 58, 30, 0.55, C('#8a4d1c'));
  ellipse(x + 104, y + 34, 58, 30, 0.55, INK, 0.93);
  curve([[x + 66, y + 18], [x + 116, y + 34], [x + 148, y + 52]], 5, C('#6b3410'));
  // two drumsticks skyward; the third is... elsewhere (see dog)
  const leg = (lx, ly, rot) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (dx, dy) => [lx + dx * c - dy * s, ly + dx * s + dy * c];
    ellipse(...P(0, -34), 34, 52, rot, C('#a85f24'));
    ellipse(...P(-8, -48), 20, 32, rot, C('#c47a33'));
    ellipse(...P(0, -34), 34, 52, rot, INK, 0.94);
    line(...P(0, -78), ...P(0, -116), 15, C('#f3ead8'));
    disc(...P(-11, -122), 13, C('#f3ead8'));
    disc(...P(11, -122), 13, C('#f3ead8'));
    ringDisc(...P(-11, -122), 13, 3, C('#b8a888'));
    ringDisc(...P(11, -122), 13, 3, C('#b8a888'));
    // frilly paper cuff
    poly([P(-20, -84), P(20, -84), P(13, -62), P(-13, -62)], WHITE);
    polyOutline([P(-20, -84), P(20, -84), P(13, -62), P(-13, -62)], 4, C('#b8a888'));
  };
  leg(x - 58, y - 62, -0.42);
  leg(x + 44, y - 74, 0.3);
  // stuffing spilling out
  for (let k = 0; k < 12; k++)
    disc(x + rr(-120, -70), y + rr(28, 62), rr(8, 15), k % 2 ? C('#d9a75a') : C('#b97a33'));
  // steam still rising: it was SO close to being served
  for (const dx of [-40, 10, 56]) {
    curve([[x + dx, y - 120], [x + dx - 18, y - 162], [x + dx + 6, y - 204]], 6, C('#ffffff', 0.4));
    curve([[x + dx + 14, y - 116], [x + dx, y - 150], [x + dx + 20, y - 186]], 4, C('#ffffff', 0.28));
  }
}
turkey();

// ---------------------------------------------------------------- the dog
// huge in the foreground, frozen mid-crime, staring sideways at the viewer
function dog() {
  const cx = 428;
  soft(cx, 952, 300, 52, 0, C('#000000', 0.42), 14);
  // tail thumping guiltily, tinsel caught on it
  curve([[cx - 196, 880], [cx - 310, 860], [cx - 330, 770]], 58, FUR_D);
  curve([[cx - 196, 880], [cx - 310, 860], [cx - 330, 770]], 58, INK, );
  curve([[cx - 200, 874], [cx - 302, 852], [cx - 320, 772]], 44, FUR);
  ellipse(cx - 330, 758, 34, 44, 0.4, CREAM);
  ellipse(cx - 330, 758, 34, 44, 0.4, INK, 0.92);
  for (let k = 0; k < 9; k++) {
    const t = k / 8;
    disc(cx - 300 + Math.sin(t * 9) * 22, 856 - t * 84, 9, k % 2 ? GOLD : C('#ef476f'));
  }
  // haunches + sitting body
  ellipse(cx - 178, 846, 108, 122, 0.35, FUR_D);
  ellipse(cx - 178, 846, 108, 122, 0.35, INK, 0.96);
  ellipse(cx + 182, 852, 104, 116, -0.35, FUR_D);
  ellipse(cx + 182, 852, 104, 116, -0.35, INK, 0.96);
  ellipse(cx, 762, 208, 224, 0, FUR);
  ellipse(cx, 762, 208, 224, 0, INK, 0.975);
  ellipse(cx - 66, 700, 130, 170, 0.15, FUR_L, 0);        // lit side
  ellipse(cx, 806, 128, 158, 0, CREAM);                    // chest/belly
  ellipse(cx, 806, 128, 158, 0, C('#e0c491'), 0.96);
  for (let k = 0; k < 60; k++) {                           // fur strokes
    const a = rr(0, Math.PI * 2), r = Math.sqrt(rnd());
    const x = cx + Math.cos(a) * 190 * r, y = 762 + Math.sin(a) * 206 * r;
    if (Math.hypot((x - cx) / 128, (y - 806) / 158) < 1) continue;
    line(x, y, x + rr(-8, 8), y + rr(14, 30), 4,
         rnd() < 0.5 ? C('#b97a33', 0.55) : C('#f2c078', 0.55));
  }
  // back paws splayed
  for (const sgn of [-1, 1]) {
    ellipse(cx + sgn * 216, 952, 74, 36, sgn * 0.18, FUR_L);
    ellipse(cx + sgn * 216, 952, 74, 36, sgn * 0.18, INK, 0.94);
    for (let k = -1; k <= 1; k++)
      line(cx + sgn * 216 + k * 34, 928, cx + sgn * 216 + k * 38, 956, 5, INK2);
  }
  // left front leg planted, toes curled
  curve([[cx - 96, 748], [cx - 84, 846], [cx - 72, 928]], 84, INK);
  curve([[cx - 96, 748], [cx - 84, 846], [cx - 72, 928]], 70, FUR);
  curve([[cx - 108, 760], [cx - 98, 846], [cx - 88, 920]], 26, FUR_L);
  ellipse(cx - 66, 946, 58, 32, 0, FUR_L);
  ellipse(cx - 66, 946, 58, 32, 0, INK, 0.93);
  for (let k = -1; k <= 1; k++) line(cx - 66 + k * 30, 926, cx - 66 + k * 32, 952, 5, INK2);
  // right front leg RAISED in surrender, paw pad to the viewer, cranberry-red
  curve([[cx + 118, 756], [cx + 216, 726], [cx + 252, 640]], 86, INK);
  curve([[cx + 118, 756], [cx + 216, 726], [cx + 252, 640]], 72, FUR);
  curve([[cx + 128, 744], [cx + 216, 712], [cx + 246, 642]], 30, FUR_L);
  const pawX = cx + 262, pawY = 606;
  soft(pawX, pawY + 30, 90, 90, 0, C('#000000', 0.18), 8);
  ellipse(pawX, pawY, 72, 80, 0.15, FUR_L);
  ellipse(pawX, pawY, 72, 80, 0.15, INK, 0.95);
  // toe beans, all cranberry: caught RED-PAWED, literally
  for (const [dx, dy, r] of [[-44, -52, 19], [-15, -66, 21], [16, -66, 21], [45, -50, 19]]) {
    ellipse(pawX + dx, pawY + dy, r, r * 1.18, dx * 0.006, CRAN);
    ellipse(pawX + dx - 5, pawY + dy - 7, r * 0.38, r * 0.3, 0, C('#ff8fa3', 0.9));
    ellipse(pawX + dx, pawY + dy, r, r * 1.18, dx * 0.006, CRAN_D, 0.88);
  }
  ellipse(pawX, pawY + 26, 40, 34, 0, CRAN);               // main pad
  ellipse(pawX - 13, pawY + 12, 15, 10, -0.4, C('#ff8fa3', 0.9));
  ellipse(pawX, pawY + 26, 40, 34, 0, CRAN_D, 0.9);
  for (const [dx, dy] of [[-58, 6], [60, -6], [34, 66], [-30, 70]])  // drips
    disc(pawX + dx, pawY + dy, rr(6, 10), CRAN);
  line(pawX - 52, pawY + 44, pawX - 58, pawY + 92, 9, CRAN);
  disc(pawX - 59, pawY + 100, 9, CRAN);

  // ears: long, flat down, maximum shame
  for (const sgn of [-1, 1]) {
    ellipse(cx + sgn * 196, 520, 74, 196, sgn * 0.22, FUR_D);
    ellipse(cx + sgn * 196, 520, 74, 196, sgn * 0.22, INK, 0.96);
    ellipse(cx + sgn * 188, 540, 46, 156, sgn * 0.22, C('#8a5520'));
    for (let k = 0; k < 16; k++) {
      const y = 380 + k * 19, x = cx + sgn * (196 - (y - 380) * 0.06) + rr(-26, 26);
      line(x, y, x + sgn * rr(2, 12), y + rr(18, 34), 4, C('#6e4216', 0.6));
    }
  }
  // head
  ellipse(cx, 438, 216, 192, 0, FUR);
  ellipse(cx, 438, 216, 192, 0, INK, 0.978);
  ellipse(cx - 78, 372, 128, 112, -0.2, FUR_L);
  ellipse(cx + 118, 520, 96, 110, 0.3, C('#c9853d', 0.8)); // cheek shade
  for (let k = 0; k < 34; k++) {                           // forehead fur
    const x = cx + rr(-160, 160), y = 300 + Math.abs(x - cx) * 0.24 + rr(-8, 26);
    line(x, y, x + rr(-6, 6), y + rr(12, 24), 4, C('#b97a33', 0.5));
  }
  // guilty forehead wrinkles
  curve([[cx - 96, 338], [cx, 322], [cx + 96, 338]], 6, C('#9a6526', 0.85));
  curve([[cx - 76, 362], [cx, 348], [cx + 76, 362]], 5, C('#9a6526', 0.7));

  // eyes: huge, half-lidded, pupils slid sideways toward the viewer/turkey
  for (const sgn of [-1, 1]) {
    const ex = cx + sgn * 92, ey = 430;
    ellipse(ex, ey, 56, 62, 0, WHITE);
    ellipse(ex, ey, 56, 62, 0, INK, 0.94);
    const pxp = ex + 30, pyp = ey - 8;                     // the side-eye
    disc(pxp, pyp, 27, C('#5d3418'));
    disc(pxp, pyp, 16, C('#1d0f06'));
    disc(pxp - 8, pyp - 10, 8, WHITE);
    disc(pxp + 9, pyp + 9, 4, C('#ffffff', 0.85));
    // heavy upper lid, angled down toward the nose (pleading)
    ellipse(ex, ey - 52, 60, 34, sgn * 0.18, FUR_D);
    ellipse(ex, ey - 58, 60, 30, sgn * 0.18, FUR);
    curve([[ex - 56, ey - 32 - sgn * 12], [ex, ey - 46], [ex + 56, ey - 32 + sgn * 12]], 7, INK);
    // raised, slanted guilty brow
    curve([[ex - 52, ey - 92 + sgn * 16], [ex, ey - 112], [ex + 52, ey - 92 - sgn * 16]], 13, C('#7a4a1e'));
    curve([[ex - 52, ey - 92 + sgn * 16], [ex, ey - 112], [ex + 52, ey - 92 - sgn * 16]], 6, C('#96602a'));
    // under-eye bag of a dog who knows
    curve([[ex - 40, ey + 58], [ex, ey + 70], [ex + 40, ey + 58]], 5, C('#9a6526', 0.8));
  }
  // sweat drops flying off
  for (const [x, y, r, rot] of [[cx - 252, 330, 17, -0.7], [cx - 282, 420, 13, -1.1],
                                [cx + 256, 316, 15, 0.7], [cx + 238, 238, 11, 0.4]]) {
    ellipse(x, y, r * 0.72, r, rot, C('#7fd4f0', 0.92));
    poly([[x - r * 0.5, y - r * 0.4], [x + r * 0.5, y - r * 0.4],
          [x + Math.sin(rot) * r * 1.5, y - Math.cos(rot) * r * 1.5]], C('#7fd4f0', 0.92));
    disc(x - r * 0.25, y - r * 0.2, r * 0.28, WHITE);
  }

  // muzzle, nose, and the mouth that did it
  ellipse(cx, 556, 124, 88, 0, CREAM);
  ellipse(cx, 556, 124, 88, 0, INK, 0.96);
  ellipse(cx - 44, 528, 62, 44, -0.2, C('#fff3d9'));
  ellipse(cx, 508, 52, 38, 0, C('#2b1a10'));                // nose
  ellipse(cx - 18, 494, 20, 12, -0.4, C('#6b4a33'));
  disc(cx - 24, 490, 7, C('#ffffff', 0.85));
  curve([[cx, 544], [cx, 566], [cx - 6, 580]], 6, INK2);
  // small wavy guilty mouth, pulled to one side
  curve([[cx - 62, 592], [cx - 30, 580], [cx - 4, 594]], 7, INK);
  curve([[cx - 4, 594], [cx + 26, 582], [cx + 58, 590]], 7, INK);
  poly([[cx + 18, 590], [cx + 40, 588], [cx + 30, 612]], WHITE);   // one fang of shame
  polyOutline([[cx + 18, 590], [cx + 40, 588], [cx + 30, 612]], 4, INK2);
  ellipse(cx + 6, 626, 34, 16, 0, C('#e88ca0', 0.0));
  // THE missing drumstick bone, sticking out of the mouth corner
  line(cx - 58, 588, cx - 138, 640, 17, C('#f3ead8'));
  line(cx - 58, 588, cx - 138, 640, 17, C('#b8a888', 0.0));
  disc(cx - 146, 628, 16, C('#f3ead8')); disc(cx - 132, 654, 16, C('#f3ead8'));
  ringDisc(cx - 146, 628, 16, 4, C('#b8a888'));
  ringDisc(cx - 132, 654, 16, 4, C('#b8a888'));
  ellipse(cx - 84, 606, 22, 14, 0.6, C('#a85f24'));         // last bite of meat
  // crumbs + cranberry all over the muzzle and chest: Exhibit B
  for (let k = 0; k < 30; k++) {
    const x = cx + rr(-104, 104), y = 540 + rr(-34, 78);
    disc(x, y, rr(3, 7), k % 3 ? C('#b97a33') : C('#8a5520'));
  }
  ellipse(cx + 92, 560, 22, 15, 0.5, C('#b3122e', 0.92));
  ellipse(cx + 84, 553, 10, 6, 0.5, C('#ff8fa3', 0.85));
  line(cx + 100, 574, cx + 104, 606, 8, CRAN);
  disc(cx + 105, 613, 7, CRAN);
  for (let k = 0; k < 10; k++)
    disc(cx + rr(-80, 80), rr(680, 860), rr(2.5, 5), C('#b97a33', 0.8));
  ellipse(cx - 52, 712, 26, 16, 0.4, C('#b3122e', 0.75));

  // Santa hat, slipped sideways over one ear in the struggle
  poly([[cx - 168, 318], [cx - 40, 196], [cx + 84, 268], [cx + 60, 330], [cx - 120, 356]], RED);
  polyOutline([[cx - 168, 318], [cx - 40, 196], [cx + 84, 268], [cx + 60, 330], [cx - 120, 356]], 6, C('#7d1420'));
  curve([[cx - 40, 196], [cx - 128, 196], [cx - 196, 268]], 44, RED);   // flop
  curve([[cx - 40, 196], [cx - 128, 196], [cx - 196, 268]], 44, C('#7d1420', 0.0));
  disc(cx - 204, 282, 34, WHITE);
  ringDisc(cx - 204, 282, 34, 5, C('#c9b995'));
  disc(cx - 216, 268, 11, C('#ffffff'));
  ellipse(cx - 44, 330, 128, 34, 0.24, WHITE);              // brim
  ellipse(cx - 44, 330, 128, 34, 0.24, C('#c9b995'), 0.92);
  for (let k = 0; k < 12; k++)
    disc(cx - 150 + k * 19, 330 + Math.sin(k) * 10 + k * 4.4, rr(9, 14), C('#f7f2e4'));

  // tinsel garland wound round the neck, one bauble dangling
  for (let k = 0; k <= 22; k++) {
    const t = k / 22, a = Math.PI * (0.08 + 0.84 * t);
    const x = cx + Math.cos(a) * 168, y = 648 + Math.sin(a) * 74;
    disc(x, y, 13, k % 2 ? GOLD : C('#2f8a4c'));
    disc(x - 4, y - 4, 5, C('#ffffff', 0.75));
  }
  line(cx + 30, 722, cx + 38, 756, 5, C('#7a4a1e'));
  disc(cx + 40, 776, 21, RED);
  disc(cx + 33, 768, 7, WHITE);
  ringDisc(cx + 40, 776, 21, 4, C('#7d1420'));
}
dog();

// ---------------------------------------------------------------- sign
// a hand-painted "NOT ME!" sign knocked flat in the foreground
const FONT = {
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};
function sign() {
  const x = 178, y = 942, rot = -0.07;
  const c = Math.cos(rot), s = Math.sin(rot);
  const P = (dx, dy) => [x + dx * c - dy * s, y + dx * s + dy * c];
  soft(x, y + 52, 168, 26, 0, C('#000000', 0.4), 10);
  line(...P(-96, 34), ...P(-118, 86), 16, C('#5d3418'));    // snapped posts
  line(...P(96, 34), ...P(128, 78), 16, C('#5d3418'));
  const board = [P(-152, -48), P(152, -48), P(152, 48), P(-152, 48)];
  poly(board, C('#8a5a30'));
  poly([P(-152, -48), P(152, -48), P(152, -16), P(-152, -16)], C('#9c683a'));
  poly([P(-152, 16), P(152, 16), P(152, 48), P(-152, 48)], C('#7a4a24'));
  polyOutline(board, 7, C('#4a2c14'));
  line(...P(-152, -16), ...P(152, -16), 4, C('#5d3418', 0.7));
  line(...P(-152, 16), ...P(152, 16), 4, C('#5d3418', 0.7));
  for (const [dx, dy] of [[-138, -36], [138, -36], [-138, 36], [138, 36]])
    disc(...P(dx, dy), 6, C('#cfd6dd'));
  const word = 'NOT ME!';
  const cell = 7, wdt = word.length * 6 * cell - cell;
  [...word].forEach((ch, gi) => {
    const glyph = FONT[ch];
    for (let row = 0; row < 7; row++) for (let col = 0; col < 5; col++) {
      if (glyph[row][col] !== '1') continue;
      const dx = -wdt / 2 - 6 + gi * 6 * cell + col * cell;
      const dy = -3.5 * cell + row * cell;
      const [bx, by] = P(dx + 3, dy + 3);
      rect(bx - cell / 2, by - cell / 2, cell, cell, C('#4a2c14', 0.55));
      const [fx, fy] = P(dx, dy);
      rect(fx - cell / 2, fy - cell / 2, cell, cell, C('#fff3d9'));
    }
  });
  // one cranberry paw print stamped on the corner, ruining the alibi
  ellipse(...P(126, 30), 15, 12, rot, C('#b3122e', 0.92));
  for (const [dx, dy] of [[108, 12], [124, 6], [140, 12]])
    ellipse(...P(dx, dy), 6.5, 8, rot, C('#b3122e', 0.92));
}
sign();

// foreground sparkle + a few drifting crumbs for depth
for (let k = 0; k < 22; k++) {
  const x = rr(30, 994), y = rr(60, 700), r = rr(4, 10);
  line(x - r, y, x + r, y, 3, C('#ffe9b8', 0.55));
  line(x, y - r, x, y + r, 3, C('#ffe9b8', 0.55));
  disc(x, y, 2.5, C('#fff8ec', 0.8));
}
for (let k = 0; k < 18; k++)
  disc(rr(360, 900), rr(700, 980), rr(3, 6), C('#d9a75a', 0.9));

// ---------------------------------------------------------------- PNG out
function downsample() {
  const out = new Uint8Array(1024 * 1024 * 4);
  for (let y = 0; y < 1024; y++) for (let x = 0; x < 1024; x++) {
    const o = (y * 1024 + x) * 4;
    for (let ch = 0; ch < 4; ch++) {
      let sum = 0;
      for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++)
        sum += px[((y * S + dy) * W + x * S + dx) * 4 + ch];
      out[o + ch] = sum / (S * S);
    }
  }
  return out;
}
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1024, 0); ihdr.writeUInt32BE(1024, 4);
  ihdr[8] = 8; ihdr[9] = 6;                       // 8-bit RGBA
  const raw = Buffer.alloc(1024 * (1 + 1024 * 4));
  for (let y = 0; y < 1024; y++)
    Buffer.from(rgba.buffer, y * 1024 * 4, 1024 * 4)
      .copy(raw, y * (1 + 1024 * 4) + 1);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT_DIR, { recursive: true });
const png = encodePng(downsample());
const target = join(OUT_DIR, 'entry.png');
writeFileSync(target, png);
chmodSync(target, 0o644);
console.log(`entry.png 1024x1024 ${png.length} bytes -> ${target}`);
