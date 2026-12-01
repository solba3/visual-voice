// Answers page: the "glitch" face filter.
//
// The tracked face is shown with its colours pulled apart (red one way,
// cyan the other), wobbling a little, with random bursts where the face
// slices and jumps. Now and then a white camcorder frame (#viewfinder in
// answers.html) with a red REC dot and "Do you trust me?" glitches in around
// the face, follows it for 2 seconds, and then glitches away.

// The outline of the face, as MediaPipe face mesh landmark numbers.
const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
  378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const CHEEK_RIGHT = 234;
const CHEEK_LEFT = 454;

// Sizes are in face widths.
const SPLIT = 0.04;           // usual colour split
const BURST_SPLIT = 0.1;      // colour split during a burst
const OVAL_GROW = 1.08;       // the glitched area reaches a bit past the face outline
const PADDING = 0.25;         // room around the face for the shifted colours
const FEATHER = 0.04;         // soft edge of the glitched area

const BURST_GAP_MS = [1200, 4000];      // time between bursts
const BURST_LENGTH_MS = [120, 450];     // how long a burst lasts
const STEP_MS = 60;                     // bursts change this often

const FIRST_FRAME_MS = [3000, 8000];    // first camera frame, after switching to this filter
const FRAME_GAP_MS = [6000, 15000];     // time between camera frames
const FRAME_SHOW_MS = 2000;             // how long the camera frame stays
const FRAME_GLITCH_MS = 350;            // glitching in and out of the camera frame
// Room between the face and the camera frame, in face widths.
const FRAME_PAD_SIDE = 0.45;
const FRAME_PAD_TOP = 0.55;             // more on top, for REC and the text
const FRAME_PAD_BOTTOM = 0.25;
const FRAME_SMOOTH_MS = 50;             // smooths out small jumps in tracking

// People who ask their system for less motion get a steady colour split:
// no bursts, and the camera frame appears and disappears without flicker.
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const randomBetween = (min, max) => min + Math.random() * (max - min);

// ---- Where the face is ----

let face = null; // { outline, box, size, seenAt } in canvas pixels

export function updateFace(landmarks, width, height, now) {
  const points = FACE_OVAL.map((i) => ({ x: landmarks[i].x * width, y: landmarks[i].y * height }));
  const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  const outline = points.map((p) => ({ x: cx + (p.x - cx) * OVAL_GROW, y: cy + (p.y - cy) * OVAL_GROW }));

  const size = Math.hypot(
    (landmarks[CHEEK_LEFT].x - landmarks[CHEEK_RIGHT].x) * width,
    (landmarks[CHEEK_LEFT].y - landmarks[CHEEK_RIGHT].y) * height
  );
  const pad = size * PADDING;
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const left = Math.max(0, Math.floor(Math.min(...xs) - pad));
  const top = Math.max(0, Math.floor(Math.min(...ys) - pad));
  const right = Math.min(width, Math.ceil(Math.max(...xs) + pad));
  const bottom = Math.min(height, Math.ceil(Math.max(...ys) + pad));

  face = { outline, box: { x: left, y: top, w: right - left, h: bottom - top }, size, seenAt: now };
}

// ---- Bursts ----

const burst = { until: 0, next: performance.now() + randomBetween(...BURST_GAP_MS) };
let lastStep = -1;
let roll = null; // random values for the current step

function bursting(now) {
  if (REDUCED_MOTION) return false;
  if (now >= burst.until && now >= burst.next) {
    burst.until = now + randomBetween(...BURST_LENGTH_MS);
    burst.next = burst.until + randomBetween(...BURST_GAP_MS);
  }
  // Glitching into or out of the camera frame counts as a burst too.
  return now < burst.until || viewfinder.state === 'in' || viewfinder.state === 'out';
}

