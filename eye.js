// Eye page: an eye opens over "DO YOU TRUST ME?" repeated in rows and
// columns across the page, with the page glitching hard all the while. The
// answer grabbed on the Answers page (grab-transition.js) is scrawled in
// white in the eye's solid black pupil, warped to fill it.
//
// The eye is the animation in images/eye-animation-final.png (an animated PNG,
// played frame by frame by eye-frames.js). While its pupil is a see-through
// hole, the black pupil with the answer shows through it; while its pupil
// is red, the camera shows inside the red, following the person's face
// (eye-camera.js), with the red laid over it as a filter. If that file is
// missing, a hand-drawn eye is drawn instead. 3 seconds after the eye is
// fully open, the page glitches back to the share page (or, in the
// projector window, to the Answers page).
//
// Needs storage.js loaded first (for loadAnswers).

import { glitchOut } from './glitch-out.js';
import { isProjector } from './projector-screen.js';
import { openAnimation, findPupil } from './eye-frames.js';
import { startEyeCamera, drawFace } from './eye-camera.js';
import { colourSplit, pickColours, startColourBars, drawColourBars, burstColourBars } from './colour-bars.js';

const ANIMATION_URL = 'images/eye-animation-final.png'; // the Answers page downloads it in advance
const LOAD_TIMEOUT_MS = 10000; // if the animation takes longer to load, draw the eye instead
const WORDS_IN_RED_PUPIL = false; // set to true to also scrawl the answer in white over the camera in the red pupil
const RED_BLEND = 'overlay';     // how the red is laid over the camera

const GLITCH_IN_MS = 500;   // the page arrives glitching, then settles
const STEP_MS = 60;         // glitches change this often
const BOIL_MS = 120;        // how often the hand-drawn lines and the scrawl are re-drawn
const BACK_AFTER_MS = 3000; // once fully open, the eye stays this long before going back
// The hand-drawn eye opens in two steps: a crack, a pause, then slowly all the way.
const CRACK_MS = 900;
const PAUSE_MS = 600;
const OPEN_MS = 3000;
const CRACK = 0.12;         // how open the crack is

const TAU = Math.PI * 2;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (min, max) => min + Math.random() * (max - min);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- The grabbed answer ----

function grabbedAnswer() {
  try {
    const text = sessionStorage.getItem('grabbedAnswer');
    if (text) return text;
  } catch {
    // storage blocked: use the newest saved answer instead
  }
  const answers = loadAnswers();
  return answers.length ? answers[answers.length - 1].text : 'your secrets';
}
const answer = grabbedAnswer().replace(/\s+/g, ' ').trim() || 'your secrets';

const canvas = document.getElementById('eye');
canvas.setAttribute('aria-label', `An eye slowly opening, with your answer written in its pupil: ${answer}`);

// ---- "DO YOU TRUST ME?" across the whole page ----
// Rows of the phrase, each repeated past both sides of the window so the
// columns line up and fill it; whatever doesn't fit is cut off at the edges.
// The phrases start hidden and appear line by line, down each column, while
// the eye opens (see "Appearing line by line" below).

const linesBox = document.getElementById('trust-lines');

function fillLines() {
  linesBox.textContent = '';
  const addRow = () => {
    const row = document.createElement('div');
    row.className = 'trust-row';
    linesBox.appendChild(row);
    return row;
  };
  const addPhrase = (row) => {
    const phrase = document.createElement('p');
    phrase.className = 'trust-line waiting';
    phrase.textContent = 'DO YOU TRUST ME?';
    row.appendChild(phrase);
    return phrase;
  };

  // Measure one phrase, then work out how many fit.
  const firstRow = addRow();
  const size = addPhrase(firstRow).getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(firstRow).columnGap) || 0;
  // An odd number per row, so one column sits in the middle.
  const perRow = 2 * Math.ceil(window.innerWidth / (size.width + gap) / 2) + 1;
  const rows = Math.ceil(window.innerHeight / (size.height || 40)) + 1;

  for (let i = 1; i < perRow; i++) addPhrase(firstRow);
  for (let r = 1; r < rows; r++) linesBox.appendChild(firstRow.cloneNode(true));
  stepReveal(); // show the phrases that are already due
}

