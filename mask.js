// Answers page: the sketchy smiley mask and its random glitches.
//
// The mask is a rigid, slightly curved plate placed in 3D in front of the
// face. It turns and tilts with the head but doesn't stretch with the face,
// like a real mask would. It's drawn in white with wobbly black lines that
// are re-drawn a few times a second, like a hand-drawn animation.
//
// All sizes below are in "mask units": 1 unit = the width of the face.

// ---- Shape and look ----

const MASK_W = 0.68;      // half the mask's width
const MASK_H = 0.86;      // half the mask's height
const MASK_LIFT = 0.06;   // moves the mask up a little, to cover the forehead
const BULGE = 0.32;       // how far the middle of the mask curves out
const RIM = 0.11;         // thickness of the mask's edge, seen when the head turns
const LINE = 0.014;       // pen width
const WOBBLE = 0.006;     // how shaky the pen is
const BOIL_MS = 120;      // how often the lines are re-drawn
const SMOOTH_MS = 40;     // smooths out small jumps in face tracking

// ---- Glitches: random, on their own timer ----

const GLITCH_GAP_MS = [1500, 6000];    // time between glitches
const GLITCH_LENGTH_MS = [150, 700];   // how long one lasts
const GLITCH_STEP_MS = 60;             // glitches change this often while active
const GLITCH_KINDS = ['slices', 'split', 'face', 'jump', 'scribble', 'bars'];

// Landmark numbers in MediaPipe's face mesh.
const CHEEK_RIGHT = 234; // the person's right cheek (left side of the camera picture)
const CHEEK_LEFT = 454;
const FOREHEAD = 10;
const CHIN = 152;

const TAU = Math.PI * 2;

// People who ask their system for less motion get a still drawing: no
// glitches, and lines that don't wobble.
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Small 3D vector helpers ----

const add = (p, q) => ({ x: p.x + q.x, y: p.y + q.y, z: p.z + q.z });
const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y, z: p.z - q.z });
const mul = (p, s) => ({ x: p.x * s, y: p.y * s, z: p.z * s });
const dot = (p, q) => p.x * q.x + p.y * q.y + p.z * q.z;
const cross = (p, q) => ({
  x: p.y * q.z - p.z * q.y,
  y: p.z * q.x - p.x * q.z,
  z: p.x * q.y - p.y * q.x
});
const length = (p) => Math.sqrt(dot(p, p));
const normalize = (p) => mul(p, 1 / (length(p) || 1));
const mix = (p, q, t) => add(p, mul(sub(q, p), t));

// ---- Repeatable random numbers ----
// The same seed gives the same numbers, so a line keeps its wobble until the
// next re-draw instead of flickering every frame.

function seedFrom(...numbers) {
  let h = 2166136261;
  for (const n of numbers) h = Math.imul(h ^ (n | 0), 16777619);
  return h >>> 0;
}

function randomGenerator(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randomBetween = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// ---- Head position and direction ----

let pose = null;       // smoothed { center, right, up, size } in canvas pixels
let lastPoseAt = 0;

// Called with each new set of face landmarks.
export function updatePose(landmarks, width, height, now) {
  // Landmarks are 0..1 across the picture; depth (z) uses the same scale as x.
  const point = (i) => ({
    x: landmarks[i].x * width,
    y: landmarks[i].y * height,
    z: landmarks[i].z * width
  });
  const cheekRight = point(CHEEK_RIGHT);
  const cheekLeft = point(CHEEK_LEFT);
  const forehead = point(FOREHEAD);
  const chin = point(CHIN);

  const right = sub(cheekLeft, cheekRight);
  const target = {
    center: mul(add(add(cheekRight, cheekLeft), add(forehead, chin)), 0.25),
    right,
    up: sub(forehead, chin),
    size: length(right)
  };

  if (!pose || now - lastPoseAt > 500) {
    pose = target; // first sighting, or the face was lost for a while
  } else {
    const t = 1 - Math.exp(-(now - lastPoseAt) / SMOOTH_MS);
    pose = {
      center: mix(pose.center, target.center, t),
      right: mix(pose.right, target.right, t),
      up: mix(pose.up, target.up, t),
      size: pose.size + (target.size - pose.size) * t
    };
  }
  lastPoseAt = now;
}

// Turns the pose into three directions at right angles: right, up and
// forward (out of the face, towards the camera).
function axesFor(p) {
  const r = normalize(p.right);
  const u = normalize(sub(p.up, mul(r, dot(p.up, r))));
  return { r, u, f: cross(r, u) };
}

// ---- The mask's surface ----

// How far the curved front of the mask sticks out at (a, b).
function surfaceDepth(a, b) {
  const d = 1 - (a / MASK_W) ** 2 - (b / MASK_H) ** 2;
  return BULGE * Math.max(0, d);
}

// The mask's outline: an egg shape that narrows towards the chin.
function outline(scale = 1, steps = 56) {
  const points = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * TAU;
    const narrow = 1 - 0.18 * Math.max(0, -Math.sin(t));
    points.push([MASK_W * scale * Math.cos(t) * narrow, MASK_H * scale * Math.sin(t)]);
  }
  return points;
}