function rollStep(now) {
  const step = Math.floor(now / STEP_MS);
  if (step === lastStep) return;
  lastStep = step;
  const slices = [];
  let y = 0;
  while (y < 1) {
    const h = randomBetween(0.04, 0.18);
    slices.push({ y, h, shift: Math.random() < 0.5 ? 0 : randomBetween(-0.18, 0.18) });
    y += h;
  }
  roll = {
    splitScale: randomBetween(0.6, 1.4),
    redDrop: randomBetween(-0.03, 0.03),
    cyanDrop: randomBetween(-0.03, 0.03),
    slices
  };
}

// ---- Drawing the face ----

const canvases = {};
function canvas(name, w, h) {
  let c = canvases[name];
  if (!c) c = canvases[name] = document.createElement('canvas');
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return c;
}

// One colour channel of the face area: 'rgb(255, 0, 0)' keeps only the red.
function channel(name, source, box, color) {
  const c = canvas(name, box.w, box.h);
  const ctx = c.getContext('2d');
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, box.w, box.h);
  ctx.globalCompositeOperation = 'source-over';
  return c;
}

// Draws the glitched face from `source` (the camera picture) onto ctx.
export function drawGlitchFace(ctx, source, now) {
  updateViewfinder(now);
  placeFrame(ctx.canvas, now);
  if (!face || now - face.seenAt > 300) return; // no face right now
  const { box, size } = face;
  if (box.w < 8 || box.h < 8) return;

  rollStep(now);
  const strong = bursting(now);
  const wobble = REDUCED_MOTION ? 0 : Math.sin(now / 300) * 0.3;
  const split = size * (strong ? BURST_SPLIT * roll.splitScale : SPLIT * (1 + wobble));

  // Red and cyan copies, pulled apart and added back together.
  const red = channel('red', source, box, 'rgb(255, 0, 0)');
  const cyan = channel('cyan', source, box, 'rgb(0, 255, 255)');
  const mixed = canvas('mixed', box.w, box.h);
  const mixedCtx = mixed.getContext('2d');
  mixedCtx.clearRect(0, 0, box.w, box.h);
  mixedCtx.drawImage(red, -split, strong ? roll.redDrop * size : 0);
  mixedCtx.globalCompositeOperation = 'lighter';
  mixedCtx.drawImage(cyan, split, strong ? roll.cyanDrop * size : 0);
  mixedCtx.globalCompositeOperation = 'source-over';

  // During a burst, horizontal slices of the face jump sideways.
  let result = mixed;
  if (strong) {
    const sliced = canvas('sliced', box.w, box.h);
    const slicedCtx = sliced.getContext('2d');
    slicedCtx.clearRect(0, 0, box.w, box.h);
    for (const slice of roll.slices) {
      const y = Math.round(slice.y * box.h);
      const h = Math.max(1, Math.round(slice.h * box.h));
      slicedCtx.drawImage(mixed, 0, y, box.w, h, slice.shift * size, y, box.w, h);
    }
    result = sliced;
  }

  // Keep only the face area, with a soft edge.
  const shape = canvas('shape', box.w, box.h);
  const shapeCtx = shape.getContext('2d');
  shapeCtx.clearRect(0, 0, box.w, box.h);
  shapeCtx.filter = `blur(${Math.max(1, size * FEATHER)}px)`;
  shapeCtx.beginPath();
  face.outline.forEach((p, i) => {
    const x = p.x - box.x;
    const y = p.y - box.y;
    if (i) shapeCtx.lineTo(x, y);
    else shapeCtx.moveTo(x, y);
  });
  shapeCtx.closePath();
  shapeCtx.fill();
  shapeCtx.filter = 'none';

  const resultCtx = result.getContext('2d');
  resultCtx.globalCompositeOperation = 'destination-in';
  resultCtx.drawImage(shape, 0, 0);
  resultCtx.globalCompositeOperation = 'source-over';

  ctx.drawImage(result, box.x, box.y);
}

// ---- The camera frame ----

const frameElement = document.getElementById('viewfinder');
const viewfinder = { state: 'off', until: Infinity, step: -1 };

// Puts the camera frame around the face. The face is known in camera
// picture pixels; the picture is shown mirrored and scaled to cover the
// window, so this converts it to window pixels.
let frameBox = null; // smoothed { left, top, width, height } in window pixels
let framePlacedAt = 0;