// ---- Appearing line by line ----
// While the eye opens, the rows appear from top to bottom. Each column runs
// a little ahead or behind the others, so the columns fill line by line on
// their own. The last row appears as the eye finishes opening.

const COLUMN_STAGGER = 0.12;           // columns start up to this share of the opening apart
const reveal = { start: null, duration: 0, columnDelays: [], done: false, timer: null };

function stepReveal() {
  const waiting = linesBox.querySelectorAll('.trust-line.waiting');
  if (reduceMotion || reveal.done) {
    waiting.forEach((el) => el.classList.remove('waiting'));
    return;
  }
  if (reveal.start === null) return;
  const elapsed = performance.now() - reveal.start;
  const rows = linesBox.children;
  for (let r = 0; r < rows.length; r++) {
    const phrases = rows[r].children;
    for (let c = 0; c < phrases.length; c++) {
      if (!phrases[c].classList.contains('waiting')) continue;
      reveal.columnDelays[c] ??= Math.random() * COLUMN_STAGGER;
      const dueAt = (reveal.columnDelays[c] + (r / rows.length) * (1 - COLUMN_STAGGER)) * reveal.duration;
      if (elapsed >= dueAt) phrases[c].classList.remove('waiting');
    }
  }
  if (!linesBox.querySelector('.trust-line.waiting')) {
    reveal.done = true;
    clearInterval(reveal.timer);
  }
}

// Starts the rows appearing, spread over `durationMs` (how long the eye takes to open).
function startReveal(durationMs) {
  reveal.start = performance.now();
  reveal.duration = durationMs;
  reveal.timer = setInterval(stepReveal, 40);
  stepReveal();
}

// ---- Repeatable random numbers ----
// The same seed gives the same numbers, so a line keeps its wobble until
// the next re-draw instead of flickering every frame.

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

// ---- Canvases ----
// The eye is drawn on its own layer first (eyeLayer), so glitch bursts can
// slice it up and split its colours when it's copied onto the page.

const screenCtx = canvas.getContext('2d');
const makeLayer = () => {
  const layer = document.createElement('canvas');
  return { canvas: layer, ctx: layer.getContext('2d') };
};
const eyeLayer = makeLayer();
const pupilLayer = makeLayer();
const tintA = makeLayer(); // coloured copies of the eye for glitch bursts
const tintB = makeLayer();
let ctx = eyeLayer.ctx; // all eye drawing goes here
let W = 0;              // canvas size in CSS pixels
let H = 0;
let ratio = 1;

let anim = null;        // the eye-opening animation, once loaded (eye-frames.js)
let frameImage = null;  // its current frame
let pupil = null;       // where the pupil hole is in that frame

function sizeCanvases() {
  if (anim) {
    // The animation covers the window, scaled to fit (it keeps its shape).
    W = window.innerWidth;
    H = window.innerHeight;
  } else {
    W = Math.min(window.innerWidth * 0.85, 680);
    H = W * 0.62;
  }
  ratio = window.devicePixelRatio || 1;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  for (const target of [canvas, eyeLayer.canvas, pupilLayer.canvas, tintA.canvas, tintB.canvas]) {
    target.width = Math.round(W * ratio);
    target.height = Math.round(H * ratio);
  }
  for (const c of [screenCtx, eyeLayer.ctx, pupilLayer.ctx]) c.setTransform(ratio, 0, 0, ratio, 0, 0);
  pupilText.key = null; // redraw the scrawl at the new size
}

// ---- The answer scrawled in the pupil ----
// Drawn as lines of white handwriting across a circle: each line is
// squeezed or stretched to the circle's width at that height, and lines are
// taller in the middle, like writing on a ball.

const pupilText = { canvas: document.createElement('canvas'), key: null };