const arc = (cx, cy, rx, ry, from, to, steps = 18) => {
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps;
    points.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return points;
};

const lineBetween = (a1, b1, a2, b2, steps = 8) => {
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    points.push([a1 + (a2 - a1) * t, b1 + (b2 - b1) * t]);
  }
  return points;
};

// ---- Faces: the normal smile, and the ones that flash up during glitches ----

const EYE_A = 0.22;
const EYE_B = 0.2;
const MOUTH_B = -0.26;

const EYES = {
  oval: (pen) => {
    for (const side of [-1, 1]) {
      const eye = arc(side * EYE_A, EYE_B, 0.065, 0.1, 0, TAU, 20);
      pen.fill(eye, 'black');
      pen.line(eye, { closed: true });
    }
  },
  cross: (pen) => {
    for (const side of [-1, 1]) {
      const a = side * EYE_A;
      pen.line(lineBetween(a - 0.07, EYE_B + 0.08, a + 0.07, EYE_B - 0.08));
      pen.line(lineBetween(a - 0.07, EYE_B - 0.08, a + 0.07, EYE_B + 0.08));
    }
  },
  shut: (pen) => {
    for (const side of [-1, 1]) {
      pen.line(arc(side * EYE_A, EYE_B - 0.03, 0.075, 0.06, 0.15 * Math.PI, 0.85 * Math.PI));
    }
  },
  spiral: (pen) => {
    for (const side of [-1, 1]) {
      const points = [];
      for (let i = 0; i <= 40; i++) {
        const t = (i / 40) * 3 * TAU;
        const r = 0.008 + (0.075 * i) / 40;
        points.push([side * EYE_A + r * Math.cos(side * t), EYE_B + r * Math.sin(side * t)]);
      }
      pen.line(points, { width: 0.8 });
    }
  }
};

const MOUTHS = {
  smile: (pen) => {
    const points = [];
    for (let i = 0; i <= 20; i++) {
      const a = -0.34 + (0.68 * i) / 20;
      points.push([a, MOUTH_B + 0.08 - 0.18 * (1 - (a / 0.34) ** 2)]);
    }
    pen.line(points, { width: 1.2 });
    // little dimples at the ends
    pen.line(lineBetween(-0.38, MOUTH_B + 0.12, -0.31, MOUTH_B + 0.04, 4));
    pen.line(lineBetween(0.38, MOUTH_B + 0.12, 0.31, MOUTH_B + 0.04, 4));
  },
  flat: (pen) => {
    pen.line(lineBetween(-0.26, MOUTH_B, 0.26, MOUTH_B), { width: 1.2 });
  },
  zigzag: (pen) => {
    const points = [];
    for (let i = 0; i <= 8; i++) points.push([-0.3 + 0.075 * i, MOUTH_B + (i % 2 ? 0.05 : -0.05)]);
    pen.line(points, { width: 1.1 });
  },
  open: (pen) => {
    const mouth = arc(0, MOUTH_B - 0.03, 0.12, 0.1, 0, TAU, 20);
    pen.fill(mouth, 'black');
    pen.line(mouth, { closed: true });
  },
  frown: (pen) => {
    const points = [];
    for (let i = 0; i <= 16; i++) {
      const a = -0.28 + (0.56 * i) / 16;
      points.push([a, MOUTH_B - 0.12 + 0.14 * (1 - (a / 0.28) ** 2)]);
    }
    pen.line(points, { width: 1.2 });
  }
};

function drawBlush(pen) {
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const a = side * (0.36 + i * 0.045);
      pen.line(lineBetween(a - 0.02, -0.08, a + 0.025, 0.0, 3), { width: 0.6 });
    }
  }
}

// ---- Glitch timing ----

const glitch = {
  active: false,
  until: 0,
  next: performance.now() + randomBetween(...GLITCH_GAP_MS),
  kinds: new Set(),
  eyes: 'oval',
  mouth: 'smile',
  seed: 0
};