function placeFrame(canvas, now) {
  if (frameElement.hidden) return;
  const tracking = face && now - face.seenAt < 300;
  frameElement.style.visibility = tracking ? '' : 'hidden'; // no face: no frame
  if (!tracking) return;

  const shown = canvas.getBoundingClientRect();
  const scale = Math.max(shown.width / canvas.width, shown.height / canvas.height);
  const cropX = (canvas.width * scale - shown.width) / 2;
  const cropY = (canvas.height * scale - shown.height) / 2;
  const toWindowX = (x) => shown.right - (x * scale - cropX); // mirrored
  const toWindowY = (y) => shown.top + y * scale - cropY;

  const xs = face.outline.map((p) => p.x);
  const ys = face.outline.map((p) => p.y);
  const size = face.size;
  // Mirroring swaps the face's left and right edges.
  const left = toWindowX(Math.max(...xs) + size * FRAME_PAD_SIDE);
  const right = toWindowX(Math.min(...xs) - size * FRAME_PAD_SIDE);
  const top = toWindowY(Math.min(...ys) - size * FRAME_PAD_TOP);
  const bottom = toWindowY(Math.max(...ys) + size * FRAME_PAD_BOTTOM);

  // Keep the whole frame inside the window, so its text is never cut off.
  const margin = 8;
  const width = Math.min(right - left, window.innerWidth - margin * 2);
  const height = Math.min(bottom - top, window.innerHeight - margin * 2);
  const target = {
    left: Math.min(Math.max(left, margin), window.innerWidth - margin - width),
    top: Math.min(Math.max(top, margin), window.innerHeight - margin - height),
    width,
    height
  };

  if (!frameBox || now - framePlacedAt > 500) {
    frameBox = target;
  } else {
    const t = 1 - Math.exp(-(now - framePlacedAt) / FRAME_SMOOTH_MS);
    for (const key of Object.keys(target)) frameBox[key] += (target[key] - frameBox[key]) * t;
  }
  framePlacedAt = now;

  const style = frameElement.style;
  style.left = `${frameBox.left}px`;
  style.top = `${frameBox.top}px`;
  style.width = `${frameBox.width}px`;
  style.height = `${frameBox.height}px`;
  // Text and corners scale with the frame, so they fit across its top.
  style.setProperty('--frame-size', `${Math.min(40, Math.max(11, frameBox.width * 0.055))}px`);
}

function setFrame(visible, glitching = false, dx = 0, dy = 0) {
  frameElement.hidden = !visible;
  frameElement.classList.toggle('glitching', glitching);
  frameElement.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
}

// Called when this filter is switched on or off.
export function setGlitchFaceActive(active) {
  viewfinder.state = 'off';
  viewfinder.until = active ? performance.now() + randomBetween(...FIRST_FRAME_MS) : Infinity;
  setFrame(false);
}

function updateViewfinder(now) {
  if (now < viewfinder.until) {
    // Glitching in or out: flickers and jumps around.
    const glitching = viewfinder.state === 'in' || viewfinder.state === 'out';
    const step = Math.floor(now / STEP_MS);
    if (glitching && step !== viewfinder.step) {
      viewfinder.step = step;
      setFrame(Math.random() < 0.6, true, randomBetween(-12, 12), randomBetween(-4, 4));
    }
    return;
  }

  const glitchMs = REDUCED_MOTION ? 0 : FRAME_GLITCH_MS;
  switch (viewfinder.state) {
    case 'off':
      viewfinder.state = 'in';
      viewfinder.until = now + glitchMs;
      break;
    case 'in':
      viewfinder.state = 'on';
      viewfinder.until = now + FRAME_SHOW_MS;
      setFrame(true);
      break;
    case 'on':
      viewfinder.state = 'out';
      viewfinder.until = now + glitchMs;
      break;
    case 'out':
      viewfinder.state = 'off';
      viewfinder.until = now + randomBetween(...FRAME_GAP_MS);
      setFrame(false);
      break;
  }
}
