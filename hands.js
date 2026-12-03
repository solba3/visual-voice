// Answers page: grabbing answers with your hands.
//
// filter.js runs MediaPipe's Hand Landmarker on camera frames and passes the
// result here. Each hand gets a cursor, and the answer a hand aims at is
// taken over by a white pixel glitch (both drawn by hand-glitch.js). Only a
// deliberate grab counts:
//   1. Aim: hold an open hand over an answer, steadily open for a moment.
//      The answer stops drifting while the open hand is over it.
//   2. Grab: close the hand into a fist quickly (from open to every finger
//      curled within half a second) and keep it closed for a moment.
// A hand that's resting, drifting or slowly curling never grabs. Once the
// hand is registered closed, or moves away, the answer drifts again.
// Holding an answer for a long time is fine: the aim survives tracking
// blips, fingers relaxing a little, and other answers drifting across.
// Clicking an answer, or pressing Enter on it, also grabs it, for people
// who can't use gestures.

import { canvasToWindow } from './view.js';
import { glitchToEye } from './grab-transition.js';
import { updateHandGlitch } from './hand-glitch.js';

// Hand landmark numbers in MediaPipe's hand model.
const WRIST = 0;
const KNUCKLES = [5, 9, 13, 17];        // where the fingers join the palm
const MIDDLE_KNUCKLE = 9;
const FINGERTIPS = [8, 12, 16, 20];     // index, middle, ring, little finger

// How far each fingertip reaches from the wrist, in palm lengths, measured
// in 3D so it doesn't change when the hand turns: about 1.8-1.9 for an
// outstretched finger, under 1 for a curled one (measured on MediaPipe's
// sample hand photos). The hand is open when the fingers reach far on
// average, and closed only when every finger is curled, so pointing or a
// peace sign doesn't count.
const OPEN_REACH = 1.5;
const RELAXED_REACH = 1.4;    // once aiming, a hand this open (fingers relaxed a little) still counts as open
const CLOSED_REACH = 1.2;
const SMOOTHING = 3;          // readings are the middle value of the last 3 checks, so one jittery frame can't flip them

const AIM_MS = 300;           // an open hand must be over the answer this long, without a break, first...
const CLOSE_MS = 500;         // ...then go from open to closed within this...
const HOLD_MS = 150;          // ...and stay closed this long

const MIN_CONFIDENCE = 0.8;   // ignore hands MediaPipe isn't sure about...
const LOST_MS = 400;          // ...but a hand that's missing or unsure only this long keeps its aim
const EDGE = 0.02;            // ignore hands partly outside the picture (fraction of its size)
const HOVER_MARGIN = 20;      // px around an answer that still count as over it
const NEAR_MARGIN = 60;       // px: closing a hand moves its centre a little; still counts as on the same answer

const hands = new Map(); // by "Left" / "Right"

const distance3d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
const middleValue = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

// Whether a window position is over an answer (or within `margin` px of it).
function isOver(answer, x, y, margin) {
  const r = answer.getBoundingClientRect();
  return x >= r.left - margin && x <= r.right + margin && y >= r.top - margin && y <= r.bottom + margin;
}

// The answer at a window position, if any (the top one if they overlap).
function answerAt(x, y, margin = HOVER_MARGIN) {
  const answers = [...document.querySelectorAll('.answer')].reverse();
  return answers.find((el) => isOver(el, x, y, margin)) || null;
}

function handFor(label) {
  let hand = hands.get(label);
  if (!hand) {
    hand = {
      x: 0, y: 0, visible: false, closed: false, // where the cursor is drawn
      readings: [], target: null, targetFrom: null, aiming: false,
      aimStart: 0, lastOpenAt: -Infinity, closedSince: null, lastSeenAt: 0
    };
    hands.set(label, hand);
  }
  return hand;
}

function forget(hand) {
  hand.visible = false;
  hand.readings = [];
  hand.target = null;
  hand.aiming = false;
  hand.closedSince = null;
  hand.lastOpenAt = -Infinity;
}

// Is this hand clear enough to use?
function trustworthy(result, i) {
  const confidence = result.handedness[i]?.[0]?.score ?? 0;
  if (confidence < MIN_CONFIDENCE) return false;
  return result.landmarks[i].every((p) => p.x > EDGE && p.x < 1 - EDGE && p.y > EDGE && p.y < 1 - EDGE);
}

