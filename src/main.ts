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
  flex: number; // how readily the wood bends under the weight it carries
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
    flex: 0.35 + rng() * rng() * 2.6,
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
    flex: m(g.flex, 0.3, 0.15, 3.5),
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
  x1: number; y1: number; x2: number; y2: number; // where it would be if the wood were rigid
  depth: number;
  parent: number; // the segment this one grows from, -1 for the trunk's first
  blocked: boolean; // stopped by a neighbour's canopy: it never grows
  start: number; // when this branch reaches this segment's base
  dur: number; // how long it takes to extend to full length
  tip: boolean; // an indeterminate plan's last tips keep extending
  tint: number; // 0..4: this twig's own shade, so no two segments match exactly
  rel: number; // its direction measured against the parent's direction
  len: number; // its own length, px
  mass: number; // what it weighs: length times thickness
  ext: number; // how far it has lengthened past its plan: 1 .. EXT_MAX
  frozen: boolean; // it pressed against a neighbour's wood and will not push further
  hold: number; // Infinity until a neighbour stops it mid-extension: then, the age it stopped at
  cut: number; // how far this branch may reach: its planned air, shortened for good by the soil or a neighbour
}
interface Ball { x: number; y: number; seg: number; birth: number; grow: number; hue: number; r: number; }

interface Tree {
  g: Genome;
  id: number; // who owns which sky cells: the grid stores this, so territory cannot change hands
  x: number;
  age: number;
  fit: number;
  maxEnd: number; // when the last segment finishes extending
  burn: number; // -1 = not burning; 0..1 = how far the flame front has climbed
  segs: Seg[];
  byDepth: number[][]; // segment indices per depth: one stroke style per depth
  maxDepth: number;
  balls: Ball[];
  claims: number[]; // the sky cells this tree occupies
  tips: number[]; // indices of segments that may keep budding (indeterminate plans)
  budded: number; // how many new segments it has grown since
  fire: FireSq[]; // when burning: the quadtree of flame squares still to be lit
  bbox: { x0: number; y0: number; x1: number; y1: number };
  // ---------- the mechanics: wood carries weight, weight bends wood ----------
  kids: number[][]; // kids[i]: the segments hanging off segment i
  stiff: number[]; // how hard each joint is to bend: thickness to the fourth, over length
  bend: number[]; // the angle each joint has given way to, so far
  load: number[]; // the weight a joint carries, and the turning effect it has about that joint
  mom: number[];
  ballM: number[]; // the glass balls hanging off each segment weigh the most per pixel
  ex: number[]; // where a segment actually ends once its joints have bent and it has lengthened
  ey: number[];
  ang: number[]; // and the direction it actually points
  // the angle a joint rests at against a neighbour: while a branch leans on another tree's
  // wood, its own weight may not push it further in that direction, so the joint stays put
  // against the branch it leans on instead of creeping in and being pushed back every frame
  restLo: number[];
  restHi: number[];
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
  byDepth: number[][]; // segment indices per depth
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
  const stack: Array<{ x: number; y: number; a: number; d: number; t: number; last: number; lastA: number; ground: boolean }> = [];
  let px = 0;
  let py = 0;
  let a = -Math.PI / 2;
  let d = 0;
  let t = 0; // the turtle's clock: when it arrived here
  let last = -1; // the segment the next one grows out of
  let lastA = a; // and the direction it points: a child stores its turn against that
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
        segs.push({
          x1: px, y1: py, x2: qx, y2: qy, depth: d, parent: last, blocked: false,
          start: t, dur, tip: false, tint: Math.floor(rng() * 5),
          rel: a - lastA, len: Math.hypot(qx - px, qy - py), mass: 0, ext: 1, frozen: false, hold: Infinity,
          cut: Math.hypot(qx - px, qy - py) * EXT_MAX,
        });
        t += dur; // the next segment in the chain starts where this one arrived
        last = segs.length - 1;
        lastA = a;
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
      stack.push({ x: px, y: py, a, d, t, last, lastA, ground });
      d++;
    } else if (c === ']') {
      const s = stack.pop();
      if (s !== undefined) { px = s.x; py = s.y; a = s.a; d = s.d; t = s.t; last = s.last; lastA = s.lastA; ground = s.ground; }
    }
  }

  for (const s of segs) s.tip = g.extra > 0 && s.depth === maxDepth;

  const byDepth: number[][] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  segs.forEach((s, i) => {
    (byDepth[s.depth] ??= []).push(i);
    x0 = Math.min(x0, s.x1, s.x2); y0 = Math.min(y0, s.y1, s.y2);
    x1 = Math.max(x1, s.x1, s.x2); y1 = Math.max(y1, s.y1, s.y2);
  });

  // fit the tree to the sky it has: shrink the giants, gently raise the runts,
  // and shrink further when the ground is crowded or starved of ash
  const w = x1 - x0, h = y1 - y0;
  const fit = Math.min(h > 0 ? (H * 0.75) / h : 1, w > 0 ? (W * 0.5) / w : 1, 3.2) * scale;
  if (fit !== 1) {
    for (const s of segs) { s.x1 *= fit; s.y1 *= fit; s.x2 *= fit; s.y2 *= fit; s.len *= fit; }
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
  // and everything beyond it stops with it. even the base is stopped — a seed whose trunk
  // would push up through a neighbour's crown is a seed in the shade, and the planter
  // answers that by growing it smaller until the trunk finds the gap
  for (const s of segs) {
    if (s.parent >= 0 && segs[s.parent]!.blocked) s.blocked = true;
    else if (hitsNeighbour(x, s)) s.blocked = true;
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
  const tipSegs = (byDepth[maxDepth] ?? []).map((i) => segs[i]!).filter((s) => !s.blocked);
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
  if (tipSegs.length > 0) {
    const nBalls = Math.min(4, Math.max(2, Math.floor(tipSegs.length / 12)));
    const chosen: Seg[] = [tipSegs[Math.floor(rng() * tipSegs.length)]!];
    while (chosen.length < nBalls) {
      let best: Seg | null = null;
      let bestD = -1;
      for (const s of tipSegs) {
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
        x: tip.x2, y: tip.y2, seg: segs.indexOf(tip),
        // usually the tree finishes growing before fruiting; sometimes it fruits early
        birth: (rng() < 0.8 ? Math.max(maxEnd, tipEnd) : tipEnd) + 2 + balls.length * (3 + rng() * 4),
        grow: 5 + rng() * 5, // the ball itself swells slowly
        hue: BALL_HUES[Math.floor(rng() * BALL_HUES.length)]!,
        r: 4 + rng() * 2.5,
      });
    }
  }

  // ---------- the mechanics of this tree: who hangs off whom, and how stiff each joint is ----------
  const n = segs.length;
  const kids: number[][] = [];
  for (let i = 0; i < n; i++) kids.push([]);
  segs.forEach((s, i) => { if (s.parent >= 0) kids[s.parent]!.push(i); });
  const stiff: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const s = segs[i]!;
    const th = (maxDepth - s.depth + 1) * (s.len / 9) + 0.5; // its own thickness, px
    s.mass = s.len * th; // weight: length times thickness
    stiff[i] = (th * th * th * th) / Math.max(1, s.len); // a beam resists bending as thickness^4 / length
  }

  const t: Tree = {
    g, id: treeSeq++, x, age: 0, fit, maxEnd, burn: -1, segs, byDepth, maxDepth, balls,
    claims: [], tips: tipIdx, budded: 0, fire: [], bbox: { x0, y0, x1, y1 },
    kids, stiff,
    bend: new Array(n).fill(0), load: new Array(n).fill(0), mom: new Array(n).fill(0),
    ballM: new Array(n).fill(0),
    ex: new Array(n).fill(0), ey: new Array(n).fill(0), ang: new Array(n).fill(0),
    restLo: new Array(n).fill(-FREE), restHi: new Array(n).fill(FREE),
  };
  physics(t, 0); // it starts rigid and sags as soon as it has weight to carry
  return t;
}