function updateGlitch(now) {
  if (REDUCED_MOTION) return;
  if (glitch.active && now >= glitch.until) {
    glitch.active = false;
    glitch.next = now + randomBetween(...GLITCH_GAP_MS);
  }
  if (!glitch.active && now >= glitch.next) {
    glitch.active = true;
    glitch.until = now + randomBetween(...GLITCH_LENGTH_MS);
    glitch.seed = Math.floor(Math.random() * 1e9);
    // One to three kinds of glitch at once.
    glitch.kinds = new Set();
    const count = 1 + Math.floor(Math.random() * 3);
    while (glitch.kinds.size < count) glitch.kinds.add(pick(GLITCH_KINDS));
    // A different face to flash up, if this glitch changes the face.
    do {
      glitch.eyes = pick(Object.keys(EYES));
      glitch.mouth = pick(Object.keys(MOUTHS));
    } while (glitch.eyes === 'oval' && glitch.mouth === 'smile');
  }
}

const glitching = (kind) => glitch.active && glitch.kinds.has(kind);

// Random numbers that change every glitch step, then hold still in between.
function glitchRandom(now, salt) {
  return randomGenerator(seedFrom(glitch.seed, Math.floor(now / GLITCH_STEP_MS), salt));
}

// ---- Drawing ----

let layer = null;   // the mask is drawn here first, so glitches can cut it up
let tintRed = null;
let tintCyan = null;

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function ensureLayers(width, height) {
  if (layer && layer.width === width && layer.height === height) return;
  layer = makeCanvas(width, height);
  tintRed = makeCanvas(width, height);
  tintCyan = makeCanvas(width, height);
}

// Where the mask sits this frame: the tracked pose, nudged around during a
// "jump" glitch.
function viewFor(now) {
  let { r, u, f } = axesFor(pose);
  let center = pose.center;
  if (glitching('jump')) {
    const random = glitchRandom(now, 1);
    const turn = (random() - 0.5) * 0.3;
    [r, u] = [
      add(mul(r, Math.cos(turn)), mul(u, Math.sin(turn))),
      sub(mul(u, Math.cos(turn)), mul(r, Math.sin(turn)))
    ];
    center = add(center, add(mul(r, (random() - 0.5) * 0.12 * pose.size),
                             mul(u, (random() - 0.5) * 0.08 * pose.size)));
  }
  return { center, r, u, f, size: pose.size };
}

// Mask units -> canvas pixels. Depth tilts the point with the head, which is
// what makes the flat drawing look like a 3D object.
function project(view, a, b, c) {
  const s = view.size;
  const b2 = b + MASK_LIFT;
  return {
    x: view.center.x + s * (a * view.r.x + b2 * view.u.x + c * view.f.x),
    y: view.center.y + s * (a * view.r.y + b2 * view.u.y + c * view.f.y)
  };
}

