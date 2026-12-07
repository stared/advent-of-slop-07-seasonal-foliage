// Seasonal foliage — L-system trees that grow from the ground up, fruit christmas balls,
// seed, age and dissolve. String rewriting, a turtle with arrival times, noise, mutation.

const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');

const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:fixed;inset:0;display:block;cursor:default';
app.append(canvas);
const ctx = canvas.getContext('2d');
if (ctx === null) throw new Error('No 2d context');

let W = 0;
let H = 0;
let groundY = 0;
let reclaim: (() => void) | null = null; // set once the trees exist

// the ground: a band of soil that collects fertile ash
const BIN = 8;
let fertility = new Float32Array(1);
const specks: Array<{ x: number; y: number; hue: number; a: number }> = [];

function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  // the bitmap is dpr times the viewport, so the element must be told its CSS size:
  // without this a Retina screen shows the world twice as big, with the ground off the bottom
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  groundY = H - 28;
  const next = new Float32Array(Math.ceil(W / BIN) + 1);
  next.set(fertility.subarray(0, Math.min(fertility.length, next.length)));
  fertility = next;
  reclaim?.();
}

function addAsh(x: number): void {
  const bin = clamp(Math.floor(x / BIN), 0, fertility.length - 1);
  fertility[bin] = Math.min((fertility[bin] ?? 0) + 0.12, 1);
  if (specks.length < 800) {
    specks.push({ x, y: groundY + 2 + Math.random() * 12, hue: 28 + Math.random() * 24, a: 0.2 + Math.random() * 0.3 });
  }
}
window.addEventListener('resize', resize);
resize();

// ---------- small maths helpers ----------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng: () => number): number {
  // Box–Muller: two uniforms, one normal.
  const u = Math.max(rng(), 1e-9);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

// ---------- the plans: not four fixed species, one parametric grammar that generates them all ----------
//
// A genome carries the shape of the rewriting rule itself — how many segments in the
// trunk chain, how many side branches, whether a continuing symbol X carries the growth,
// whether turns double — plus geometry, tempo and ageing. Mutation nudges the numbers
// and sometimes edits the grammar: +1 branch, a doubled turn, a switch of family.

interface Genome {
  // grammar
  nF: number; // segments in the trunk chain of the rule
  nB: number; // bracketed side branches in the rule (F families)
  nx: number; // 0 = plain F rule; 2 or 3 = continuing symbol X carries growth (fern families)
  dbl: number; // 0 or 1: turns may double (++ / --)
  iter: number; // rewriting levels
  extra: number; // extra levels grown past iter; indeterminate plans keep growing
  // geometry and tempo
  angle: number; // degrees
  len: number; // base segment length, px
  lenDecay: number; // children shrink by this factor
  noise: number; // jitter on each turn
  rate: number; // growth speed, px per second — a branch extends, it does not appear
  life: number; // seconds until fully faded
  fadeStart: number; // fraction of life when fading begins
  burn: number; // 0..1 flammability: how readily the tree catches fire
  hue: number;
  sat: number;
  seed: number;
}

const pick = (rng: () => number, lo: number, hi: number): number =>
  lo + Math.floor(rng() * (hi - lo + 1));

function sampleGenome(rng: () => number): Genome {
  return {
    nF: pick(rng, 1, 3), nB: pick(rng, 1, 3), nx: rng() < 0.35 ? pick(rng, 2, 3) : 0,
    dbl: rng() < 0.3 ? 1 : 0,
    iter: pick(rng, 3, 6), extra: rng() < 0.3 ? pick(rng, 1, 2) : 0,
    angle: 12 + rng() * 26, len: 7 + rng() * 9, lenDecay: 0.68 + rng() * 0.2,
    noise: 0.02 + rng() * 0.1,
    rate: 25 + rng() * 80, life: 40 + rng() * 180, fadeStart: 0.3 + rng() * 0.5,
    burn: rng() < 0.4 ? rng() : 0,
    hue: rng() * 360, sat: 30 + rng() * 45,
    seed: Math.floor(rng() * 1e9),
  };
}

