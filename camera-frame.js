// Answers page: the camera frame that glitches in around the face.
//
// Now and then a white camcorder frame (#viewfinder in answers.html) with a
// red REC dot and "Do you trust me?" glitches in around the tracked face,
// follows it for 2 seconds, and glitches away again. While it shows, it
// replaces the white pixel blocks over the eyes (pixel-eyes.js): filter.js
// asks updateCameraFrame() whether the eyes should be hidden. While it's
// glitching in and out, the frame and the blocks flicker in turn.

import { canvasToWindow } from './view.js';

// The outline of the face, as MediaPipe face mesh landmark numbers.
const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379,
  378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const CHEEK_RIGHT = 234;
const CHEEK_LEFT = 454;
const FACE_GROW = 1.08;                 // the frame is placed around a slightly bigger outline

const FIRST_FRAME_MS = [3000, 8000];    // first camera frame, after the camera picture first shows
const FRAME_GAP_MS = [6000, 15000];     // time between camera frames
const FRAME_SHOW_MS = 2000;             // how long the camera frame stays
const FRAME_GLITCH_MS = 350;            // glitching in and out of the camera frame
const STEP_MS = 60;                     // the glitch changes this often
// Room between the face and the camera frame, in face widths.
const FRAME_PAD_SIDE = 0.45;
const FRAME_PAD_TOP = 0.55;             // more on top, for REC and the text
const FRAME_PAD_BOTTOM = 0.25;
const FRAME_SMOOTH_MS = 50;             // smooths out small jumps in tracking

// People who ask their system for less motion get the frame appearing and
// disappearing without flicker.
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const randomBetween = (min, max) => min + Math.random() * (max - min);

// ---- Where the face is ----

let face = null; // { outline, size, seenAt } in camera picture pixels

export function updateFrameFace(landmarks, width, height, now) {
  const points = FACE_OVAL.map((i) => ({ x: landmarks[i].x * width, y: landmarks[i].y * height }));
  const cx = points.reduce((sum, p) => sum + p.x, 0) / points.length;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / points.length;
  const outline = points.map((p) => ({ x: cx + (p.x - cx) * FACE_GROW, y: cy + (p.y - cy) * FACE_GROW }));
  const size = Math.hypot(
    (landmarks[CHEEK_LEFT].x - landmarks[CHEEK_RIGHT].x) * width,
    (landmarks[CHEEK_LEFT].y - landmarks[CHEEK_RIGHT].y) * height
  );
  face = { outline, size, seenAt: now };
}

// ---- Showing and hiding the frame ----

const frameElement = document.getElementById('viewfinder');
const viewfinder = { state: 'waiting', until: 0, step: -1 };

function setFrame(visible, glitching = false, dx = 0, dy = 0) {
  frameElement.hidden = !visible;
  frameElement.classList.toggle('glitching', glitching);
  frameElement.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
}

function stepFrame(now) {
  if (viewfinder.state === 'waiting') {
    // The first frame is timed from when the camera picture first shows.
    viewfinder.state = 'off';
    viewfinder.until = now + randomBetween(...FIRST_FRAME_MS);
    return;
  }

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

// ---- Placing the frame around the face ----
// Converts the face's position on the camera picture to window pixels.

let frameBox = null; // smoothed { left, top, width, height } in window pixels
let framePlacedAt = 0;

function placeFrame(canvas, now) {
  if (frameElement.hidden) return;
  const tracking = face && now - face.seenAt < 300;
  frameElement.style.visibility = tracking ? '' : 'hidden'; // no face: no frame
  if (!tracking) return;

  const toWindow = canvasToWindow(canvas);
  const xs = face.outline.map((p) => p.x);
  const ys = face.outline.map((p) => p.y);
  const size = face.size;
  // Mirroring swaps the face's left and right edges.
  const left = toWindow.x(Math.max(...xs) + size * FRAME_PAD_SIDE);
  const right = toWindow.x(Math.min(...xs) - size * FRAME_PAD_SIDE);
  const top = toWindow.y(Math.min(...ys) - size * FRAME_PAD_TOP);
  const bottom = toWindow.y(Math.max(...ys) + size * FRAME_PAD_BOTTOM);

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

// Called by filter.js every frame. Returns true while the camera frame is
// showing, when the white pixel blocks over the eyes should be hidden.
export function updateCameraFrame(canvas, now) {
  stepFrame(now);
  placeFrame(canvas, now);
  return !frameElement.hidden;
}