function scrawl(radius, boil) {
  const key = `${radius}|${boil}|${ratio}`;
  if (pupilText.key === key) return pupilText.canvas;
  pupilText.key = key;

  const size = Math.ceil(radius * 2 * ratio);
  const c = pupilText.canvas;
  c.width = c.height = size;
  const p = c.getContext('2d');
  p.setTransform(ratio, 0, 0, ratio, 0, 0);
  p.clearRect(0, 0, radius * 2, radius * 2);
  p.save();
  p.beginPath();
  p.arc(radius, radius, radius * 0.97, 0, TAU);
  p.clip();
  p.fillStyle = 'white';
  p.strokeStyle = 'white';
  p.textBaseline = 'middle';

  const random = randomGenerator(seedFrom(boil, 7));
  const lineCount = 7;
  const letters = Array.from(`${answer} `);
  let next = 0;
  for (let i = 0; i < lineCount; i++) {
    const top = -Math.PI / 2 + (i / lineCount) * Math.PI;
    const bottom = -Math.PI / 2 + ((i + 1) / lineCount) * Math.PI;
    const y1 = radius + radius * Math.sin(top);
    const y2 = radius + radius * Math.sin(bottom);
    const height = y2 - y1;
    const middle = (top + bottom) / 2;
    const chord = 2 * radius * Math.cos(middle) * 1.08;
    const fontSize = height * 0.95;
    p.font = `${fontSize}px "Bradley Hand", "Segoe Print", "Comic Sans MS", cursive`;

    // Enough letters to fill the line at a natural width, then squeeze it.
    const count = Math.max(3, Math.round((chord / fontSize) * 1.7));
    const line = Array.from({ length: count }, () => letters[next++ % letters.length]);
    const widths = line.map((ch) => p.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0) || 1;

    p.save();
    p.translate(radius - chord / 2, (y1 + y2) / 2);
    p.scale(chord / total, 1);
    let x = 0;
    line.forEach((ch, k) => {
      p.save();
      p.translate(x + widths[k] / 2, (random() - 0.5) * height * 0.25);
      p.rotate((random() - 0.5) * 0.45);
      p.fillText(ch, -widths[k] / 2, 0);
      p.lineWidth = Math.max(0.6, radius * 0.006);
      p.strokeText(ch, -widths[k] / 2 + (random() - 0.5) * 1.5, (random() - 0.5) * 1.5); // scrawled twice
      p.restore();
      x += widths[k];
    });
    p.restore();
  }
  p.restore();
  return c;
}

// ---- The animated eye ----

function drawAnimatedEye(boil) {
  if (!frameImage) return;
  const scale = Math.min(W / anim.width, H / anim.height);
  const width = anim.width * scale;
  const height = anim.height * scale;
  const left = (W - width) / 2;
  const top = (H - height) / 2;

  const p = pupilLayer.ctx;
  const r = pupil ? Math.round(pupil.radius * scale) : 0;
  const x = pupil ? left + pupil.x * scale : 0;
  const y = pupil ? top + pupil.y * scale : 0;
  const cutToPupil = () => {
    p.globalCompositeOperation = 'destination-in';
    p.drawImage(pupil.mask, left, top, width, height);
    p.globalCompositeOperation = 'source-over';
  };

  // A see-through pupil: the black pupil with the answer goes behind the
  // frame, cut to the hole.
  if (pupil?.kind === 'hole') {
    p.clearRect(0, 0, W, H);
    p.fillStyle = 'black';
    p.fillRect(x - r, y - r, r * 2, r * 2);
    p.drawImage(scrawl(r, Math.floor(boil / 2)), x - r, y - r, r * 2, r * 2);
    cutToPupil();
    ctx.drawImage(pupilLayer.canvas, 0, 0, W, H);
  }

  ctx.drawImage(frameImage, left, top, width, height);

  // A red pupil: the camera, following the face, with the frame's red laid
  // over it, cut to the red, on top of the frame. Without a camera, the red
  // shows as drawn.
  if (pupil?.kind === 'red') {
    p.clearRect(0, 0, W, H);
    if (drawFace(p, x - r, y - r, r * 2)) {
      p.globalCompositeOperation = RED_BLEND;
      p.drawImage(frameImage, left, top, width, height);
      p.globalCompositeOperation = 'source-over';
      if (WORDS_IN_RED_PUPIL) p.drawImage(scrawl(r, Math.floor(boil / 2)), x - r, y - r, r * 2, r * 2);
      cutToPupil();
      ctx.drawImage(pupilLayer.canvas, 0, 0, W, H);
    }
  }
}