// mutation rules: numbers drift by a Gaussian, grammar edits are common single steps,
// and every so often a seed is a sport — a near-resample, so lines never look cloned
function mutate(g: Genome, salt = 0): Genome {
  const rng = mulberry32((g.seed ^ Math.imul(salt + 1, 0x27d4eb2d)) >>> 0);
  const sport = rng() < 0.15;
  const s = sport ? 3 : 1; // sports jump instead of nudge
  const m = (v: number, sig: number, lo: number, hi: number): number =>
    clamp(v * (1 + gauss(rng) * sig * s), lo, hi);
  const step = (v: number, lo: number, hi: number): number =>
    rng() < (sport ? 0.9 : 0.45) ? clamp(v + (rng() < 0.5 ? -1 : 1), lo, hi) : v;
  let nx = g.nx;
  if (rng() < (sport ? 0.5 : 0.15)) nx = nx === 0 ? 2 : nx === 3 ? 0 : nx + 1; // switch family
  const child = {
    nF: step(g.nF, 1, 3), nB: step(g.nB, 1, 3), nx,
    dbl: rng() < 0.2 ? 1 - g.dbl : g.dbl,
    iter: step(g.iter, 3, 6),
    extra: rng() < 0.25 ? (rng() < 0.5 ? 0 : pick(rng, 1, 2)) : g.extra,
    angle: m(g.angle, 0.18, 8, 45),
    len: m(g.len, 0.25, 6, 17),
    lenDecay: m(g.lenDecay, 0.08, 0.6, 0.95),
    noise: m(g.noise, 0.3, 0.01, 0.2),
    rate: m(g.rate, 0.3, 12, 160),
    life: m(g.life, 0.25, 25, 300),
    fadeStart: m(g.fadeStart, 0.12, 0.2, 0.9),
    burn: clamp(g.burn + gauss(rng) * 0.15 * s, 0, 1),
    hue: (g.hue + gauss(rng) * 40 * s + 360) % 360,
    sat: m(g.sat, 0.15, 15, 85),
    seed: Math.floor(rng() * 1e9),
  };
  // no seed may be a clone of its parent's grammar: force one edit if none landed
  if (child.nF === g.nF && child.nB === g.nB && child.nx === g.nx && child.dbl === g.dbl &&
      child.iter === g.iter && child.extra === g.extra) {
    if (rng() < 0.5) child.nB = g.nB < 3 ? g.nB + 1 : g.nB - 1; // always a real change
    else child.dbl = 1 - g.dbl;
  }
  return child;
}

const BALL_HUES = [350, 42, 195, 320, 15];

// the rule itself, written out from the genome
function rulesFor(g: Genome): { axiom: string; rules: Record<string, string> } {
  const rng = mulberry32((g.seed ^ 0x9e3779b9) >>> 0);
  const turn = (i: number): string => {
    const s = i % 2 === 0 ? '+' : '-';
    return g.dbl === 1 && rng() < 0.4 ? s + s : s;
  };
  if (g.nx === 0) {
    let out = '';
    for (let i = 0; i < g.nF; i++) {
      out += 'F';
      if (i === 0) for (let b = 0; b < g.nB; b++) out += `[${turn(b)}F]`;
    }
    return { axiom: 'F', rules: { F: out } };
  }
  let out = '';
  for (let i = 0; i < g.nx; i++) {
    out += 'F';
    out += i < g.nx - 1 ? `[${turn(i)}X]` : turn(i) + 'X';
  }
  return { axiom: 'X', rules: { X: out, F: 'F'.repeat(Math.max(1, g.nF - 1)) } };
}

// how fast the segment count multiplies per level, to keep the math tame
function growthFactor(g: Genome): number {
  return g.nx === 0 ? g.nF + g.nB : g.nx * (g.nF > 1 ? 2 : 1);
}

// ---------- growing a tree: rewrite, then walk a turtle that keeps time ----------

interface Seg {
  x1: number; y1: number; x2: number; y2: number;
  depth: number;
  parent: number; // the segment this one grows from, -1 for the trunk's first
  blocked: boolean; // stopped by a neighbour's canopy: it never grows
  start: number; // when this branch reaches this segment's base
  dur: number; // how long it takes to extend to full length
  tip: boolean; // an indeterminate plan's last tips keep extending
}
interface Ball { x: number; y: number; birth: number; grow: number; hue: number; r: number; }