// ---------- the mechanics: weight bends wood, and wood never really stops ----------

// gravity in the units this model uses — the moment a joint carries, over its stiffness.
// tuned so a trunk barely gives and a ball-loaded twig droops right down
const GRAV = 1 / 26000;
const EXT_MAX = 2; // a segment may at most double the length its plan gave it
const BEND_RATE = 1.5; // rad/s: the fastest a joint may ever swing — wood gives way, it never teleports
const FREE = 9; // a joint's resting bound this far out is no bound at all: bend never reaches it
const EXT_TIME = 0.5; // and it takes half its tree's life to get there

// how far a segment has extended so far: it grows out from its base, it never just appears
// how far a segment has extended out of its parent: from the ground up, one branch after
// another, and stopped where a neighbour's wood already stands (its hold, set once)
const progOf = (t: Tree, s: Seg): number =>
  clamp((Math.min(t.age, s.hold) - s.start) / Math.max(0.001, s.dur), 0, 1);

// where a segment actually is: its joints bent, itself lengthened, still only partly extended
let AX = 0;
let AY = 0;
let BX = 0;
let BY = 0;
function endsOf(t: Tree, i: number): void {
  const s = t.segs[i]!;
  const p = s.parent;
  AX = p >= 0 ? t.ex[p]! : 0;
  AY = p >= 0 ? t.ey[p]! : 0;
  const a = t.ang[i]!;
  let L = Math.min(s.len * s.ext * progOf(t, s), s.cut);
  // the soil is solid: wood that reaches it ends at the surface, it never grows through.
  // shortening where it meets the ground is continuous — the joint does not have to choose
  // which way to lie, which is what used to flip a branch over in a single frame
  if (AY + Math.sin(a) * L > 0) L = Math.max(0, -AY / Math.sin(a));
  BX = AX + Math.cos(a) * L;
  BY = AY + Math.sin(a) * L;
}

