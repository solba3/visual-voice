// Eye page: a sketchy eye slowly opens over "DO YOU TRUST ME?" repeated in
// rows and columns across the page, with random spots of it glitching. The
// answer grabbed on the Answers page (grab-transition.js) is scrawled in
// white in its solid black pupil, warped to fill the circle. Drawn with
// wobbly, hand-drawn lines. 3 seconds after the eye is fully open, the page
// glitches back to the share page (or, in the projector window, to the
// Answers page).
//
// Needs storage.js loaded first (for loadAnswers).

import { glitchOut } from './glitch-out.js';
import { isProjector } from './projector-screen.js';

const GLITCH_IN_MS = 500;   // the page arrives glitching, then settles
const STEP_MS = 60;         // the glitch changes this often
const BOIL_MS = 120;        // how often the lines are re-drawn
// The eye opens in two steps: a crack, a pause, then slowly all the way.
const CRACK_MS = 900;
const PAUSE_MS = 600;
const OPEN_MS = 3000;
const CRACK = 0.12;         // how open the crack is
const BACK_AFTER_MS = 3000; // once fully open, the eye stays this long before going back

const TAU = Math.PI * 2;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    phrase.className = 'trust-line';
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

// ---- Size ----

const ctx = canvas.getContext('2d');
let W = 0; // eye canvas size in CSS pixels
let H = 0;

function resize() {
  W = Math.min(window.innerWidth * 0.85, 680);
  H = W * 0.62;
  const ratio = window.devicePixelRatio || 1;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  pupilText.key = null; // redraw the scrawl at the new size
  fillLines();
}

// ---- A shaky pen ----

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

// ---- The eye's shape ----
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

// ---- The answer scrawled in the pupil ----
// Drawn as lines of white handwriting across a circle: each line is
// squeezed or stretched to the circle's width at that height, and lines are
// taller in the middle, like writing on a ball.

const pupilText = { canvas: document.createElement('canvas'), key: null };

function scrawl(radius, boil) {
  const ratio = window.devicePixelRatio || 1;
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
      p.lineWidth = 0.6;
      p.strokeText(ch, -widths[k] / 2 + (random() - 0.5) * 1.5, (random() - 0.5) * 1.5); // scrawled twice
      p.restore();
      x += widths[k];
    });
    p.restore();
  }
  p.restore();
  return c;
}

// ---- Drawing ----

function opennessAt(t) {
  if (reduceMotion) return 1;
  const ease = (u) => u * u * (3 - 2 * u);
  if (t < 0) return 0;
  if (t < CRACK_MS) return CRACK * ease(t / CRACK_MS);
  if (t < CRACK_MS + PAUSE_MS) return CRACK;
  const u = Math.min(1, (t - CRACK_MS - PAUSE_MS) / OPEN_MS);
  return CRACK + (1 - CRACK) * ease(u);
}

function draw(now) {
  const t = now - start - GLITCH_IN_MS;
  const open = opennessAt(t);
  const boil = reduceMotion ? 0 : Math.floor(now / BOIL_MS);
  const pen = makePen(boil);
  const { upper, lower } = lidCurves(open);
  const cx = W / 2;
  const cy = H / 2;

  ctx.clearRect(0, 0, W, H);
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

  requestAnimationFrame(draw);
}

// ---- Sporadic glitches in the grid ----
// A few random spots are always glitching, each for a moment: a phrase
// jumps sideways, splits into red and cyan, scrambles its letters, or flips
// to white on black; now and then a whole row slides. Only small areas ever
// flip, so the page never flashes as a whole.

const PHRASE = 'DO YOU TRUST ME?';
const GRID_STEP_MS = 70;              // the grid changes this often
const GRID_START_CHANCE = 0.6;        // chance each step of a new glitch starting
const GRID_GLITCH_MS = [80, 450];     // how long one lasts
const GRID_MAX_GLITCHES = 7;          // at most this many at once
const SCRAMBLE = '█▓▒░#@%&?!/<>*';
const PHRASE_EFFECTS = ['shift', 'split', 'scramble', 'invert', 'shift-split'];