interface Tree {
  g: Genome;
  x: number;
  age: number;
  fit: number;
  maxEnd: number; // when the last segment finishes extending
  burn: number; // -1 = not burning; 0..1 = how far the flame front has climbed
  segs: Seg[];
  byDepth: Seg[][];
  maxDepth: number;
  balls: Ball[];
  claims: number[]; // the sky cells this tree occupies
  tips: number[]; // indices of segments that may keep budding (indeterminate plans)
  budded: number; // how many new segments it has grown since
  fire: FireSq[]; // when burning: the quadtree of flame squares still to be lit
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

// how many segments a tree may carry before it stops being a tree and becomes a smudge
const MAX_SEGS = 600;

const countF = (s: string): number => {
  let n = 0;
  for (const c of s) if (c === 'F') n++;
  return n;
};

// how deep to rewrite: the genome asks, the blow-up and the density answer
function rewrite(g: Genome, cap: number): { program: string; levels: number } {
  const { axiom, rules } = rulesFor(g);
  const b = Math.max(2, growthFactor(g));
  let s = axiom;
  const grow = (): void => {
    let out = '';
    for (const c of s) out += rules[c] ?? c;
    s = out;
  };

  let done = 0;
  while (done < cap && done < 10) {
    if (done >= 2 && countF(s) * b > MAX_SEGS) break; // another level would be unreadable
    grow();
    done++;
    if (s.length > 120_000) break; // keep the math tame
  }
  // a plan that comes out too plain gets another pass or two: richness decides the depth,
  // not the number in the genome alone — as long as it stays readable
  while (countF(s) < 240 && done < 8 && countF(s) * b <= MAX_SEGS && s.length < 60_000) {
    grow();
    done++;
  }
  return { program: s, levels: done };
}

interface Built {
  segs: Seg[];
  byDepth: Seg[][];
  maxDepth: number;
  fit: number;
  minLen: number; // the finest twig, as it will be drawn
  levels: number;
}

// rewrite, then walk a turtle that keeps time: every segment knows when it starts and ends
function walk(g: Genome, scale: number, cap: number): Built {
  const rng = mulberry32(g.seed);
  const { program, levels } = rewrite(g, cap);

  const segs: Seg[] = [];
  const stack: Array<{ x: number; y: number; a: number; d: number; t: number; last: number; ground: boolean }> = [];
  let px = 0;
  let py = 0;
  let a = -Math.PI / 2;
  let d = 0;
  let t = 0; // the turtle's clock: when it arrived here
  let last = -1; // the segment the next one grows out of
  let maxDepth = 0;
  let ground = false; // this chain has reached the soil: it ends there, it never grows through it

  const step = (): number => g.len * Math.pow(g.lenDecay, d);
  for (const c of program) {
    if (c === 'F' || c === 'G') {
      const l = step();
      let qx = px + Math.cos(a) * l;
      let qy = py + Math.sin(a) * l;
      if (qy > 0) { // cut the twig at the ground line, do not bury the branch under it
        const k = py < 0 ? -py / (qy - py) : 0;
        qx = px + (qx - px) * k;
        qy = 0;
      }
      // deeper levels of an indeterminate plan grow slower; the tip never quite stops
      const dur = (l / g.rate) * Math.pow(1.6, Math.max(0, d - g.iter));
      if (!ground && Math.hypot(qx - px, qy - py) > 0.05) {
        segs.push({ x1: px, y1: py, x2: qx, y2: qy, depth: d, parent: last, blocked: false, start: t, dur, tip: false });
        t += dur; // the next segment in the chain starts where this one arrived
        last = segs.length - 1;
      }
      px = qx;
      py = qy;
      if (py >= 0) ground = true;
      if (d > maxDepth) maxDepth = d;
    } else if (c === 'f') {
      const l = step();
      px += Math.cos(a) * l;
      py = Math.min(0, py + Math.sin(a) * l);
      if (py >= 0) ground = true;
    } else if (c === '+' || c === '-') {
      const turn = ((g.angle * (1 + gauss(rng) * g.noise)) * Math.PI) / 180;
      a += c === '+' ? turn : -turn;
    } else if (c === '[') {
      stack.push({ x: px, y: py, a, d, t, last, ground });
      d++;
    } else if (c === ']') {
      const s = stack.pop();
      if (s !== undefined) { px = s.x; py = s.y; a = s.a; d = s.d; t = s.t; last = s.last; ground = s.ground; }
    }
  }

  for (const s of segs) s.tip = g.extra > 0 && s.depth === maxDepth;

  const byDepth: Seg[][] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segs) {
    (byDepth[s.depth] ??= []).push(s);
    x0 = Math.min(x0, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2);
    x1 = Math.max(x1, s.x1, s.x2); y1 = Math.max(y1, s.y1, s.y2);
  }

  // fit the tree to the sky it has: shrink the giants, gently raise the runts,
  // and shrink further when the ground is crowded or starved of ash
  const w = x1 - x0, h = y1 - y0;
  const fit = Math.min(h > 0 ? (H * 0.75) / h : 1, w > 0 ? (W * 0.5) / w : 1, 3.2) * scale;
  if (fit !== 1) {
    for (const s of segs) { s.x1 *= fit; s.y1 *= fit; s.x2 *= fit; s.y2 *= fit; }
  }

  let minLen = Infinity;
  for (const s of segs) minLen = Math.min(minLen, Math.hypot(s.x2 - s.x1, s.y2 - s.y1));
  return { segs, byDepth, maxDepth, fit, minLen, levels };
}