function showFrame(image) {
  if (frameImage) frameImage.close();
  frameImage = image;
  pupil = findPupil(image, anim.width, anim.height);
}

// Plays the animation once, holds its last frame, then goes back.
async function playAnimation() {
  await sleep(reduceMotion ? 0 : GLITCH_IN_MS);
  startReveal(anim.totalMs);
  const first = reduceMotion ? anim.frameCount - 1 : 0; // less motion: just the open eye
  for (let i = first; i < anim.frameCount; i++) {
    const startedAt = performance.now();
    const { image, durationMs } = await anim.frame(i);
    showFrame(image);
    if (i < anim.frameCount - 1) await sleep(Math.max(0, durationMs - (performance.now() - startedAt)));
  }
  goBack(BACK_AFTER_MS);
}

// ---- The hand-drawn eye (when there's no animation file) ----

function makePen(boil) {
  let strokeId = 0;
  const shake = W * 0.004;

  function trace(points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length - 1; i++) {
      const mid = { x: (points[i].x + points[i + 1].x) / 2, y: (points[i].y + points[i + 1].y) / 2 };
      ctx.quadraticCurveTo(points[i].x, points[i].y, mid.x, mid.y);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  }

  return {
    // A wobbly line, drawn twice like a quick sketch.
    line(points, { closed = false, width = 1 } = {}) {
      const id = strokeId++;
      const path = closed ? [...points, points[0], points[1]] : points;
      for (let pass = 0; pass < 2; pass++) {
        const random = randomGenerator(seedFrom(boil, id, pass));
        const phaseX = random() * TAU;
        const phaseY = random() * TAU;
        const waveX = 1 + random() * 2.5;
        const waveY = 1 + random() * 2.5;
        const shiftX = (random() - 0.5) * shake * 2;
        const shiftY = (random() - 0.5) * shake * 2;
        const wobbly = path.map(({ x, y }, i) => {
          const t = i / (path.length - 1);
          return {
            x: x + shiftX + shake * Math.sin(waveX * t * TAU + phaseX),
            y: y + shiftY + shake * Math.sin(waveY * t * TAU + phaseY)
          };
        });
        ctx.lineWidth = W * 0.0075 * width * (pass ? 0.55 : 1) * (0.85 + random() * 0.3);
        ctx.globalAlpha = pass ? 0.8 : 1;
        trace(wobbly);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
  };
}

// x from -1 (left corner) to 1 (right corner); `open` from 0 to 1.
const halfWidth = () => W * 0.46;
const halfHeight = () => W * 0.2;

function lidCurves(open, steps = 40) {
  const cx = W / 2;
  const cy = H / 2;
  const upper = [];
  const lower = [];
  for (let i = 0; i <= steps; i++) {
    const t = -1 + (2 * i) / steps;
    const bulge = (1 - t * t) ** 0.8;
    const closedY = cy + halfHeight() * 0.22 * (1 - t * t); // a closed eye curves down a little
    const x = cx + t * halfWidth();
    upper.push({ x, y: closedY + (cy - halfHeight() * bulge - closedY) * open });
    lower.push({ x, y: closedY + (cy + halfHeight() * 0.8 * bulge - closedY) * open });
  }
  return { upper, lower };
}

function circle(cx, cy, r, steps = 36) {
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * TAU;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

function opennessAt(t) {
  if (reduceMotion) return 1;
  const ease = (u) => u * u * (3 - 2 * u);
  if (t < 0) return 0;
  if (t < CRACK_MS) return CRACK * ease(t / CRACK_MS);
  if (t < CRACK_MS + PAUSE_MS) return CRACK;
  const u = Math.min(1, (t - CRACK_MS - PAUSE_MS) / OPEN_MS);
  return CRACK + (1 - CRACK) * ease(u);
}

function drawDrawnEye(now, boil) {
  const open = opennessAt(now - start - GLITCH_IN_MS);
  const pen = makePen(boil);
  const { upper, lower } = lidCurves(open);
  const cx = W / 2;
  const cy = H / 2;

  ctx.strokeStyle = 'black';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Inside the eye: white, covering the words behind it, with the iris
  // and pupil. Everything inside is cut to the shape of the open lids.
  if (open > 0.01) {
    ctx.save();
    ctx.beginPath();
    upper.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    [...lower].reverse().forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.fillStyle = 'white';
    ctx.fill();
    ctx.clip();

    const irisR = halfHeight() * 0.95;
    const irisY = cy + halfHeight() * 0.05;
    const pupilR = irisR * 0.6;

    // Iris: an outline with pencil strokes from the pupil outwards.
    pen.line(circle(cx, irisY, irisR), { closed: true, width: 1.1 });
    const strokes = randomGenerator(seedFrom(boil, 3));
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU + strokes() * 0.15;
      const r1 = pupilR * (1.05 + strokes() * 0.1);
      const r2 = irisR * (0.75 + strokes() * 0.2);
      pen.line([
        { x: cx + r1 * Math.cos(a), y: irisY + r1 * Math.sin(a) },
        { x: cx + r2 * Math.cos(a), y: irisY + r2 * Math.sin(a) }
      ], { width: 0.45 });
    }

    // Pupil: solid black, with the answer scrawled across it in white.
    ctx.fillStyle = 'black';
    ctx.beginPath();
    ctx.arc(cx, irisY, pupilR, 0, TAU);
    ctx.fill();
    ctx.drawImage(scrawl(pupilR, Math.floor(boil / 2)), cx - pupilR, irisY - pupilR, pupilR * 2, pupilR * 2);
    pen.line(circle(cx, irisY, pupilR), { closed: true, width: 0.9 });
    ctx.restore();
  }

  // The lids, a crease above the eye, and lashes.
  pen.line(upper, { width: 1.5 });
  pen.line(lower, { width: 1.1 });
  if (open > 0.2) {
    const crease = upper.slice(6, -6).map((p) => ({ x: p.x, y: p.y - halfHeight() * 0.32 * open }));
    pen.line(crease, { width: 0.7 });
  }
  for (let i = 1; i <= 7; i++) {
    const k = Math.round((i / 8) * (upper.length - 1));
    const p = upper[k];
    const lean = (i - 4) * 0.18;  // lashes fan outwards
    const length = halfHeight() * (0.22 + 0.12 * open);
    pen.line([p, { x: p.x + Math.sin(lean) * length, y: p.y - Math.cos(lean) * length * (0.4 + 0.6 * open) }], { width: 0.8 });
  }
}

// ---- Glitch bursts on the eye ----
// Every few seconds the eye breaks up for a moment: it splits into copies
// in two SMPTE colours, slices of it jump sideways, it jolts out of place,
// and colour-bar clusters flash over it (colour-bars.js).

const EYE_BURST_GAP_MS = [1200, 3500];
const EYE_BURST_MS = [120, 450];
const eyeBurst = { until: 0, next: performance.now() + GLITCH_IN_MS + between(...EYE_BURST_GAP_MS), step: -1, roll: null };

function eyeBursting(now) {
  if (reduceMotion) return false;
  if (now >= eyeBurst.until && now >= eyeBurst.next) {
    eyeBurst.until = now + between(...EYE_BURST_MS);
    eyeBurst.next = eyeBurst.until + between(...EYE_BURST_GAP_MS);
    burstColourBars(window.innerWidth / 2, window.innerHeight / 2, Math.min(window.innerWidth, 900) * 0.3, 2 + Math.floor(Math.random() * 3));
  }
  if (now >= eyeBurst.until) return false;
  const step = Math.floor(now / STEP_MS);
  if (step !== eyeBurst.step) {
    // New random values each glitch step.
    eyeBurst.step = step;
    const slices = [];
    for (let y = 0; y < H;) {
      const h = between(H * 0.02, H * 0.12);
      slices.push({ y, h, shift: Math.random() < 0.55 ? between(-1, 1) * W * 0.15 : 0 });
      y += h;
    }
    eyeBurst.roll = {
      slices,
      split: between(10, 34),
      splitY: Math.random() < 0.35 ? between(-1, 1) * 14 : 0,
      colours: pickColours(2),
      jumpX: between(-1, 1) * W * 0.03,
      jumpY: between(-1, 1) * H * 0.03
    };
  }
  return true;
}

function tinted(target, color) {
  const c = target.ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'copy';
  c.drawImage(eyeLayer.canvas, 0, 0);
  c.globalCompositeOperation = 'source-in';
  c.fillStyle = color;
  c.fillRect(0, 0, target.canvas.width, target.canvas.height);
  c.globalCompositeOperation = 'source-over';
  return target.canvas;
}

// Copies the eye layer onto the page, broken up during a burst.
function showEye(now) {
  screenCtx.clearRect(0, 0, W, H);
  if (!eyeBursting(now)) {
    screenCtx.drawImage(eyeLayer.canvas, 0, 0, W, H);
    return;
  }
  const { slices, split, splitY, colours, jumpX, jumpY } = eyeBurst.roll;
  screenCtx.globalAlpha = 0.85;
  screenCtx.drawImage(tinted(tintA, colours[0]), -split + jumpX, jumpY - splitY, W, H);
  screenCtx.drawImage(tinted(tintB, colours[1]), split + jumpX, jumpY + splitY, W, H);
  screenCtx.globalAlpha = 1;
  for (const { y, h, shift } of slices) {
    const sh = Math.min(h, H - y);
    screenCtx.drawImage(eyeLayer.canvas, 0, y * ratio, W * ratio, sh * ratio, shift + jumpX, y + jumpY, W, sh);
  }
}

// ---- Drawing ----

function draw(now) {
  const boil = reduceMotion ? 0 : Math.floor(now / BOIL_MS);
  ctx.clearRect(0, 0, W, H);
  if (anim) drawAnimatedEye(boil);
  else drawDrawnEye(now, boil);
  showEye(now);
  if (!reduceMotion) drawColourBars(now);
  requestAnimationFrame(draw);
}

// ---- Glitches in the grid ----
// Many random spots are always glitching, each for a moment: a phrase jumps
// far sideways, splits into SMPTE colours, scrambles its letters, flips to
// white on black, stretches, skews, jumps, or leaves ghost copies; whole
// rows slide across the page, flip, or turn into a solid colour bar. Every few seconds the whole page
// jolts too. Only small areas ever flip, so the page never flashes as a whole.

const PHRASE = 'DO YOU TRUST ME?';
const GRID_STEP_MS = 70;              // the grid changes this often
const GRID_START_CHANCE = 0.9;        // chance each step of new glitches starting
const GRID_GLITCH_MS = [100, 800];    // how long one lasts
const GRID_MAX_GLITCHES = 16;         // at most this many at once
const ROW_CHANCE = 0.25;              // share of glitches that move a whole row
const SCRAMBLE = '█▓▒░#@%&?!/<>*';
const PHRASE_EFFECTS = ['shift', 'split', 'scramble', 'invert', 'shift-split', 'stretch', 'skew', 'jump', 'ghost', 'scramble-split'];
const ROW_EFFECTS = ['row', 'row', 'row-stretch', 'row-invert', 'row-bar'];

const JOLT_GAP_MS = [1500, 4000];     // the whole page jolts this often...
const JOLT_MS = [150, 400];           // ...for this long

const gridGlitches = new Set();

// Bars (rows that flash as a solid colour or black bar) always show on top
// of the eye: the grid sits behind the eye, so a copy of the row is put in
// this layer above it, in the same place, while the original is hidden.
const BAR_EFFECTS = ['row-bar', 'row-invert'];
const barsOverEye = document.getElementById('bars-over');
const jolt = { until: 0, next: performance.now() + GLITCH_IN_MS + between(...JOLT_GAP_MS), active: false };

function scrambled() {
  return Array.from(PHRASE, (ch) => (ch !== ' ' && Math.random() < 0.6 ? pick(SCRAMBLE) : ch)).join('');
}


function applyGlitch({ el, effect }) {
  const moves = [];
  if (effect.includes('shift')) moves.push(`translateX(${between(-1, 1) * 160}px)`);
  if (effect.startsWith('row')) moves.push(`translateX(${between(-1, 1) * 320}px)`);
  if (effect === 'jump') moves.push(`translate(${between(-1, 1) * 40}px, ${between(-1, 1) * 30}px)`);
  if (effect.includes('stretch')) moves.push(`scaleX(${between(1.6, 3)})`);
  if (effect === 'skew') moves.push(`skewX(${between(-1, 1) * 35}deg)`);
  el.style.transform = moves.join(' ');

  if (effect.includes('split')) el.style.textShadow = colourSplit(between(6, 20));
  if (effect === 'ghost') {
    el.style.textShadow = `${between(-1, 1) * 80}px 0 rgba(0, 0, 0, 0.45), ${between(-1, 1) * 160}px 0 rgba(0, 0, 0, 0.25)`;
  }
  if (effect.includes('scramble')) el.textContent = scrambled();
  if (effect.includes('invert')) {
    el.style.background = 'black';
    el.style.color = 'white';
  }
  if (effect === 'row-bar') {
    // A solid SMPTE colour bar across the row, with dark or light text to suit.
    const [colour] = pickColours(1);
    el.style.background = colour;
    el.style.color = ['#0000ff', '#ff0000', '#ff00ff'].includes(colour) ? 'white' : 'black';
  }
}

function clearGlitch({ el, source, effect }) {
  if (source) {
    // A bar's copy above the eye: remove it and show the row again.
    el.remove();
    source.style.visibility = '';
    delete source.dataset.glitching;
    return;
  }
  el.style.transform = '';
  el.style.textShadow = '';
  el.style.background = '';
  el.style.color = '';
  if (effect.includes('scramble')) el.textContent = PHRASE;
  delete el.dataset.glitching;
}

// A copy of a row, in the layer above the eye, exactly over the original.
function copyAboveEye(row) {
  const copy = row.cloneNode(true);
  const box = row.getBoundingClientRect();
  const layer = barsOverEye.getBoundingClientRect();
  Object.assign(copy.style, {
    position: 'absolute',
    left: `${box.left - layer.left}px`,
    top: `${box.top - layer.top}px`,
    width: `${box.width}px`
  });
  barsOverEye.appendChild(copy);
  row.style.visibility = 'hidden';
  return copy;
}

function startGridGlitch(now) {
  const rows = linesBox.children;
  if (!rows.length) return;
  const row = rows[Math.floor(Math.random() * rows.length)];
  const wholeRow = Math.random() < ROW_CHANCE;
  const el = wholeRow ? row : pick(row.children);
  if (!el || el.dataset.glitching) return;
  el.dataset.glitching = '';
  const effect = pick(wholeRow ? ROW_EFFECTS : PHRASE_EFFECTS);
  const until = now + between(...GRID_GLITCH_MS);
  const glitch = BAR_EFFECTS.includes(effect)
    ? { el: copyAboveEye(el), source: el, effect, until }
    : { el, effect, until };
  applyGlitch(glitch);
  gridGlitches.add(glitch);
}

// The whole page jolts: the grid shakes and splits, and the eye breaks up.
function stepJolt(now) {
  if (now >= jolt.next && now >= jolt.until) {
    jolt.until = now + between(...JOLT_MS);
    jolt.next = jolt.until + between(...JOLT_GAP_MS);
    eyeBurst.until = Math.max(eyeBurst.until, jolt.until);
    burstColourBars(between(0, window.innerWidth), between(0, window.innerHeight), window.innerWidth * 0.3, 2);
  }
  if (now < jolt.until) {
    jolt.active = true;
    moveGrid(`translate(${between(-1, 1) * 40}px, ${between(-1, 1) * 14}px) skewX(${between(-1, 1) * 6}deg)`,
      colourSplit(between(6, 16)));
  } else if (jolt.active) {
    jolt.active = false;
    moveGrid('', '');
  }
}

// Shakes the grid, and the bars above the eye with it, so they stay lined up.
function moveGrid(transform, textShadow) {
  for (const layer of [linesBox, barsOverEye]) {
    layer.style.transform = transform;
    layer.style.textShadow = textShadow;
  }
}

function stepGrid() {
  const now = performance.now();
  for (const glitch of gridGlitches) {
    if (now >= glitch.until || !glitch.el.isConnected || (glitch.source && !glitch.source.isConnected)) {
      clearGlitch(glitch);
      gridGlitches.delete(glitch);
    } else if (glitch.effect.includes('scramble') || Math.random() < 0.35) {
      applyGlitch(glitch); // keeps changing while it lasts
    }
  }
  while (gridGlitches.size < GRID_MAX_GLITCHES && Math.random() < GRID_START_CHANCE) {
    startGridGlitch(now);
    if (Math.random() < 0.35) break;
  }
  if (now > start + GLITCH_IN_MS) stepJolt(now);
}

// ---- Arriving: a short, strong glitch ----

function glitchIn() {
  if (reduceMotion) return;
  const end = start + GLITCH_IN_MS;
  const timer = setInterval(() => {
    if (performance.now() >= end) {
      clearInterval(timer);
      moveGrid('', '');
      canvas.style.transform = '';
      return;
    }
    const jump = () => (Math.random() - 0.5) * 80;
    moveGrid(`translate(${jump()}px, ${jump() / 3}px)`, colourSplit(between(8, 24)));
    canvas.style.transform = `translate(calc(-50% + ${jump()}px), calc(-50% + ${jump() / 3}px))`;
  }, STEP_MS);
}

// ---- Going back to the share page ----

function goBack(afterMs) {
  // Replaces this page in the history, so Back doesn't return to the eye.
  // The projector window goes back to the Answers page; the share page is
  // on the other screen (projector-screen.js).
  const next = isProjector ? 'answers.html' : 'index.html';
  setTimeout(() => glitchOut(next, { replace: true }), afterMs);
}

// ---- Start ----

const start = performance.now();
fillLines();
document.fonts.ready.then(fillLines); // measure again once Noto Sans has loaded
glitchIn();
if (!reduceMotion) setInterval(stepGrid, GRID_STEP_MS); // people who ask for less motion get a still grid

anim = await Promise.race([openAnimation(ANIMATION_URL), sleep(LOAD_TIMEOUT_MS).then(() => null)]);
sizeCanvases();
window.addEventListener('resize', () => {
  sizeCanvases();
  fillLines();
});
if (!reduceMotion) startColourBars(document.getElementById('colour-bars'));
requestAnimationFrame(draw);
if (anim) {
  startEyeCamera(); // ready by the time the red pupil appears
  playAnimation();
} else {
  // The hand-drawn eye is fully open after its crack, pause and opening.
  setTimeout(() => startReveal(CRACK_MS + PAUSE_MS + OPEN_MS), Math.max(0, GLITCH_IN_MS - (performance.now() - start)));
  const openedAt = reduceMotion ? 0 : GLITCH_IN_MS + CRACK_MS + PAUSE_MS + OPEN_MS;
  goBack(Math.max(0, openedAt - (performance.now() - start)) + BACK_AFTER_MS);
}