function physics(t: Tree, dt: number): void {
  const segs = t.segs;
  const n = segs.length;

  // a joint rests against a neighbour through two numbers: the furthest it may turn each way.
  // they must never cross. when a new contact closes one past the other the branch is wedged
  // between two neighbours, and the newest contact wins — otherwise the joint is pinned at an
  // angle that leaves it standing inside the wood it is supposed to be leaning on
  const closeHi = (i: number, v: number): void => {
    t.restHi[i] = Math.min(t.restHi[i]!, v);
    if (t.restLo[i]! > t.restHi[i]!) t.restLo[i] = t.restHi[i]!;
  };
  const closeLo = (i: number, v: number): void => {
    t.restLo[i] = Math.max(t.restLo[i]!, v);
    if (t.restHi[i]! < t.restLo[i]!) t.restHi[i] = t.restLo[i]!;
  };

  // the heaviest thing a twig ever carries is the glass ball hanging off it
  t.ballM.fill(0);
  for (const b of t.balls) {
    const grow = clamp((t.age - b.birth) / b.grow, 0, 1);
    if (grow > 0) t.ballM[b.seg] = (t.ballM[b.seg] ?? 0) + 1.6 * b.r * b.r * grow;
  }

  // 1. what each joint carries. every child is added after its parent, so walking the
  //    segments backwards visits the tips first and the loads fall into place downwards
  for (let i = n - 1; i >= 0; i--) {
    const s = segs[i]!;
    if (s.blocked) { t.load[i] = 0; t.mom[i] = 0; continue; }
    const p = s.parent;
    const bx = p >= 0 ? t.ex[p]! : 0;
    const prog = progOf(t, s);
    const mOwn = s.mass * prog * s.ext * s.ext; // longer, thicker wood weighs more
    const bm = t.ballM[i] ?? 0;
    let m = mOwn + bm;
    let mom = mOwn * ((bx + t.ex[i]!) / 2 - bx) + bm * (t.ex[i]! - bx);
    for (const c of t.kids[i]!) {
      m += t.load[c]!;
      mom += t.mom[c]! + t.load[c]! * (t.ex[i]! - bx);
    }
    t.load[i] = m;
    t.mom[i] = mom;
    // Hooke: a joint gives way in proportion to the moment on it and its own softness,
    // and it creeps into that shape over a second or two instead of snapping to it. a joint
    // leaning on a neighbour's wood cannot creep through it: the weight it carries stops at
    // the branch it rests against. without that, a touching pair pushes into each other and
    // is shoved back, frame after frame, and the whole crown shivers
    let target = clamp((t.g.flex * GRAV * mom) / t.stiff[i]!, -0.5, 0.5);
    target = clamp(target, t.restLo[i]!, t.restHi[i]!);
    t.bend[i] = t.bend[i]! + (target - t.bend[i]!) * Math.min(1, dt * 1.5);
  }

  // 2. wood grows, and a neighbour's wood stops it. this is checked every frame, against the
  //    shape of last frame, so canopies stop at the moment they touch instead of growing
  //    through each other between two re-mappings. it stops both ways a segment gets longer:
  //    the lengthening of old wood, and the first extension of new wood out of its parent.
  //    only the first of these used to be checked, so a branch that had started growing
  //    before a neighbour existed kept extending through the wood that neighbour grew since
  if (ownMark.length !== occ.length) ownMark = new Uint8Array(occ.length);
  for (const c of t.claims) ownMark[c] = 1;
  for (let i = 0; i < n; i++) {
    const s = segs[i]!;
    if (s.blocked || s.frozen) continue;
    endsOf(t, i);
    const sx = t.x + BX, sy = groundY + BY;
    if (sx < 4 || sx > W - 4 || sy < 4 || touchesOther(t.x + AX, groundY + AY, sx, sy)) {
      s.frozen = true;
      if (t.age < s.start + s.dur) s.hold = t.age; // still on its way out of the parent: it stops where it is
      continue;
    }
    if (s.ext >= EXT_MAX) {
      s.frozen = true;
      continue;
    }
    const ramp = clamp((t.age - (s.start + s.dur)) / (t.g.life * EXT_TIME), 0, 1);
    if (ramp <= 0) continue;
    s.ext = Math.min(1 + (EXT_MAX - 1) * ramp, EXT_MAX);
    if (s.ext >= EXT_MAX) s.frozen = true;
  }

  // 3. the shape that falls out of all this: parents first, because a child hangs off their end
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const s = segs[i]!;
    if (s.blocked) continue;
    const p = s.parent;
    const bx = p >= 0 ? t.ex[p]! : 0;
    const by = p >= 0 ? t.ey[p]! : 0;
    const L0 = Math.min(s.len * s.ext * progOf(t, s), s.cut);
    // the soil is solid, and the branch answers that by ending there: its tip rests on the
    // surface and the wood above it keeps hanging from that point. it used to turn and lie
    // along the ground instead, and the joint had to pick which way to lie — that choice
    // flipped a branch from lying left to lying right in one frame and shook everything
    // hanging off it, which is what looked like jitter
    const tip = (na: number): [number, number] => {
      const L = by + Math.sin(na) * L0 > 0 ? Math.max(0, -by / Math.sin(na)) : L0;
      return [bx + Math.cos(na) * L, by + Math.sin(na) * L];
    };
    let a = (p >= 0 ? t.ang[p]! : -Math.PI / 2) + s.rel + t.bend[i]!;
    let tp = tip(a);
    let ex = tp[0];
    let ey = tp[1];
    // wood leans on wood: if the bend has pushed this branch's tip into a neighbour's
    // claimed air, the joint gives way the other way until the tip is clear again —
    // the two trees end up resting against each other, never through each other
    if (touchesOther(t.x + bx, groundY + by, t.x + ex, groundY + ey)) {
      const b0 = t.bend[i] ?? 0;
      const away = b0 >= 0 ? -1 : 1;
      let found = null;
      let best = b0;
      let bestHits = Infinity;
      outer: for (let k = 0; k <= 50; k++) {
        for (const dir of [away, -away]) {
          const nb = clamp(b0 + dir * k * 0.02, -1, 1);
          const [nx, ny] = tip((p >= 0 ? t.ang[p]! : -Math.PI / 2) + s.rel + nb);
          const hits = overlapsOther(t.x + bx, groundY + by, t.x + nx, groundY + ny);
          if (hits < bestHits) {
            bestHits = hits;
            best = nb;
          }
          if (hits === 0) {
            found = nb;
            break outer;
          }
          if (k === 0) break; // the angle it is already at, tried once
        }
      }
      if (found !== null) {
        // the joint may not turn further into the neighbour; it is free to turn away.
        // this only closes the bound: the branch itself is never thrown to the clearing
        // angle. one thing moves the joint, the same slow creep that bends wood under
        // weight, and the bound is the limit it creeps up to. yanking it there and letting
        // the weight pull it back was the second drive, and two drives around a sensor that
        // is only read four times a second is what made a branch shiver in place
        if (away === -1) closeHi(i, found);
        else closeLo(i, found);
      } else {
        // no angle within reach frees this branch from its neighbour. it does not stay put
        // inside the other tree's wood: it creeps to the angle that presses least hard, so
        // wood that fell across wood climbs over it and clears instead of settling there
        s.frozen = true;
        if (away === -1) closeHi(i, best);
        else closeLo(i, best);
      }
      a = (p >= 0 ? t.ang[p]! : -Math.PI / 2) + s.rel + t.bend[i]!;
      tp = tip(a);
      ex = tp[0];
      ey = tp[1];
    } else {
      // the tip is clear of the neighbour again — but the joint is not let go at once. it is
      // released slowly, a quarter as fast as it was pulled back. released at once, the branch
      // slides off its neighbour, its own weight bends it back into the neighbour, the contact
      // pulls it off again: a branch leaning on another tree would shiver twice a second,
      // travelling a metre and going nowhere
      const relax = BEND_RATE * dt * 0.25;
      if (t.restHi[i]! < FREE) t.restHi[i] = Math.min(FREE, t.restHi[i]! + relax);
      if (t.restLo[i]! > -FREE) t.restLo[i] = Math.max(-FREE, t.restLo[i]! - relax);
    }
    // the soil stopped this branch: the wood it reached is all it will ever have. without
    // this a branch resting on the ground grows its full planned length back the moment its
    // angle lifts a little — wood that was never there suddenly appears, and it looks like a twitch
    if (by + Math.sin(a) * L0 > 0) {
      const c = Math.max(0, -by / Math.sin(a));
      if (c < s.cut) s.cut = c;
    }
    // wood that lies inside another tree's wood ends at that surface, the same way wood ends
    // at the soil. it walks back to the surface rather than snapping to it: the surface is
    // found on a grid, and a length that jumps to it in one frame is the twitch itself
    const f = firstTouchWood(t.x + bx, groundY + by, t.x + ex, groundY + ey, t.id + 1);
    if (f >= 0.1 && f < 0.92) {
      const c = Math.max(2, Math.hypot(ex - bx, ey - by) * f - CELL * 0.5);
      if (c < s.cut) s.cut = Math.max(c, s.cut - dt * 9);
    }
    t.ang[i] = a;
    t.ex[i] = ex;
    t.ey[i] = ey;
    x0 = Math.min(x0, bx, ex); y0 = Math.min(y0, by, ey);
    x1 = Math.max(x1, bx, ex); y1 = Math.max(y1, by, ey);
  }
  for (const c of t.claims) ownMark[c] = 0;
  if (isFinite(x0)) { t.bbox.x0 = x0; t.bbox.y0 = y0; t.bbox.x1 = x1; t.bbox.y1 = y1; }
}