function buildTree(g: Genome, x: number, scale = 1): Tree {
  let built = walk(g, scale, g.iter + g.extra);
  // a tree whose finest twig is thinner than a pixel is a smudge, not a tree:
  // rewrite it one level shallower until every branch can be seen
  for (let tries = 0; tries < 3 && built.minLen < 3 && built.levels > 2; tries++)
    built = walk(g, scale, built.levels - 1);
  const { segs, byDepth, maxDepth, fit } = built;
  const rng = mulberry32((g.seed ^ 0x9e3779b9) >>> 0); // fruiting choices, separate from the turtle's

  // no tree grows through another: a branch that would touch a neighbour's wood stops,
  // and everything beyond it stops with it; the trunk (depth 0) always establishes
  for (const s of segs) {
    if (s.parent >= 0 && segs[s.parent]!.blocked) s.blocked = true;
    else if (s.depth > 0 && hitsNeighbour(x, s)) s.blocked = true;
  }

  // christmas balls: spread over the canopy by farthest-point sampling —
  // program order is depth-first, so striding tips would clump them on one branch
  let maxEnd = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segs) {
    if (s.blocked) continue;
    maxEnd = Math.max(maxEnd, s.start + s.dur);
    x0 = Math.min(x0, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2);
    x1 = Math.max(x1, s.x1, s.x2); y1 = Math.max(y1, s.y1, s.y2);
  }
  if (!isFinite(x0)) { x0 = y0 = x1 = y1 = 0; }
  const tips = (byDepth[maxDepth] ?? []).filter((s) => !s.blocked);
  // an indeterminate plan keeps growing from its outermost tips: every leaf may bud again
  const tipIdx: number[] = [];
  if (g.extra > 0) {
    const parents = new Set(segs.map((s) => s.parent));
    segs.forEach((s, i) => {
      if (s.blocked || parents.has(i)) return;
      s.tip = true;
      tipIdx.push(i);
    });
  }
  const balls: Ball[] = [];
  if (tips.length > 0) {
    const nBalls = Math.min(4, Math.max(2, Math.floor(tips.length / 12)));
    const chosen: Seg[] = [tips[Math.floor(rng() * tips.length)]!];
    while (chosen.length < nBalls) {
      let best: Seg | null = null;
      let bestD = -1;
      for (const s of tips) {
        let d = Infinity;
        for (const c of chosen) {
          const dx = s.x2 - c.x2, dy = s.y2 - c.y2;
          d = Math.min(d, dx * dx + dy * dy);
        }
        if (d > bestD) { bestD = d; best = s; }
      }
      if (best === null) break;
      chosen.push(best);
    }
    for (const tip of chosen) {
      const tipEnd = tip.start + tip.dur;
      balls.push({
        x: tip.x2, y: tip.y2,
        // usually the tree finishes growing before fruiting; sometimes it fruits early
        birth: (rng() < 0.8 ? Math.max(maxEnd, tipEnd) : tipEnd) + 2 + balls.length * (3 + rng() * 4),
        grow: 5 + rng() * 5, // the ball itself swells slowly
        hue: BALL_HUES[Math.floor(rng() * BALL_HUES.length)]!,
        r: 4 + rng() * 2.5,
      });
    }
  }

  return {
    g, x, age: 0, fit, maxEnd, burn: -1, segs, byDepth, maxDepth, balls,
    claims: [], tips: tipIdx, budded: 0, fire: [], bbox: { x0, y0, x1, y1 },
  };
}

// ---------- the world ----------

interface Seed { x: number; y: number; vx: number; vy: number; g: Genome; }
interface Flake { x: number; y: number; s: number; vx: number; vy: number; rot: number; vr: number; life: number; hue: number; sat: number; flame: boolean; }
interface Ash { x: number; y: number; vx: number; vy: number; }
interface FireSq { x: number; y: number; s: number; at: number; } // a quad of fire, and when the front reaches it

const trees: Tree[] = [];
const seeds: Seed[] = [];
const flakes: Flake[] = [];
const ash: Ash[] = [];
const worldRng = mulberry32(20261207);
let emptySince = -1;

// ---------- who owns the sky ----------
// a coarse grid of occupied cells: a branch that would grow into a neighbour stops there

const CELL = 7;
let occ = new Uint16Array(1);
let occCols = 0;
let occRows = 0;

function resetOcc(): void {
  occCols = Math.ceil(W / CELL) + 1;
  occRows = Math.ceil(Math.max(groundY, 1) / CELL) + 1;
  occ = new Uint16Array(occCols * occRows);
}

function cellAt(x: number, y: number): number {
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  if (cx < 0 || cy < 0 || cx >= occCols || cy >= occRows) return -1;
  return cy * occCols + cx;
}

// does this segment, sampled along its length, touch a cell another tree holds?
function hitsNeighbour(treeX: number, s: Seg): boolean {
  const ax = treeX + s.x1, ay = groundY + s.y1, bx = treeX + s.x2, by = groundY + s.y2;
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
  for (let k = 1; k <= n; k++) {
    const i = cellAt(ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n));
    if (i >= 0 && occ[i]! > 0) return true;
  }
  return false;
}

function claimSeg(t: Tree, s: Seg): void {
  const ax = t.x + s.x1, ay = groundY + s.y1, bx = t.x + s.x2, by = groundY + s.y2;
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
  for (let k = 0; k <= n; k++) {
    const i = cellAt(ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n));
    if (i < 0) continue;
    occ[i] = Math.min(occ[i]! + 1, 65535);
    t.claims.push(i);
  }
}

function claimTree(t: Tree): void {
  t.claims.length = 0;
  for (const s of t.segs) if (!s.blocked) claimSeg(t, s);
}

function releaseTree(t: Tree): void {
  for (const i of t.claims) if (occ[i]! > 0) occ[i] = occ[i]! - 1;
  t.claims.length = 0;
}

reclaim = (): void => {
  resetOcc();
  for (const t of trees) claimTree(t);
};
resetOcc();

