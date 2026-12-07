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

function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  groundY = H - 28;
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
    angle: 12 + rng() * 26, len: 6 + rng() * 8, lenDecay: 0.7 + rng() * 0.22,
    noise: 0.02 + rng() * 0.1,
    rate: 25 + rng() * 80, life: 40 + rng() * 180, fadeStart: 0.3 + rng() * 0.5,
    hue: rng() * 360, sat: 30 + rng() * 45,
    seed: Math.floor(rng() * 1e9),
  };
}

// mutation rules: numbers drift by a Gaussian, grammar edits are rare single steps
function mutate(g: Genome): Genome {
  const rng = mulberry32((g.seed * 7919 + 13) >>> 0);
  const m = (v: number, s: number, lo: number, hi: number): number =>
    clamp(v * (1 + gauss(rng) * s), lo, hi);
  const step = (v: number, lo: number, hi: number): number =>
    rng() < 0.25 ? clamp(v + (rng() < 0.5 ? -1 : 1), lo, hi) : v;
  let nx = g.nx;
  if (rng() < 0.12) nx = nx === 0 ? 2 : nx === 3 ? 0 : nx + 1; // switch family, rarely
  return {
    nF: step(g.nF, 1, 3), nB: step(g.nB, 1, 3), nx,
    dbl: rng() < 0.15 ? 1 - g.dbl : g.dbl,
    iter: step(g.iter, 3, 7),
    extra: rng() < 0.2 ? (rng() < 0.5 ? 0 : pick(rng, 1, 2)) : g.extra,
    angle: m(g.angle, 0.09, 8, 45),
    len: m(g.len, 0.1, 4, 14),
    lenDecay: m(g.lenDecay, 0.05, 0.6, 0.95),
    noise: m(g.noise, 0.2, 0.01, 0.2),
    rate: m(g.rate, 0.12, 12, 160),
    life: m(g.life, 0.15, 25, 300),
    fadeStart: m(g.fadeStart, 0.08, 0.2, 0.9),
    hue: (g.hue + gauss(rng) * 14 + 360) % 360,
    sat: m(g.sat, 0.1, 15, 85),
    seed: Math.floor(rng() * 1e9),
  };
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
  start: number; // when this branch reaches this segment's base
  dur: number; // how long it takes to extend to full length
  tip: boolean; // an indeterminate plan's last tips keep extending
}
interface Ball { x: number; y: number; birth: number; hue: number; r: number; }