// ---------- the world ----------

interface Seed { x: number; y: number; vx: number; vy: number; g: Genome; }
interface Flake { x: number; y: number; s: number; vx: number; vy: number; rot: number; vr: number; life: number; hue: number; sat: number; flame: boolean; }
interface Ash { x: number; y: number; vx: number; vy: number; }
interface FireSq { x: number; y: number; s: number; at: number; } // a quad of fire, and when the front reaches it

const trees: Tree[] = [];
let treeSeq = 0; // every tree gets a number; the sky grid remembers who owns each cell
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

// the grid above says where a plan meant to grow. this one says where wood actually is, and
// it is rebuilt every frame from the shape the last frame ended with. a branch may lean on a
// neighbour's planned air and turn away from it, but it is only cut back for wood that is
// really there — the plans reach much further than the trees do, and shortening for those
// leaves a clearing of stumps
const MIXED = 0xffff;
let wood = new Uint16Array(1);

function rebuildWood(): void {
  if (wood.length !== occ.length) wood = new Uint16Array(occ.length);
  else wood.fill(0);
  for (const t of trees) {
    if (t.burn >= 0) continue;
    const own = t.id + 1;
    for (let i = 0; i < t.segs.length; i++) {
      const s = t.segs[i]!;
      if (s.blocked) continue;
      const p = s.parent;
      const ax = p >= 0 ? t.ex[p]! : 0;
      const ay = p >= 0 ? t.ey[p]! : 0;
      const bx = t.ex[i]!, by = t.ey[i]!;
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
      for (let k = 0; k <= n; k++) {
        const c = cellAt(t.x + ax + (bx - ax) * (k / n), groundY + ay + (by - ay) * (k / n));
        if (c < 0) continue;
        const v = wood[c]!;
        if (v === 0) wood[c] = own;
        else if (v !== own) wood[c] = MIXED;
      }
    }
  }
}