// a seed settles into the nearest gap rather than straight under a canopy
function freeX(x: number): number {
  let best = x;
  let bestScore = Infinity;
  for (let k = 0; k < 12; k++) {
    const cx = clamp(x + (worldRng() - 0.5) * 180, 30, W - 30);
    let score = 0;
    for (let y = groundY - 6; y > groundY - 160; y -= CELL) {
      const i = cellAt(cx, y);
      if (i >= 0) score += occ[i]!;
    }
    if (score < bestScore) { bestScore = score; best = cx; }
    if (bestScore === 0) break;
  }
  return best;
}

function plant(g: Genome, x: number): Tree {
  const px = freeX(x);
  const bin = clamp(Math.floor(px / BIN), 0, fertility.length - 1);
  const fert = fertility[bin] ?? 0;
  // crowded ground, or ground starved of ash, grows somewhat smaller trees — never a refused seed
  const scale = clamp((0.8 + 0.2 * fert) * Math.sqrt(14 / (14 + trees.length)), 0.45, 1);
  const t = buildTree(g, clamp(px, 30, W - 30), scale);
  trees.push(t);
  claimTree(t);
  return t;
}

// the clearing is already a clearing when the page opens: the first trees are well started
for (const fx of [0.12, 0.3, 0.5, 0.7, 0.88]) {
  const t = plant(sampleGenome(worldRng), W * fx);
  t.age += t.maxEnd * 0.35;
}

const ageOf = (t: Tree): number => {
  const start = t.g.life * t.g.fadeStart;
  return clamp((t.age - start) / (t.g.life - start), 0, 1);
};
const isDead = (t: Tree): boolean => t.age >= t.g.life;

// ---------- fractal dissolve: a quadtree of falling pixels ----------

function intersects(t: Tree, x0: number, y0: number, x1: number, y1: number): boolean {
  for (const s of t.segs) {
    const mx = (s.x1 + s.x2) / 2, my = (s.y1 + s.y2) / 2;
    if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1) return true;
  }
  return false;
}

function dissolve(t: Tree): void {
  const rng = mulberry32((t.g.seed ^ 0x5f3759df) >>> 0);
  const { x0, y0, x1, y1 } = t.bbox;
  const size = Math.max(x1 - x0, y1 - y0);
  const cell = clamp(size / 32, 4, 12); // finest pixel
  const sub = (x: number, y: number, s: number, depth: number): void => {
    if (!intersects(t, x, y, x + s, y + s)) return;
    if (s <= cell || (depth >= 2 && rng() < 0.35)) {
      flakes.push({
        x: t.x + x + s / 2, y: groundY + y + s / 2, s,
        vx: gauss(rng) * 18, vy: -20 - rng() * 40,
        rot: rng() * Math.PI, vr: gauss(rng) * 2,
        life: 1 + rng() * 0.6,
        hue: t.g.hue + gauss(rng) * 10, sat: t.g.sat, flame: false,
      });
      return;
    }
    const h = s / 2;
    sub(x, y, h, depth + 1);
    sub(x + h, y, h, depth + 1);
    sub(x, y + h, h, depth + 1);
    sub(x + h, y + h, h, depth + 1);
  };
  sub(x0 - 4, y0 - 4, size + 8, 0);
}

// fire: the tree turns into squares at once — a quadtree of flame squares over its whole
// shape, no wood left behind — which flicker, rise on hot air and settle as fertile ash
function ignite(t: Tree): void {
  t.burn = 0;
  t.fire = [];
  const rng = mulberry32((t.g.seed ^ 0x2545f491) >>> 0);
  const { x0, y0, x1, y1 } = t.bbox;
  const size = Math.max(x1 - x0, y1 - y0);
  // squares small enough to trace the wood, but never dust: a fixed pixel range, not a share of the tree
  const cell = clamp(size / 22, 5, 15);
  const bx = x0 - 4, by = y0 - 4, box = size + 8;
  const n = Math.max(2, Math.ceil(box / cell));
  const row = n + 1;

  // stamp this tree's own wood into a grid, then read any square out of it in one step:
  // the flame keeps the shape of the tree instead of filling its box
  const grid = new Int32Array(row * row);
  for (const s of t.segs) {
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    const steps = Math.max(1, Math.ceil(len / (cell / 2)));
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      const cx = clamp(Math.floor((s.x1 + (s.x2 - s.x1) * u - bx) / cell), 0, n - 1);
      const cy = clamp(Math.floor((s.y1 + (s.y2 - s.y1) * u - by) / cell), 0, n - 1);
      grid[(cy + 1) * row + cx + 1] = 1;
    }
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = (y + 1) * row + x + 1;
      grid[i] = grid[i]! + grid[i - 1]! + grid[i - row]! - grid[i - row - 1]!;
    }
  const wood = (x: number, y: number, s: number): boolean => {
    const ax = clamp(Math.floor((x - bx) / cell), 0, n);
    const ay = clamp(Math.floor((y - by) / cell), 0, n);
    const cx = clamp(Math.ceil((x + s - bx) / cell), 0, n);
    const cy = clamp(Math.ceil((y + s - by) / cell), 0, n);
    if (ax >= cx || ay >= cy) return false;
    return grid[cy * row + cx]! - grid[ay * row + cx]! - grid[cy * row + ax]! + grid[ay * row + ax]! > 0;
  };

  const sub = (x: number, y: number, s: number, depth: number): void => {
    if (!wood(x, y, s)) return;
    if (s <= cell || (depth >= 3 && rng() < 0.35)) {
      t.fire.push({ x: x + s / 2, y: y + s / 2, s, at: rng() * 0.05 });
      return;
    }
    const q = s / 2;
    sub(x, y, q, depth + 1);
    sub(x + q, y, q, depth + 1);
    sub(x, y + q, q, depth + 1);
    sub(x + q, y + q, q, depth + 1);
  };
  sub(x0 - 4, y0 - 4, size + 8, 0);
}