const gridGlitches = new Set();
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const between = (min, max) => min + Math.random() * (max - min);

function scrambled() {
  return Array.from(PHRASE, (ch) => (ch !== ' ' && Math.random() < 0.4 ? pick(SCRAMBLE) : ch)).join('');
}

function applyGlitch(glitch) {
  const { el, effect } = glitch;
  if (effect.includes('shift')) {
    el.style.transform = `translateX(${between(-1, 1) * (effect === 'row' ? 80 : 40)}px)`;
  }
  if (effect.includes('split')) {
    const d = between(2, 6);
    el.style.textShadow = `${-d}px 0 rgba(255, 0, 90, 0.85), ${d}px 0 rgba(0, 220, 255, 0.85)`;
  }
  if (effect === 'scramble') el.textContent = scrambled();
  if (effect === 'invert') {
    el.style.background = 'black';
    el.style.color = 'white';
  }
  if (effect === 'row') el.style.transform = `translateX(${between(-1, 1) * 80}px)`;
}

function clearGlitch({ el, effect }) {
  el.style.transform = '';
  el.style.textShadow = '';
  el.style.background = '';
  el.style.color = '';
  if (effect === 'scramble') el.textContent = PHRASE;
  delete el.dataset.glitching;
}

function startGridGlitch(now) {
  const rows = linesBox.children;
  if (!rows.length) return;
  const row = rows[Math.floor(Math.random() * rows.length)];
  const wholeRow = Math.random() < 0.15;
  const el = wholeRow ? row : pick(row.children);
  if (!el || el.dataset.glitching) return;
  el.dataset.glitching = '';
  const glitch = { el, effect: wholeRow ? 'row' : pick(PHRASE_EFFECTS), until: now + between(...GRID_GLITCH_MS) };
  applyGlitch(glitch);
  gridGlitches.add(glitch);
}

function stepGrid() {
  const now = performance.now();
  for (const glitch of gridGlitches) {
    if (now >= glitch.until || !glitch.el.isConnected) {
      clearGlitch(glitch);
      gridGlitches.delete(glitch);
    } else if (glitch.effect === 'scramble' || Math.random() < 0.3) {
      applyGlitch(glitch); // keeps changing while it lasts
    }
  }
  while (gridGlitches.size < GRID_MAX_GLITCHES && Math.random() < GRID_START_CHANCE) {
    startGridGlitch(now);
    if (Math.random() < 0.5) break;
  }
}

// ---- Arriving: a short glitch, then the eye opens ----

function glitchIn() {
  if (reduceMotion) return;
  const end = start + GLITCH_IN_MS;
  const timer = setInterval(() => {
    if (performance.now() >= end) {
      clearInterval(timer);
      linesBox.style.transform = '';
      linesBox.style.textShadow = '';
      canvas.style.transform = '';
      return;
    }
    const jump = () => (Math.random() - 0.5) * 24;
    const split = 3 + Math.random() * 8;
    linesBox.style.transform = `translate(${jump()}px, ${jump() / 3}px)`;
    linesBox.style.textShadow = `${-split}px 0 rgba(255, 0, 90, 0.85), ${split}px 0 rgba(0, 220, 255, 0.85)`;
    canvas.style.transform = `translate(calc(-50% + ${jump()}px), calc(-50% + ${jump() / 3}px))`;
  }, STEP_MS);
}

// ---- Going back to the share page ----

function goBackLater() {
  const openedAt = reduceMotion ? 0 : GLITCH_IN_MS + CRACK_MS + PAUSE_MS + OPEN_MS;
  // Replaces this page in the history, so Back doesn't return to the eye.
  // The projector window goes back to the Answers page; the share page is
  // on the other screen (projector-screen.js).
  const next = isProjector ? 'answers.html' : 'index.html';
  setTimeout(() => glitchOut(next, { replace: true }), openedAt + BACK_AFTER_MS);
}

const start = performance.now();
resize();
window.addEventListener('resize', resize);
glitchIn();
if (!reduceMotion) setInterval(stepGrid, GRID_STEP_MS); // people who ask for less motion get a still grid
requestAnimationFrame(draw);
goBackLater();