// Called by filter.js with each Hand Landmarker result.
export function updateHands(result, canvas, now) {
  const toWindow = canvasToWindow(canvas);
  const seen = new Set();

  result.landmarks.forEach((landmarks, i) => {
    const world = result.worldLandmarks?.[i];
    if (!world || !trustworthy(result, i)) return;
    const label = result.handedness[i][0].categoryName;
    seen.add(label);
    const hand = handFor(label);
    hand.lastSeenAt = now;

    // How open the hand is (3D), smoothed over the last few checks.
    const palm = distance3d(world[WRIST], world[MIDDLE_KNUCKLE]) || 1;
    const reaches = FINGERTIPS.map((k) => distance3d(world[k], world[WRIST]) / palm);
    hand.readings.push({ average: reaches.reduce((a, b) => a + b, 0) / reaches.length, longest: Math.max(...reaches) });
    if (hand.readings.length > SMOOTHING) hand.readings.shift();
    const average = middleValue(hand.readings.map((r) => r.average));
    const open = average > OPEN_REACH;
    const relaxed = average > RELAXED_REACH;
    const closed = middleValue(hand.readings.map((r) => r.longest)) < CLOSED_REACH;

    // Where the hand is: the middle of the palm, in window pixels.
    const palmPoints = [WRIST, ...KNUCKLES].map((k) => landmarks[k]);
    const x = toWindow.x((palmPoints.reduce((sum, p) => sum + p.x, 0) / palmPoints.length) * canvas.width);
    const y = toWindow.y((palmPoints.reduce((sum, p) => sum + p.y, 0) / palmPoints.length) * canvas.height);
    Object.assign(hand, { x, y, closed, visible: true });

    if (closed) {
      if (hand.closedSince === null) hand.closedSince = now;
      if (now - hand.closedSince >= HOLD_MS && hand.target) {
        const aimed = hand.lastOpenAt - hand.aimStart >= AIM_MS;
        const quick = hand.closedSince - hand.lastOpenAt <= CLOSE_MS;
        if (aimed && quick && isOver(hand.target, x, y, NEAR_MARGIN)) grab(hand.target);
        hand.target = null; // registered closed: the answer drifts again
      }
      hand.aiming = false;
    } else if (open || (relaxed && hand.aiming)) {
      // Aiming: the answer under the open hand holds still. Once aiming, the
      // hand keeps its answer while it's still near it, even if another
      // answer drifts over the top.
      hand.closedSince = null;
      const keep = hand.aiming && hand.target && isOver(hand.target, x, y, NEAR_MARGIN);
      if (!keep) {
        const under = open ? answerAt(x, y) : null;
        if (under !== hand.target) hand.targetFrom = { x, y }; // the glitch spreads from where the hand came in
        hand.target = under;
        hand.aimStart = now;
      }
      hand.aiming = Boolean(hand.target);
      if (hand.aiming) hand.lastOpenAt = now;
    } else {
      // Part-closed: closing, or a curled hand. Aiming has to start again
      // with an open hand, but the answer holds still until the hand closes
      // or moves away.
      hand.closedSince = null;
      hand.aiming = false;
      if (hand.target && !isOver(hand.target, x, y, NEAR_MARGIN)) hand.target = null;
    }
  });

  // Hands that left the picture, or aren't clear enough: a short blip keeps
  // their aim; after longer, they're forgotten.
  for (const [label, hand] of hands) {
    if (seen.has(label)) continue;
    hand.visible = false;
    if (now - hand.lastSeenAt > LOST_MS) forget(hand);
  }

  // Answers under an aiming hand hold still (answers.js skips them), and
  // the glitch takes them over.
  const held = new Map();
  for (const hand of hands.values()) {
    if (hand.target && !held.has(hand.target)) held.set(hand.target, hand.targetFrom || { x: hand.x, y: hand.y });
  }
  for (const answer of document.querySelectorAll('.answer')) {
    answer.classList.toggle('grab-target', held.has(answer));
  }
  updateHandGlitch([...hands.values()].filter((hand) => hand.visible), held);
}

function grab(answer) {
  answer.classList.add('grabbed');
  glitchToEye(answer.textContent);
}

// Mouse, touch and keyboard: clicking an answer, or Enter / Space on it.
document.addEventListener('click', (event) => {
  const answer = event.target.closest('.answer');
  if (answer) grab(answer);
});
document.addEventListener('keydown', (event) => {
  const answer = event.target.closest?.('.answer');
  if (answer && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    grab(answer);
  }
});