// indeterminate plans keep budding new segments from their finished tips — bounded by the
// sky, by the neighbours' wood and by a budget; most plans never do this at all
const MAX_BUDS = 220;

function keepGrowing(t: Tree, dt: number): void {
  if (t.g.extra === 0 || t.burn >= 0 || t.budded >= MAX_BUDS || t.tips.length === 0) return;
  if (worldRng() > 1.4 * t.g.extra * dt) return;
  const cands: number[] = [];
  for (const i of t.tips) {
    const s = t.segs[i]!;
    if (t.age > s.start + s.dur * 2) cands.push(i);
  }
  if (cands.length === 0) return;
  const pi = cands[Math.floor(worldRng() * cands.length)]!;
  const p = t.segs[pi]!;
  const dir = Math.atan2(p.y2 - p.y1, p.x2 - p.x1) + gauss(worldRng) * ((t.g.angle * Math.PI) / 180) * 1.2;
  const l = Math.hypot(p.x2 - p.x1, p.y2 - p.y1) * (0.75 + worldRng() * 0.55);
  const s: Seg = {
    x1: p.x2, y1: p.y2, x2: p.x2 + Math.cos(dir) * l, y2: p.y2 + Math.sin(dir) * l,
    depth: p.depth, parent: pi, blocked: false, start: t.age, dur: l / t.g.rate, tip: true,
  };
  if (hitsNeighbour(t.x, s)) return; // that air belongs to someone else: the tendril stops here
  const sx = t.x + s.x2, sy = groundY + s.y2;
  if (sx < 6 || sx > W - 6 || sy < 6 || s.y2 > 0) return; // out of the sky, or into the ground
  t.segs.push(s);
  (t.byDepth[s.depth] ??= []).push(s);
  t.tips.push(t.segs.length - 1);
  claimSeg(t, s);
  t.budded++;
  const bb = t.bbox;
  bb.x0 = Math.min(bb.x0, s.x1, s.x2);
  bb.x1 = Math.max(bb.x1, s.x1, s.x2);
  bb.y0 = Math.min(bb.y0, s.y1, s.y2);
  bb.y1 = Math.max(bb.y1, s.y1, s.y2);
}

// ---------- input ----------

function ballAt(t: Tree, mx: number, my: number): Ball | null {
  if (t.burn >= 0 || isDead(t)) return null; // no picking from dead or burning trees
  for (const b of t.balls) {
    if (t.age < b.birth + b.grow * 0.5) continue; // only grown balls can be knocked off
    const dx = t.x + b.x - mx, dy = groundY + b.y - my;
    if (dx * dx + dy * dy <= (b.r + 5) * (b.r + 5)) return b;
  }
  return null;
}

// the tree whose wood is under the pointer — the real branches, not the bounding box
function woodAt(mx: number, my: number): Tree | null {
  for (let i = trees.length - 1; i >= 0; i--) {
    const t = trees[i]!;
    if (t.burn >= 0) continue; // nothing to click but fire
    const { x0, y0, x1, y1 } = t.bbox;
    if (mx < t.x + x0 - 6 || mx > t.x + x1 + 6 || my < groundY + y0 - 6 || my > groundY + y1 + 6) continue;
    for (const s of t.segs) {
      if (s.blocked || t.age < s.start) continue;
      const p = clamp((t.age - s.start) / s.dur, 0, 1);
      const ax = t.x + s.x1, ay = groundY + s.y1;
      const bx = ax + (s.x2 - s.x1) * p, by = ay + (s.y2 - s.y1) * p;
      const dx = bx - ax, dy = by - ay;
      const len = dx * dx + dy * dy;
      const u = len > 0 ? clamp(((mx - ax) * dx + (my - ay) * dy) / len, 0, 1) : 0;
      const px = ax + dx * u - mx, py = ay + dy * u - my;
      if (px * px + py * py <= 36) return t;
    }
  }
  return null;
}

canvas.addEventListener('pointermove', (e) => {
  const over = trees.some((t) => ballAt(t, e.clientX, e.clientY) !== null) || woodAt(e.clientX, e.clientY) !== null;
  canvas.style.cursor = over ? 'pointer' : 'default';
});

