// Answers page: the hand cursor and the grab indicator, drawn as white pixel
// glitches in the same style as the blocks over the eyes (pixel-eyes.js).
//
// - Each tracked hand is a small patch of white pixel blocks: a solid core,
//   flickering edge cells, and squares popping in and out around it. It
//   shrinks to a tighter cluster when the hand closes.
// - When a hand aims at an answer, the glitch spreads across the answer's
//   box from where the hand came in, with a ragged, flickering front, until
//   it covers it, spilling a little past its edges. It recedes when the hand
//   moves away or closes without grabbing.
//
// hands.js tells this module where the hands are and which answers they're
// aiming at; this draws them on the #hand-glitch canvas every frame.

const CELL = 6;                 // cursor pixel size, in px
const CURSOR_RADIUS = 3.5;      // cursor patch size, in cells (open hand)
const CLOSED_RADIUS = 2;        // ...and with the hand closed
const COVER_MS = 450;           // the glitch covers an aimed-at answer in this long
const RECEDE_MS = 180;          // and leaves it this fast
const FLICKER_MS = 70;          // edge cells and popping squares change this often

// People who ask their system for less motion get still patches, and
// answers covered at once.
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.getElementById('hand-glitch');
const ctx = canvas.getContext('2d');
let width = 0;
let height = 0;

function resize() {
  const ratio = window.devicePixelRatio || 1;
  width = window.innerWidth;
  height = window.innerHeight;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}
resize();
window.addEventListener('resize', resize);

// A repeatable random number in [0, 1) for a set of whole numbers.
function hash(...numbers) {
  let h = 2166136261;
  for (const n of numbers) h = Math.imul(h ^ (Math.round(n) | 0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// ---- What hands.js reports ----

let hands = [];               // [{ x, y, closed }] in window pixels
const covers = new Map();     // answer element -> { from, since, releasedAt, releasedProgress }

function coverProgress(cover, now) {
  if (REDUCED_MOTION) return cover.releasedAt === null ? 1 : 0;
  if (cover.releasedAt === null) return Math.min(1, (now - cover.since) / COVER_MS);
  return Math.max(0, cover.releasedProgress - (now - cover.releasedAt) / RECEDE_MS);
}

// Called by hands.js after each hand check. `targets` maps each answer a
// hand is aiming at to where that hand came in ({ x, y }).
export function updateHandGlitch(handList, targets) {
  const now = performance.now();
  hands = handList;
  for (const [answer, from] of targets) {
    const cover = covers.get(answer);
    if (!cover) {
      covers.set(answer, { from, since: now, releasedAt: null, releasedProgress: 0 });
    } else if (cover.releasedAt !== null) {
      // Aimed at again while receding: carry on from how far it had got.
      const progress = coverProgress(cover, now);
      cover.since = now - progress * COVER_MS;
      cover.releasedAt = null;
    }
  }
  for (const [answer, cover] of covers) {
    if (!targets.has(answer) && cover.releasedAt === null) {
      cover.releasedProgress = coverProgress(cover, now);
      cover.releasedAt = now;
    }
  }
}

// ---- Drawing ----

// White squares popping in and out within `spread` px of (x, y), changing
// every FLICKER_MS.
function poppingSquares(x, y, spread, count, cell, seed, step) {
  for (let k = 0; k < count; k++) {
    const a = hash(seed, step, k, 1) * Math.PI * 2;
    const d = Math.sqrt(hash(seed, step, k, 2)) * spread;
    const size = cell * (1 + Math.floor(hash(seed, step, k, 3) * 3));
    ctx.fillRect(Math.round(x + Math.cos(a) * d - size / 2), Math.round(y + Math.sin(a) * d - size / 2), size, size);
  }
}

function drawCursor(hand, index, step) {
  const radius = hand.closed ? CLOSED_RADIUS : CURSOR_RADIUS;
  const reach = Math.ceil(radius);
  // Snap to the pixel grid, so it reads as pixels.
  const x0 = Math.round(hand.x / CELL) * CELL;
  const y0 = Math.round(hand.y / CELL) * CELL;
  for (let gy = -reach; gy <= reach; gy++) {
    for (let gx = -reach; gx <= reach; gx++) {
      const r = Math.hypot(gx, gy) / radius;
      if (r > 1) continue;
      if (r > 0.6 && !REDUCED_MOTION && hash(index, gx, gy, step) < 0.35) continue; // flickering edge
      ctx.fillRect(x0 + (gx - 0.5) * CELL, y0 + (gy - 0.5) * CELL, CELL + 0.5, CELL + 0.5);
    }
  }
  if (!REDUCED_MOTION) poppingSquares(hand.x, hand.y, radius * CELL * 2.2, hand.closed ? 2 : 5, CELL, 100 + index, step);
}

function drawCover(answer, cover, progress, step) {
  const box = answer.getBoundingClientRect();
  const cell = Math.max(5, Math.round(box.height / 5));
  const pad = cell; // the glitch spills a little past the box
  const left = box.left - pad;
  const top = box.top - pad;
  const columns = Math.ceil((box.width + pad * 2) / cell);
  const rows = Math.ceil((box.height + pad * 2) / cell);
  // How far the glitch has to spread to cover everything from where it started.
  const far = Math.max(
    ...[[left, top], [left + columns * cell, top], [left, top + rows * cell], [left + columns * cell, top + rows * cell]]
      .map(([x, y]) => Math.hypot(x - cover.from.x, y - cover.from.y))
  ) || 1;

  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < columns; gx++) {
      const x = left + gx * cell;
      const y = top + gy * cell;
      const inside = x + cell > box.left && x < box.right && y + cell > box.top && y < box.bottom;
      // Each cell is reached when the spreading front gets to it, a little
      // raggedly; cells just behind the front flicker.
      const reachedAt = (Math.hypot(x + cell / 2 - cover.from.x, y + cell / 2 - cover.from.y) / far) * 0.85
        + hash(gx, gy, 7) * 0.15;
      if (reachedAt > progress) continue;
      const nearFront = progress - reachedAt < 0.12 && progress < 1;
      if (!REDUCED_MOTION && (nearFront || !inside) && hash(gx, gy, step) < (inside ? 0.4 : 0.6)) continue;
      ctx.fillRect(x, y, cell + 0.5, cell + 0.5);
    }
  }
  if (!REDUCED_MOTION && progress > 0.3) {
    poppingSquares(box.left + box.width / 2, box.top + box.height / 2, Math.max(box.width, box.height) * 0.75,
      Math.round(6 * progress), cell, 200 + Math.round(box.left), step);
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'white';
  const step = Math.floor(now / FLICKER_MS);

  for (const [answer, cover] of covers) {
    const progress = coverProgress(cover, now);
    if (!answer.isConnected || (cover.releasedAt !== null && progress <= 0)) {
      covers.delete(answer);
      continue;
    }
    if (progress > 0) drawCover(answer, cover, progress, step);
  }
  hands.forEach((hand, i) => drawCursor(hand, i, step));
}
requestAnimationFrame(frame);