// where a branch first meets another tree's wood, as a fraction of its own length: -1 if it
// never meets it. wood that lies inside a neighbour ends there
function firstTouchWood(ax: number, ay: number, bx: number, by: number, own: number): number {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 3)));
  for (let k = 1; k <= n; k++) {
    const f = k / n;
    const c = cellAt(ax + (bx - ax) * f, ay + (by - ay) * f);
    if (c < 0) continue;
    const v = wood[c]!;
    if (v !== 0 && v !== own) return f;
  }
  return -1;
}

// does this candidate segment, sampled along its length, touch wood that is not its own tree's?
function hitsNeighbour(treeX: number, s: Seg): boolean {
  const ax = treeX + s.x1, ay = groundY + s.y1, bx = treeX + s.x2, by = groundY + s.y2;
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
  for (let k = 1; k <= n; k++) {
    const i = cellAt(ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n));
    if (i >= 0 && occ[i]! > 0) return true;
  }
  return false;
}

// the same question for wood that already belongs to this tree: ownMark blanks out its own cells
let ownMark = new Uint8Array(1);

function touchesOther(ax: number, ay: number, bx: number, by: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
  for (let k = 1; k <= n; k++) {
    const i = cellAt(ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n));
    if (i >= 0 && occ[i]! > 0 && ownMark[i] === 0) return true;
  }
  return false;
}
// how much of a branch lies in a neighbour's air: 0 when it is clear. the joint that cannot
// get clear at all uses this to pick the angle that presses least hard on its neighbour
function overlapsOther(ax: number, ay: number, bx: number, by: number): number {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
  let hits = 0;
  for (let k = 1; k <= n; k++) {
    const i = cellAt(ax + (bx - ax) * (k / n), ay + (by - ay) * (k / n));
    if (i >= 0 && occ[i]! > 0 && ownMark[i] === 0) hits++;
  }
  return hits;
}