canvas.addEventListener('pointerdown', (e) => {
  const mx = e.clientX, my = e.clientY;
  for (const t of trees) {
    const b = ballAt(t, mx, my);
    if (b !== null) {
      t.balls.splice(t.balls.indexOf(b), 1);
      const n = 5 + Math.floor(worldRng() * 4);
      for (let i = 0; i < n; i++) {
        seeds.push({
          x: t.x + b.x, y: groundY + b.y,
          vx: gauss(worldRng) * 90, vy: -40 - worldRng() * 60,
          g: mutate(t.g, i),
        });
      }
      return;
    }
  }
  const hit = woodAt(mx, my);
  if (hit === null) return;
  if (isDead(hit)) {
    dissolve(hit);
    for (let k = 0; k < 4; k++) {
      addAsh(hit.x + hit.bbox.x0 + worldRng() * (hit.bbox.x1 - hit.bbox.x0));
    }
    trees.splice(trees.indexOf(hit), 1);
    releaseTree(hit); // its sky is free again
    plant(mutate(hit.g), hit.x); // a dead tree, clicked, plants its own successor
  } else if (hit.burn < 0) {
    ignite(hit); // living wood, clicked, catches fire
  }
});

// ---------- drawing ----------

function drawTree(t: Tree): void {
  if (t.burn >= 0) return; // a burning tree is only fire squares, never wood
  const age = ageOf(t);
  const dead = isDead(t);
  const sat = t.g.sat * (1 - age);
  for (let d = 0; d <= t.maxDepth; d++) {
    const group = t.byDepth[d];
    if (group === undefined) continue;
    const light = dead ? 16 : 34 + d * 3 - age * 14;
    const hue = dead ? 215 : t.g.hue;
    ctx!.strokeStyle = `hsl(${hue} ${dead ? 8 : sat}% ${light}%)`;
    // line weight is the branch's own thickness: a tree shrunk to fit the sky is still wood
    ctx!.lineWidth = Math.max(
      1,
      Math.max(1.1, (t.maxDepth - d + 1) * 0.7 * (t.g.len / 9)) * Math.min(1.5, Math.max(0.55, Math.sqrt(t.fit))),
    );
    ctx!.beginPath();
    for (const s of group) {
      if (s.blocked) continue; // stopped by a neighbour: this one never grew
      const p = clamp((t.age - s.start) / s.dur, 0, 1);
      if (p <= 0) continue;
      ctx!.moveTo(t.x + s.x1, groundY + s.y1);
      ctx!.lineTo(t.x + s.x1 + (s.x2 - s.x1) * p, groundY + s.y1 + (s.y2 - s.y1) * p);
    }
    ctx!.stroke();
  }
  if (dead) return;
  for (const b of t.balls) {
    const grow = clamp((t.age - b.birth) / b.grow, 0, 1); // the ball swells slowly
    if (grow <= 0) continue;
    const r = b.r * grow;
    const x = t.x + b.x, y = groundY + b.y;
    ctx!.fillStyle = `hsl(${b.hue} 70% 55%)`;
    ctx!.beginPath();
    ctx!.arc(x, y, r, 0, Math.PI * 2);
    ctx!.fill();
    ctx!.fillStyle = 'rgba(255,255,255,0.55)';
    ctx!.beginPath();
    ctx!.arc(x - r * 0.3, y - r * 0.35, r * 0.3, 0, Math.PI * 2);
    ctx!.fill();
  }
}

// ---------- the loop ----------

let last = performance.now();

