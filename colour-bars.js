// Eye page: SMPTE colour-bar glitches.
//
// The glitch colours are the seven colours of SMPTE colour bars (the TV test
// pattern): white, yellow, cyan, green, magenta, red and blue. Besides
// colour splits on text, this draws colour-bar clusters on a canvas over the
// page: patches of thin stacked bars and pixel blocks, often on a black
// backing, with long thin streaks trailing out sideways. They pop up briefly
// around the screen, and in bursts over the eye.

export const SMPTE = ['#ffffff', '#ffff00', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#0000ff'];
const SMPTE_COLOURED = SMPTE.slice(1); // without white, for things drawn on the white page

const GAP_MS = [150, 700];      // a new cluster appears this often...
const LIFE_MS = [80, 380];      // ...and lasts this long
const MAX_CLUSTERS = 8;
const STEP_MS = 60;             // clusters flicker this often

const between = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// `n` different colours, in random order. Without white unless `withWhite`.
export function pickColours(n, withWhite = false) {
  const pool = [...(withWhite ? SMPTE : SMPTE_COLOURED)];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}

// A text-shadow that splits text into two or three SMPTE-coloured copies,
// `d` px apart, sometimes a little up or down too.
export function colourSplit(d) {
  const [a, b, c] = pickColours(3);
  const dy = Math.random() < 0.3 ? between(-1, 1) * d * 0.35 : 0;
  let shadow = `${-d}px ${dy}px ${a}d9, ${d}px ${-dy}px ${b}d9`;
  if (Math.random() < 0.5) shadow += `, ${d * 2}px 0 ${c}b3`;
  return shadow;
}

// ---- Colour-bar clusters ----

let canvas = null;
let ctx = null;
let clusters = [];
let nextAt = 0;
let W = 0;
let H = 0;

function resize() {
  const ratio = window.devicePixelRatio || 1;
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

export function startColourBars(element) {
  canvas = element;
  ctx = canvas.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
  nextAt = performance.now() + between(...GAP_MS);
}

// The bars of a cluster: rows of thin lines made of pixel blocks, each row
// mostly one or two colours, plus streaks trailing off to one side.
function makeBars(width, height) {
  const rows = [];
  for (let y = 0; y < height;) {
    const h = Math.round(between(2, 8));
    const main = pick(SMPTE);
    const other = pick(SMPTE);
    const blocks = [];
    for (let x = between(-width * 0.1, width * 0.2); x < width;) {
      const w = between(6, 44);
      if (Math.random() < 0.8) blocks.push({ x, w, colour: Math.random() < 0.75 ? main : other });
      x += w + (Math.random() < 0.6 ? 0 : between(2, 24));
    }
    rows.push({ y, h, blocks });
    y += h + (Math.random() < 0.5 ? 0 : Math.round(between(1, 5)));
  }
  const side = Math.random() < 0.5 ? -1 : 1;
  const streaks = Array.from({ length: Math.round(between(2, 7)) }, () => ({
    y: between(0, height),
    h: between(1, 3),
    length: between(60, 420),
    side: Math.random() < 0.7 ? side : -side,
    colour: pick(SMPTE)
  }));
  return { rows, streaks };
}

function makeCluster(cx, cy, size, now) {
  const width = between(80, 360) * size;
  const height = between(24, 120) * size;
  return {
    x: cx - width / 2,
    y: cy - height / 2,
    width,
    height,
    backed: Math.random() < 0.65, // on a black patch, like a broken screen
    flickers: Math.random() < 0.5,
    until: now + between(...LIFE_MS),
    step: Math.floor(now / STEP_MS),
    shift: 0,
    ...makeBars(width, height)
  };
}

// A burst of `count` clusters around (x, y), within `spread` px.
export function burstColourBars(x, y, spread, count) {
  if (!ctx) return;
  const now = performance.now();
  for (let i = 0; i < count && clusters.length < MAX_CLUSTERS + 4; i++) {
    clusters.push(makeCluster(x + between(-1, 1) * spread, y + between(-1, 1) * spread * 0.5, between(0.8, 1.6), now));
  }
}

function drawCluster(c) {
  const left = c.x + c.shift;
  if (c.backed) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.fillRect(left - 6, c.y - 4, c.width + 12, c.height + 8);
  }
  for (const row of c.rows) {
    for (const block of row.blocks) {
      // A soft copy behind each block, for a little glow.
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = block.colour;
      ctx.fillRect(left + block.x - 2, c.y + row.y - 1, block.w + 4, row.h + 2);
      ctx.globalAlpha = 1;
      ctx.fillRect(left + block.x, c.y + row.y, block.w, row.h);
    }
  }
  for (const s of c.streaks) {
    const startX = s.side < 0 ? left : left + c.width;
    const endX = startX + s.side * s.length;
    const fade = ctx.createLinearGradient(startX, 0, endX, 0);
    fade.addColorStop(0, s.colour);
    fade.addColorStop(1, `${s.colour}00`);
    ctx.fillStyle = fade;
    ctx.fillRect(Math.min(startX, endX), c.y + s.y, s.length, s.h);
  }
}

// Called every animation frame.
export function drawColourBars(now) {
  if (!ctx) return;
  if (now >= nextAt) {
    if (clusters.length < MAX_CLUSTERS) clusters.push(makeCluster(between(0, W), between(0, H), between(0.7, 1.4), now));
    nextAt = now + between(...GAP_MS);
  }
  clusters = clusters.filter((c) => now < c.until);

  ctx.clearRect(0, 0, W, H);
  for (const c of clusters) {
    const step = Math.floor(now / STEP_MS);
    if (c.flickers && step !== c.step) {
      // New colours and a jump sideways, like a bad signal.
      c.step = step;
      c.shift = between(-1, 1) * 30;
      Object.assign(c, makeBars(c.width, c.height));
    }
    drawCluster(c);
  }
}