interface Tree {
  g: Genome;
  x: number;
  age: number;
  fit: number;
  segs: Seg[];
  byDepth: Seg[][];
  maxDepth: number;
  balls: Ball[];
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

function rewrite(g: Genome): { program: string; levels: number } {
  const { axiom, rules } = rulesFor(g);
  const b = Math.max(2, growthFactor(g));
  let levels = g.iter + g.extra;
  while (Math.pow(b, levels) > 10_000 && levels > 2) levels--; // cap the blow-up
  let s = axiom;
  for (let i = 0; i < levels; i++) {
    let out = '';
    for (const c of s) out += rules[c] ?? c;
    s = out;
    if (s.length > 120_000) break; // keep the math tame
  }
  return { program: s, levels };
}

function buildTree(g: Genome, x: number): Tree {
  const rng = mulberry32(g.seed);
  const { program } = rewrite(g);

  const segs: Seg[] = [];
  const stack: Array<{ x: number; y: number; a: number; d: number; t: number }> = [];
  let px = 0;
  let py = 0;
  let a = -Math.PI / 2;
  let d = 0;
  let t = 0; // the turtle's clock: when it arrived here
  let maxDepth = 0;

  const step = (): number => g.len * Math.pow(g.lenDecay, d);
  for (const c of program) {
    if (c === 'F' || c === 'G') {
      const l = step();
      const qx = px + Math.cos(a) * l;
      const qy = py + Math.sin(a) * l;
      // deeper levels of an indeterminate plan grow slower; the tip never quite stops
      const dur = (l / g.rate) * Math.pow(1.6, Math.max(0, d - g.iter));
      segs.push({ x1: px, y1: py, x2: qx, y2: qy, depth: d, start: t, dur, tip: false });
      t += dur; // the next segment in the chain starts where this one arrived
      px = qx;
      py = qy;
      if (d > maxDepth) maxDepth = d;
    } else if (c === 'f') {
      const l = step();
      px += Math.cos(a) * l;
      py += Math.sin(a) * l;
    } else if (c === '+' || c === '-') {
      const turn = ((g.angle * (1 + gauss(rng) * g.noise)) * Math.PI) / 180;
      a += c === '+' ? turn : -turn;
    } else if (c === '[') {
      stack.push({ x: px, y: py, a, d, t });
      d++;
    } else if (c === ']') {
      const s = stack.pop();
      if (s !== undefined) { px = s.x; py = s.y; a = s.a; d = s.d; t = s.t; }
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

  // fit the tree to the sky it has: shrink the giants, gently raise the runts
  const w = x1 - x0, h = y1 - y0;
  const fit = Math.min(h > 0 ? (H * 0.62) / h : 1, w > 0 ? (W * 0.4) / w : 1, 2.2);
  if (fit !== 1) {
    for (const s of segs) { s.x1 *= fit; s.y1 *= fit; s.x2 *= fit; s.y2 *= fit; }
    x0 *= fit; y0 *= fit; x1 *= fit; y1 *= fit;
  }

  // christmas balls: a few of the finest tips, lit on some time after the tip finishes
  const tips = byDepth[maxDepth] ?? [];
  const balls: Ball[] = [];
  const nBalls = Math.min(4, Math.max(2, Math.floor(tips.length / 12)));
  const stride = Math.max(1, Math.floor(tips.length / nBalls));
  for (let i = 0; i < tips.length && balls.length < nBalls; i += stride) {
    const tip = tips[i]!;
    balls.push({
      x: tip.x2, y: tip.y2,
      birth: tip.start + tip.dur + 2 + balls.length * (3 + rng() * 4),
      hue: BALL_HUES[Math.floor(rng() * BALL_HUES.length)]!,
      r: 4 + rng() * 2.5,
    });
  }

  return { g, x, age: 0, fit, segs, byDepth, maxDepth, balls, bbox: { x0, y0, x1, y1 } };
}

// ---------- the world ----------

interface Seed { x: number; y: number; vx: number; vy: number; g: Genome; }
interface Flake { x: number; y: number; s: number; vx: number; vy: number; rot: number; vr: number; life: number; hue: number; sat: number; }

const MAX_TREES = 9;
const trees: Tree[] = [];
const seeds: Seed[] = [];
const flakes: Flake[] = [];
const worldRng = mulberry32(20261207);
let emptySince = -1;

function plant(g: Genome, x: number): void {
  if (trees.length >= MAX_TREES) return;
  trees.push(buildTree(g, clamp(x, 30, W - 30)));
}

for (const fx of [0.22, 0.5, 0.78]) plant(sampleGenome(worldRng), W * fx);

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
  const cell = size / 32; // finest pixel
  const sub = (x: number, y: number, s: number, depth: number): void => {
    if (!intersects(t, x, y, x + s, y + s)) return;
    if (s <= cell || (depth >= 2 && rng() < 0.35)) {
      flakes.push({
        x: t.x + x + s / 2, y: groundY + y + s / 2, s,
        vx: gauss(rng) * 18, vy: -20 - rng() * 40,
        rot: rng() * Math.PI, vr: gauss(rng) * 2,
        life: 1 + rng() * 0.6,
        hue: t.g.hue + gauss(rng) * 10, sat: t.g.sat,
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

// ---------- input ----------

function ballAt(t: Tree, mx: number, my: number): Ball | null {
  for (const b of t.balls) {
    if (t.age < b.birth) continue;
    const dx = t.x + b.x - mx, dy = groundY + b.y - my;
    if (dx * dx + dy * dy <= (b.r + 5) * (b.r + 5)) return b;
  }
  return null;
}

function treeAt(mx: number, my: number): Tree | null {
  for (let i = trees.length - 1; i >= 0; i--) {
    const t = trees[i]!;
    if (!isDead(t)) continue;
    const { x0, y0, x1, y1 } = t.bbox;
    if (mx >= t.x + x0 - 6 && mx <= t.x + x1 + 6 && my >= groundY + y0 - 6 && my <= groundY + y1 + 6) return t;
  }
  return null;
}

canvas.addEventListener('pointermove', (e) => {
  const over = trees.some((t) => ballAt(t, e.clientX, e.clientY) !== null) || treeAt(e.clientX, e.clientY) !== null;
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
          g: mutate(t.g),
        });
      }
      return;
    }
  }
  const dead = treeAt(mx, my);
  if (dead !== null) {
    dissolve(dead);
    trees.splice(trees.indexOf(dead), 1);
    plant(mutate(dead.g), dead.x); // a dead tree, clicked, plants its own successor
  }
});

// ---------- drawing ----------

function drawTree(t: Tree): void {
  const age = ageOf(t);
  const dead = isDead(t);
  const sat = t.g.sat * (1 - age);
  for (let d = 0; d <= t.maxDepth; d++) {
    const group = t.byDepth[d];
    if (group === undefined) continue;
    const light = dead ? 16 : 34 + d * 3 - age * 14;
    const hue = dead ? 215 : t.g.hue;
    ctx!.strokeStyle = `hsl(${hue} ${dead ? 8 : sat}% ${light}%)`;
    ctx!.lineWidth = Math.max(0.5, (t.maxDepth - d) * 0.9 * (t.g.len / 9) * t.fit);
    ctx!.beginPath();
    for (const s of group) {
      // the branch extends from its base; indeterminate tips keep going past full length
      const p = clamp((t.age - s.start) / s.dur, 0, s.tip ? 2 : 1);
      if (p <= 0) continue;
      ctx!.moveTo(t.x + s.x1, groundY + s.y1);
      ctx!.lineTo(t.x + s.x1 + (s.x2 - s.x1) * p, groundY + s.y1 + (s.y2 - s.y1) * p);
    }
    ctx!.stroke();
  }
  if (dead) return;
  for (const b of t.balls) {
    if (t.age < b.birth) continue;
    const x = t.x + b.x, y = groundY + b.y;
    ctx!.fillStyle = `hsl(${b.hue} 70% 55%)`;
    ctx!.beginPath();
    ctx!.arc(x, y, b.r, 0, Math.PI * 2);
    ctx!.fill();
    ctx!.fillStyle = 'rgba(255,255,255,0.55)';
    ctx!.beginPath();
    ctx!.arc(x - b.r * 0.3, y - b.r * 0.35, b.r * 0.3, 0, Math.PI * 2);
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

  for (const t of trees) {
    t.age += dt;
    drawTree(t);
  }

  for (let i = seeds.length - 1; i >= 0; i--) {
    const s = seeds[i]!;
    s.vy += 260 * dt; // gravity
    s.vx *= 1 - 0.6 * dt; // air
    s.x += s.vx * dt + Math.sin(now / 300 + i) * 12 * dt; // a drift
    s.y += s.vy * dt;
    if (s.y >= groundY) {
      seeds.splice(i, 1);
      plant(s.g, s.x);
      continue;
    }
    ctx!.fillStyle = `hsl(${s.g.hue} ${s.g.sat}% 65%)`;
    ctx!.beginPath();
    ctx!.arc(s.x, s.y, 2, 0, Math.PI * 2);
    ctx!.fill();
  }

  for (let i = flakes.length - 1; i >= 0; i--) {
    const f = flakes[i]!;
    f.life -= dt;
    if (f.life <= 0) { flakes.splice(i, 1); continue; }
    f.vy += 160 * dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.rot += f.vr * dt;
    ctx!.save();
    ctx!.globalAlpha = clamp(f.life, 0, 1);
    ctx!.translate(f.x, f.y);
    ctx!.rotate(f.rot);
    ctx!.fillStyle = `hsl(${f.hue} ${f.sat}% 40%)`;
    ctx!.fillRect(-f.s / 2, -f.s / 2, f.s, f.s);
    ctx!.restore();
  }

  // keep the clearing alive: if everything is gone, a seed arrives on its own
  if (trees.length === 0 && seeds.length === 0 && flakes.length === 0) {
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