function frame(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  ctx!.fillStyle = '#0b0e13';
  ctx!.fillRect(0, 0, W, H);

  // the ground, and the ash that has settled on it
  ctx!.fillStyle = '#151a22';
  ctx!.fillRect(0, groundY, W, H - groundY);
  for (const p of specks) {
    ctx!.fillStyle = `hsla(${p.hue} 45% 55% / ${p.a})`;
    ctx!.fillRect(p.x, p.y, 2, 2);
  }

  for (const t of trees) {
    t.age += dt;

    // fire: mature trees catch rarely, dry dead ones readily, and flames spread to neighbours
    if (t.burn < 0 && t.age > t.maxEnd * 0.6) {
      let p = 0.002 + t.g.burn * 0.02 + (isDead(t) ? 0.03 : 0);
      for (const o of trees) {
        if (o !== t && o.burn >= 0 && o.burn < 1 && Math.abs(o.x - t.x) < 170) p += 0.05;
      }
      if (worldRng() < p * dt) ignite(t);
    }
    if (t.burn >= 0 && t.burn < 1) {
      t.burn += dt / 2; // the squares are lit at once and burn out in about two seconds
      // every square is lit in the same instant, and each one lives a moment on hot air
      for (let i = t.fire.length - 1; i >= 0; i--) {
        const q = t.fire[i]!;
        if (q.at > t.burn) continue;
        t.fire.splice(i, 1);
        flakes.push({
          x: t.x + q.x, y: groundY + q.y, s: q.s,
          vx: gauss(worldRng) * 16, vy: -26 - worldRng() * 40, // hot air lifts the fire
          rot: 0, vr: 0, life: 0.45 + worldRng() * 1.15, hue: 0, sat: 100, flame: true,
        });
      }
      if (t.burn >= 1) releaseTree(t); // the canopy is gone: its sky is free for whatever follows
    }
    keepGrowing(t, dt);
    // a ripe ball sheds a seed now and then — the clearing feeds itself, clicks only speed it up
    if (t.burn < 0 && !isDead(t)) {
      for (const b of t.balls) {
        if (t.age < b.birth + b.grow) continue;
        if (worldRng() < 0.03 * dt) {
          seeds.push({
            x: t.x + b.x, y: groundY + b.y,
            vx: gauss(worldRng) * 70, vy: -20 - worldRng() * 40,
            g: mutate(t.g, 1 + Math.floor(worldRng() * 999)),
          });
        }
      }
    }
    drawTree(t);
  }

  // a burnt tree is nothing but fire squares and ash now: it leaves the world
  for (let i = trees.length - 1; i >= 0; i--) {
    if (trees[i]!.burn >= 1) trees.splice(i, 1);
  }

  // a dead tree nobody clicks dries out and returns to the ground on its own
  for (let i = trees.length - 1; i >= 0; i--) {
    const t = trees[i]!;
    if (isDead(t) && t.age > t.g.life + 18) {
      dissolve(t);
      for (let k = 0; k < 6; k++) {
        addAsh(t.x + t.bbox.x0 + worldRng() * (t.bbox.x1 - t.bbox.x0));
      }
      trees.splice(i, 1);
      releaseTree(t);
    }
  }

  for (let i = seeds.length - 1; i >= 0; i--) {
    const s = seeds[i]!;
    s.vy += 260 * dt; // gravity
    s.vx *= 1 - 0.6 * dt; // air
    s.x += s.vx * dt + Math.sin(now / 300 + i) * 12 * dt; // a drift
    s.y += s.vy * dt;
    if (s.y >= groundY) {
      seeds.splice(i, 1);
      plant(s.g, s.x); // every seed lands; crowding only makes it smaller
      continue;
    }
    ctx!.fillStyle = `hsl(${s.g.hue} ${s.g.sat}% 65%)`;
    ctx!.beginPath();
    ctx!.arc(s.x, s.y, 2, 0, Math.PI * 2);
    ctx!.fill();
  }

  // ash drifting down from fires, settling to fertile ground
  for (let i = ash.length - 1; i >= 0; i--) {
    const a = ash[i]!;
    a.vy += 120 * dt;
    a.x += a.vx * dt + Math.sin(now / 400 + i) * 10 * dt;
    a.y += a.vy * dt;
    if (a.y >= groundY + 1) {
      ash.splice(i, 1);
      addAsh(a.x);
      continue;
    }
    ctx!.fillStyle = 'hsla(30 35% 60% / 0.7)';
    ctx!.fillRect(a.x, a.y, 2, 2);
  }

  for (let i = flakes.length - 1; i >= 0; i--) {
    const f = flakes[i]!;
    f.life -= dt;
    if (f.life <= 0) {
      flakes.splice(i, 1);
      if (f.flame && worldRng() < 0.7) ash.push({ x: f.x, y: f.y, vx: gauss(worldRng) * 12, vy: 10 });
      continue;
    }
    if (f.flame) {
      f.vy -= 40 * dt; // hot air: fire squares rise
      f.vy *= 1 - 1.5 * dt;
      f.vx *= 1 - 1.2 * dt;
    } else {
      f.vy += 160 * dt;
    }
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.rot += f.vr * dt;
    ctx!.save();
    if (f.flame) {
      // fire is always flamey: white-hot while young, then gold, then a dying red — never wood-brown
      const lf = clamp(f.life, 0, 1);
      const flicker = 1 + 0.22 * Math.sin(now / 60 + f.x * 0.7);
      ctx!.globalAlpha = clamp(lf * 2.2, 0, 1);
      ctx!.fillStyle = `hsl(${18 + 34 * lf} 100% ${(58 + 18 * lf) * flicker}%)`;
      const s = f.s * (0.35 + 0.65 * lf);
      ctx!.fillRect(f.x - s / 2, f.y - s / 2, s, s);
    } else {
      ctx!.globalAlpha = clamp(f.life, 0, 1);
      ctx!.translate(f.x, f.y);
      ctx!.rotate(f.rot);
      ctx!.fillStyle = `hsl(${f.hue} ${f.sat}% 40%)`;
      ctx!.fillRect(-f.s / 2, -f.s / 2, f.s, f.s);
    }
    ctx!.restore();
  }

  // keep the clearing alive: if everything is gone, a seed arrives on its own
  if (trees.length === 0 && seeds.length === 0 && flakes.length === 0 && ash.length === 0) {
    if (emptySince < 0) emptySince = now;
    else if (now - emptySince > 2500) {
      plant(sampleGenome(worldRng), 60 + worldRng() * (W - 120));
      emptySince = -1;
    }
  } else {
    emptySince = -1;
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
