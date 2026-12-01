// Answers page: the "pixel eyes" face filter.
//
// Both eyes are hidden under white pixel blocks: a solid blocky patch that
// always covers the eye (its edge cells flicker), with white squares of
// random sizes popping in and out around it, clustered on the eye. Squares
// sit on a pixel grid that moves with each eye.

// Each eye's outline, as MediaPipe face mesh landmark numbers, and its two
// corners (for its width).
const EYES = [
  { outline: [263, 249, 390, 373, 374, 380, 381, 382, 362, 466, 388, 387, 386, 385, 384, 398], corners: [362, 263] },
  { outline: [33, 7, 163, 144, 145, 153, 154, 155, 133, 246, 161, 160, 159, 158, 157, 173], corners: [33, 133] }
];

// Sizes are in eye widths (corner to corner).
const CELL = 1 / 7;                    // one pixel of the grid
const COVER_W = 0.75;                  // half the width of the solid patch
const COVER_H = 0.5;                   // half its height (tall enough for a wide-open eye)
const SOLID_CORE = 0.85;               // inside this much of the patch, cells never flicker (covers the eye even with the head tilted)
const SPREAD_X = 0.55;                 // how far popping squares stray from the eye's centre
const SPREAD_Y = 0.35;
const SIZES = [1, 1, 1, 1, 2, 2, 2, 3, 3, 4, 5, 6, 8]; // square sizes in cells (up to about 1 eye width): small ones more often

const SQUARES_PER_SECOND = 90;         // per eye
const LIFE_MS = [40, 420];             // how long a square stays
const MAX_SQUARES = 70;                // per eye
const FLICKER_MS = 70;                 // edge cells of the patch change this often

// People who ask their system for less motion get the solid patches only.
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const randomBetween = (min, max) => min + Math.random() * (max - min);
// Bell-curve random numbers, so squares cluster on the eye.
const randomNormal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

let eyes = null;              // [{ x, y, size }] in camera picture pixels
const squares = [[], []];     // per eye: { gx, gy, cells, until } in grid cells from the eye's centre
const spawnDebt = [0, 0];
let lastDrawAt = null;

// Called with each new set of face landmarks.
export function updateEyes(landmarks, width, height) {
  eyes = EYES.map(({ outline, corners }) => {
    let x = 0;
    let y = 0;
    for (const i of outline) {
      x += landmarks[i].x * width;
      y += landmarks[i].y * height;
    }
    const [a, b] = corners;
    const size = Math.hypot((landmarks[a].x - landmarks[b].x) * width, (landmarks[a].y - landmarks[b].y) * height);
    return { x: x / outline.length, y: y / outline.length, size };
  });
}

// Whether an edge cell of the patch is showing right now (changes every
// FLICKER_MS, the same for every frame in between).
function edgeCellOn(eyeIndex, gx, gy, step) {
  let h = Math.imul(step ^ (gx * 73856093) ^ (gy * 19349663) ^ (eyeIndex * 83492791), 2654435761);
  h ^= h >>> 15;
  return (h >>> 0) % 100 < 70;
}

function spawnSquares(i, now, elapsed) {
  const list = squares[i];
  for (let k = list.length - 1; k >= 0; k--) {
    if (now >= list[k].until) list.splice(k, 1);
  }
  spawnDebt[i] += (SQUARES_PER_SECOND * elapsed) / 1000;
  while (spawnDebt[i] >= 1) {
    spawnDebt[i] -= 1;
    if (list.length >= MAX_SQUARES) continue;
    list.push({
      gx: Math.round((randomNormal() * SPREAD_X) / CELL),
      gy: Math.round((randomNormal() * SPREAD_Y) / CELL),
      cells: SIZES[Math.floor(Math.random() * SIZES.length)],
      until: now + randomBetween(...LIFE_MS)
    });
  }
}

// Draws the white blocks over both eyes onto ctx. `opacity` lets them fade
// out when the face is lost.
export function drawPixelEyes(ctx, now, opacity = 1) {
  const elapsed = lastDrawAt === null ? 0 : Math.min(100, now - lastDrawAt);
  lastDrawAt = now;
  if (!eyes || opacity <= 0) return;

  const step = Math.floor(now / FLICKER_MS);
  ctx.save();
  ctx.globalAlpha = Math.min(1, opacity);
  ctx.fillStyle = 'white';

  eyes.forEach((eye, i) => {
    const cell = Math.max(2, eye.size * CELL);
    const fill = (gx, gy, cells = 1) => {
      // +0.5 px so neighbouring cells meet without hairline gaps.
      ctx.fillRect(eye.x + (gx - 0.5) * cell, eye.y + (gy - 0.5) * cell, cells * cell + 0.5, cells * cell + 0.5);
    };

    // 1. The solid patch: every grid cell inside an oval around the eye.
    const rx = COVER_W / CELL;
    const ry = COVER_H / CELL;
    for (let gy = -Math.ceil(ry); gy <= Math.ceil(ry); gy++) {
      for (let gx = -Math.ceil(rx); gx <= Math.ceil(rx); gx++) {
        const r = Math.hypot(gx / rx, gy / ry);
        if (r > 1) continue;
        if (r > SOLID_CORE && !REDUCED_MOTION && !edgeCellOn(i, gx, gy, step)) continue;
        fill(gx, gy);
      }
    }

    // 2. Squares of random sizes popping in and out around it.
    if (REDUCED_MOTION) return;
    spawnSquares(i, now, elapsed);
    for (const square of squares[i]) {
      const half = Math.floor(square.cells / 2);
      fill(square.gx - half, square.gy - half, square.cells);
    }
  });

  ctx.restore();
}