function claimSeg(t: Tree, i: number): void {
  // a branch holds the whole air it is heading for, not just the part it has grown into
  // so far: otherwise a seed planted beside a growing tree claims air the branch is about
  // to reach, and the two grow straight through each other
  endsOf(t, i);
  const p = t.segs[i]!.parent;
  const ax = p >= 0 ? t.ex[p]! : 0, ay = p >= 0 ? t.ey[p]! : 0;
  const a = t.ang[i]!, L = Math.min(t.segs[i]!.len * t.segs[i]!.ext, t.segs[i]!.cut);
  const bx = ax + Math.cos(a) * L, by = ay + Math.sin(a) * L;
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
  const me = t.id + 1;
  for (let k = 0; k <= n; k++) {
    const c = cellAt(t.x + ax + (bx - ax) * (k / n), groundY + ay + (by - ay) * (k / n));
    if (c < 0) continue;
    if (occ[c]! > 0) continue; // territory is first-come and keeps its owner: whoever reached a
    // cell of sky owns it for as long as their wood lies there, so a tree that later bends into
    // a neighbour's air is a trespasser, and trespassing stops it
    occ[c] = me;
    t.claims.push(c);
  }
}

function claimTree(t: Tree): void {
  t.claims.length = 0;
  for (let i = 0; i < t.segs.length; i++) if (!t.segs[i]!.blocked) claimSeg(t, i);
}

function releaseTree(t: Tree): void {
  const me = t.id + 1;
  for (const i of t.claims) if (occ[i] === me) occ[i] = 0;
  t.claims.length = 0;
}

// the sky each tree holds is re-read from where its wood actually is: it bends and lengthens,
// so the map of who owns what has to follow it. each tree lets go of its old cells and takes
// up the new ones in one turn, so a cell only ever changes hands when its owner vacates it
function remapSky(): void {
  for (const t of trees) {
    releaseTree(t);
    claimTree(t);
  }
}

reclaim = (): void => {
  resetOcc();
  for (const t of trees) claimTree(t);
};
resetOcc();

// a seed settles into the nearest gap rather than straight under a canopy
// where a seed that lands at x would actually put down its roots: the clearest of a number
// of spots nearby, best first. a seed does not refuse the ground it fell on, it looks around
function freeX(x: number): number[] {
  const cands: { x: number; score: number }[] = [];
  const seen = new Set<number>();
  for (let k = 0; k < 24; k++) {
    const cx = Math.round(clamp(x + (worldRng() - 0.5) * 240, 30, W - 30));
    if (seen.has(cx)) continue; // near the edge the candidates pile up on the same spot, and
    // a seed would then try the same ground twenty times instead of looking around
    seen.add(cx);
    let score = 0;
    // the trunk corridor right above the spot counts most: a seed whose trunk would rise
    // through a neighbour's crown is a seed already in the shade; the wider sky above counts less
    for (let y = groundY - 6; y > 6; y -= CELL) {
      const i = cellAt(cx, y);
      if (i >= 0 && occ[i]! > 0) score += y > groundY - 120 ? 6 : 1;
    }
    // and two trunks in the same column read as one tree: a seedling roots beside a trunk,
    // not through it
    for (const o of trees) if (Math.abs(cx - o.x) < 16) score += 40;
    cands.push({ x: cx, score });
  }
  cands.sort((a, b) => a.score - b.score);
  return cands.map((c) => c.x);
}