// A "pen" that draws onto the mask's surface with a shaky hand.
function makePen(ctx, view, now) {
  const scribble = glitching('scribble');
  const boil = REDUCED_MOTION ? 0 : Math.floor(now / (scribble ? 40 : BOIL_MS));
  const shake = WOBBLE * (scribble ? 5 : 1);
  let strokeId = 0;

  function trace(points2d, closed) {
    ctx.beginPath();
    ctx.moveTo(points2d[0].x, points2d[0].y);
    for (let i = 1; i < points2d.length - 1; i++) {
      const mid = { x: (points2d[i].x + points2d[i + 1].x) / 2, y: (points2d[i].y + points2d[i + 1].y) / 2 };
      ctx.quadraticCurveTo(points2d[i].x, points2d[i].y, mid.x, mid.y);
    }
    const last = points2d[points2d.length - 1];
    ctx.lineTo(last.x, last.y);
    if (closed) ctx.closePath();
  }

  return {
    // A wobbly line, drawn twice like a quick sketch.
    line(points, { closed = false, width = 1, depth = null } = {}) {
      const id = strokeId++;
      const path = closed ? [...points, points[0], points[1]] : points;
      for (let pass = 0; pass < 2; pass++) {
        const random = randomGenerator(seedFrom(boil, id, pass));
        const phaseA = random() * TAU;
        const phaseB = random() * TAU;
        const waveA = 1 + random() * 2.5;
        const waveB = 1 + random() * 2.5;
        const shiftA = (random() - 0.5) * shake * 2;
        const shiftB = (random() - 0.5) * shake * 2;
        const projected = path.map(([a, b], i) => {
          const t = i / (path.length - 1);
          const a2 = a + shiftA + shake * Math.sin(waveA * t * TAU + phaseA);
          const b2 = b + shiftB + shake * Math.sin(waveB * t * TAU + phaseB);
          const c = depth === null ? surfaceDepth(a2, b2) + 0.003 : depth;
          return project(view, a2, b2, c);
        });
        ctx.lineWidth = view.size * LINE * width * (pass ? 0.55 : 1) * (0.85 + random() * 0.3);
        ctx.globalAlpha = pass ? 0.8 : 1;
        trace(projected, false);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
    // A solid shape, without wobble, so it covers exactly what it should.
    fill(points, color, depth = null) {
      const projected = points.map(([a, b]) =>
        project(view, a, b, depth === null ? surfaceDepth(a, b) + 0.002 : depth));
      ctx.fillStyle = color;
      trace(projected, true);
      ctx.fill();
      return projected;
    }
  };
}

function paintMask(ctx, view, now) {
  const pen = makePen(ctx, view, now);
  ctx.strokeStyle = 'black';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. The back edge of the mask, with hatching. Only the strip that shows
  //    past the front (when the head turns) stays visible.
  const back = outline(0.97);
  const backShape = pen.fill(back, 'white', -RIM);
  ctx.save();
  clipTo(ctx, backShape);
  for (let k = -14; k <= 14; k++) {
    const a = k * 0.07;
    pen.line(lineBetween(a - 0.5, -1, a + 0.5, 1, 6), { width: 0.45, depth: -RIM });
  }
  ctx.restore();
  pen.line(back, { closed: true, depth: -RIM });

  // 2. The curved front of the mask.
  const front = outline(1);
  const frontShape = pen.fill(front, 'white', 0);
  pen.line(front, { closed: true, depth: 0, width: 1.1 });

  // Pencil shading on the side of the mask that turns away from the camera.
  // The further the head turns, the wider the shaded strip.
  const turnedAway = view.r.z; // > 0: the mask's right side is further away
  const shade = Math.min(1, Math.abs(turnedAway) * 2.5);
  if (shade > 0.08) {
    const side = Math.sign(turnedAway);
    ctx.save();
    clipTo(ctx, frontShape);
    const reach = MASK_W * (0.15 + 0.45 * shade);
    for (let a = MASK_W; a > MASK_W - reach; a -= 0.032) {
      const fade = 1 - (MASK_W - a) / reach; // lighter towards the middle
      pen.line(lineBetween(side * a, -MASK_H, side * (a - 0.12), MASK_H, 10), { width: 0.15 + 0.35 * fade });
    }
    ctx.restore();
  }

  // 3. The face drawn on it.
  const changeFace = glitching('face');
  EYES[changeFace ? glitch.eyes : 'oval'](pen);
  MOUTHS[changeFace ? glitch.mouth : 'smile'](pen);
  drawBlush(pen);

  // 4. Glitch: inverted bars across the mask.
  if (glitching('bars')) {
    const random = glitchRandom(now, 2);
    const box = boundsOf(frontShape);
    ctx.save();
    clipTo(ctx, frontShape);
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = 'white';
    const bars = 2 + Math.floor(random() * 4);
    for (let i = 0; i < bars; i++) {
      const y = box.top + random() * box.height;
      ctx.fillRect(box.left, y, box.width, box.height * (0.02 + random() * 0.08));
    }
    ctx.restore();
  }
  return frontShape;
}

function clipTo(ctx, shape) {
  ctx.beginPath();
  shape.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.clip();
}

function boundsOf(points) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

function tinted(target, source, color) {
  const ctx = target.getContext('2d');
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.globalCompositeOperation = 'source-over';
  return target;
}

// Draws the mask onto ctx. `opacity` lets it fade out when the face is lost.
export function drawMask(ctx, now, opacity = 1) {
  if (!pose || opacity <= 0) return;
  updateGlitch(now);

  const { width, height } = ctx.canvas;
  ensureLayers(width, height);
  const layerCtx = layer.getContext('2d');
  layerCtx.clearRect(0, 0, width, height);
  const shape = paintMask(layerCtx, viewFor(now), now);

  ctx.save();
  ctx.globalAlpha = opacity;

  // Glitch: red and cyan copies pulled apart, like a broken screen.
  if (glitching('split')) {
    const random = glitchRandom(now, 3);
    const gap = pose.size * (0.02 + random() * 0.05);
    ctx.globalAlpha = opacity * 0.85;
    ctx.drawImage(tinted(tintRed, layer, 'rgb(255, 0, 90)'), -gap, 0);
    ctx.drawImage(tinted(tintCyan, layer, 'rgb(0, 230, 255)'), gap, 0);
    ctx.globalAlpha = opacity;
  }

  ctx.drawImage(layer, 0, 0);

  // Glitch: horizontal slices of the mask shifted sideways. (The whole mask
  // is drawn underneath, so the gaps never uncover the face.)
  if (glitching('slices')) {
    const random = glitchRandom(now, 4);
    const box = boundsOf(shape);
    let y = Math.max(0, box.top - pose.size * 0.2);
    const bottom = Math.min(height, box.top + box.height + pose.size * 0.2);
    while (y < bottom) {
      const h = Math.min(bottom - y, Math.max(2, pose.size * (0.03 + random() * 0.15)));
      const shift = (random() - 0.5) * pose.size * 0.35;
      if (random() < 0.5) ctx.drawImage(layer, 0, y, width, h, shift, y, width, h);
      y += h;
    }
  }
  ctx.restore();
}