function plant(g: Genome, x: number): Tree {
  // crowded ground, or ground starved of ash, grows somewhat smaller trees — never a refused seed.
  // crowding is measured against the width of the clearing: a narrow window holds fewer trees
  // before canopies would meet, and past that everything simply grows smaller
  const cap = Math.max(5, W / 85);
  // first the clearest ground nearby, and only then a smaller plan: a seed that lands in a
  // crown will not put its trunk through it, but a seed that lands in a gap grows full size
  let px = clamp(x, 30, W - 30);
  let t: Tree | null = null;
  for (const cx of freeX(x).slice(0, 4)) {
    const fert = fertility[clamp(Math.floor(cx / BIN), 0, fertility.length - 1)] ?? 0;
    let scale = clamp((0.8 + 0.2 * fert) * Math.sqrt(cap / (cap + trees.length)), 0.4, 1);
    for (let k = 0; k < 4; k++) {
      const cand = buildTree(g, cx, scale);
      if (!cand.segs[0]!.blocked) {
        px = cx;
        t = cand;
        break;
      }
      scale *= 0.72; // in shade a seed grows smaller: shrink the plan until the trunk fits
    }
    if (t) break;
  }
  if (t === null) {
    // nowhere clear and no gap small enough: a seedling still sprouts, in whatever light is left
    px = clamp(freeX(x)[0]!, 30, W - 30);
    const fert = fertility[clamp(Math.floor(px / BIN), 0, fertility.length - 1)] ?? 0;
    const scale = clamp((0.8 + 0.2 * fert) * Math.sqrt(cap / (cap + trees.length)), 0.4, 1);
    t = buildTree(g, px, scale);
    t.segs[0]!.blocked = false;
  }
  physics(t, 0); // lay the plan out in the arrays first: claiming sky with every angle still
  // at zero would claim a horizontal ray, and neighbours planted in the next quarter second
  // would read that garbage and happily grow into the tree's crown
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
  for (let i = 0; i < t.segs.length; i++) {
    if (t.segs[i]!.blocked) continue;
    endsOf(t, i);
    const mx = (AX + BX) / 2, my = (AY + BY) / 2;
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
  for (let i = 0; i < t.segs.length; i++) {
    const s = t.segs[i]!;
    if (s.blocked) continue;
    endsOf(t, i);
    const len = Math.hypot(BX - AX, BY - AY);
    const steps = Math.max(1, Math.ceil(len / (cell / 2)));
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      const cx = clamp(Math.floor((AX + (BX - AX) * u - bx) / cell), 0, n - 1);
      const cy = clamp(Math.floor((AY + (BY - AY) * u - by) / cell), 0, n - 1);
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

// a bud leaves along the branch as that branch actually hangs — bent, lengthened — and then
// reaches for whichever of a few tries finds the most open sky
function keepGrowing(t: Tree, dt: number): void {
  if (t.g.extra === 0 || t.burn >= 0 || t.budded >= MAX_BUDS || t.tips.length === 0) return;
  if (worldRng() > 1.4 * t.g.extra * dt) return;
  const cands: number[] = [];
  for (const i of t.tips) {
    const s = t.segs[i]!;
    if (!s.frozen && t.age > s.start + s.dur * 2) cands.push(i);
  }
  if (cands.length === 0) return;
  const pi = cands[Math.floor(worldRng() * cands.length)]!;
  const p = t.segs[pi]!;
  endsOf(t, pi); // where that tip really is now, after all its joints have bent
  const base = t.ang[pi]!; // the branch's real direction, not the one the plan wrote
  const spread = ((t.g.angle * Math.PI) / 180) * 1.2;
  const len = Math.hypot(BX - AX, BY - AY) * (0.75 + worldRng() * 0.55);
  if (len < 1) return; // the tip this bud hangs off has no wood of its own: nothing to grow from

  for (const i of t.claims) ownMark[i] = 1;
  let bestDir = 0;
  let bestScore = -Infinity;
  for (let k = 0; k < 3; k++) {
    const dir = base + gauss(worldRng) * spread - 0.3; // a lean toward the light
    const sx = t.x + BX + Math.cos(dir) * len, sy = groundY + BY + Math.sin(dir) * len;
    if (sx < 6 || sx > W - 6 || sy < 6 || BY + Math.sin(dir) * len > 0) continue; // out of the sky, or into the ground
    let open = 0;
    let blocked = false;
    const n = Math.max(1, Math.ceil(len / (CELL / 2)));
    for (let j = 1; j <= n; j++) {
      const c = cellAt(t.x + BX + Math.cos(dir) * len * (j / n), groundY + BY + Math.sin(dir) * len * (j / n));
      if (c < 0) continue;
      if (occ[c]! > 0 && ownMark[c] === 0) { blocked = true; break; }
      open += occ[c]! === 0 ? 1 : 0;
    }
    if (blocked) continue; // that air belongs to someone else
    const score = open + 1.5 * -Math.sin(dir); // open sky, and up
    if (score > bestScore) { bestScore = score; bestDir = dir; }
  }
  for (const i of t.claims) ownMark[i] = 0;
  if (bestScore === -Infinity) return; // nowhere to go: the tendril stops here

  const s: Seg = {
    x1: BX, y1: BY, x2: BX + Math.cos(bestDir) * len, y2: BY + Math.sin(bestDir) * len,
    depth: p.depth, parent: pi, blocked: false, start: t.age, dur: len / t.g.rate,
    tip: true, tint: Math.floor(worldRng() * 5), rel: bestDir - base, len, mass: 0, ext: 1, frozen: false, hold: Infinity,
    cut: len * EXT_MAX,
  };
  s.mass = len * ((t.maxDepth - s.depth + 1) * (len / 9) + 0.5);
  const i = t.segs.length;
  t.segs.push(s);
  t.kids.push([]);
  t.kids[pi]!.push(i);
  (t.byDepth[s.depth] ??= []).push(i);
  t.bend.push(0);
  t.load.push(0);
  t.mom.push(0);
  t.ballM.push(0);
  t.ex.push(BX);
  t.ey.push(BY);
  t.ang.push(base);
  t.restLo.push(-FREE);
  t.restHi.push(FREE);
  t.stiff.push(Math.pow((t.maxDepth - s.depth + 1) * (len / 9) + 0.5, 4) / Math.max(1, len));
  t.tips.push(i);
  claimSeg(t, i);
  t.budded++;
}

// ---------- input ----------

// a ball hangs at the end of the twig that carries it — which bends, so the ball swings with it
function ballPos(t: Tree, b: Ball): [number, number] {
  if (b.seg >= t.segs.length) return [t.x + b.x, groundY + b.y];
  endsOf(t, b.seg);
  return [t.x + BX, groundY + BY];
}

function ballAt(t: Tree, mx: number, my: number): Ball | null {
  if (t.burn >= 0 || isDead(t)) return null; // no picking from dead or burning trees
  for (const b of t.balls) {
    if (t.age < b.birth + b.grow * 0.5) continue; // only grown balls can be knocked off
    const [x, y] = ballPos(t, b);
    const dx = x - mx, dy = y - my;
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
    for (let j = 0; j < t.segs.length; j++) {
      const s = t.segs[j]!;
      if (s.blocked || t.age < s.start) continue;
      endsOf(t, j);
      const ax = t.x + AX, ay = groundY + AY;
      const bx = t.x + BX, by = groundY + BY;
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const u = l2 > 0 ? clamp(((mx - ax) * dx + (my - ay) * dy) / l2, 0, 1) : 0;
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
      const [bx, by] = ballPos(t, b);
      for (let i = 0; i < n; i++) {
        seeds.push({
          x: bx, y: by,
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
    let ext = 0;
    for (const i of group) ext += t.segs[i]!.ext;
    ext /= group.length;
    // line weight is the branch's own thickness: a tree shrunk to fit the sky is still wood,
    // and wood that has lengthened for years is wood that has thickened with it
    ctx!.lineWidth = Math.max(
      1,
      Math.max(1.1, (t.maxDepth - d + 1) * 0.7 * (t.g.len / 9) * (1 + 0.5 * (ext - 1))) *
        Math.min(1.5, Math.max(0.55, Math.sqrt(t.fit))),
    );
    // one path per shade, so the canopy is mottled twig by twig without a stroke per twig
    for (let tint = 0; tint < 5; tint++) {
      const hue = dead ? 215 : t.g.hue + (tint - 2) * 9 + d * 1.5;
      const light = (dead ? 16 : 34 + d * 3 - age * 14) + (dead ? 0 : (tint - 2) * 3);
      ctx!.strokeStyle = `hsl(${hue} ${dead ? 8 : sat}% ${light}%)`;
      ctx!.beginPath();
      for (const i of group) {
        const s = t.segs[i]!;
        if (s.blocked || s.tint !== tint) continue; // stopped by a neighbour: this one never grew
        if (progOf(t, s) <= 0) continue;
        endsOf(t, i); // bent by the weight above it, lengthened by its own years
        ctx!.moveTo(t.x + AX, groundY + AY);
        ctx!.lineTo(t.x + BX, groundY + BY);
      }
      ctx!.stroke();
    }
  }
  if (dead) return;
  for (const b of t.balls) {
    const grow = clamp((t.age - b.birth) / b.grow, 0, 1); // the ball swells slowly
    if (grow <= 0) continue;
    const r = b.r * grow;
    const [x, y] = ballPos(t, b);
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
let lastMap = 0;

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

  // before anything moves: where every tree's wood really lies this frame, so a branch that
  // ends up inside a neighbour knows the surface it has to stop at
  rebuildWood();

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
    physics(t, dt); // weight bends the wood, the wood lengthens, the shape is what gets drawn
    // a ripe ball sheds a seed now and then — the clearing feeds itself, clicks only speed it up
    if (t.burn < 0 && !isDead(t)) {
      for (const b of t.balls) {
        if (t.age < b.birth + b.grow) continue;
        if (worldRng() < 0.03 * dt) {
          const [bx, by] = ballPos(t, b);
          seeds.push({
            x: bx, y: by,
            vx: gauss(worldRng) * 70, vy: -20 - worldRng() * 40,
            g: mutate(t.g, 1 + Math.floor(worldRng() * 999)),
          });
        }
      }
    }
    drawTree(t);
  }

  // who owns which sky is not fixed at planting: wood bends, lengthens and burns away,
  // so the map is re-read a few times a second and crowding is re-applied to it
  if (now - lastMap > 250) {
    lastMap = now;
    remapSky();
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
      // fire is always firey: white-hot while young, then gold, then a dying red — never a leaf colour
      const lf = clamp(f.life, 0, 1);
      const flicker = 1 + 0.22 * Math.sin(now / 60 + f.x * 0.7);
      ctx!.globalAlpha = clamp(lf * 2.2, 0, 1);
      ctx!.fillStyle = `hsl(${8 + 32 * lf} ${100 - 30 * lf}% ${(56 + 22 * lf) * flicker}%)`;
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

// the state, for the headless checks: only with ?debug, and nothing on the page reads it
if (new URLSearchParams(location.search).has('debug')) {
  const w = window as unknown as Record<string, unknown>;
  w.__world = {
    trees, seeds, ash, flakes, fertility, occ,
    get cols() { return occCols; }, get rows() { return occRows; }, get CELL() { return CELL; },
    get groundY() { return groundY; }, get W() { return W; }, get H() { return H; },
  };
}
