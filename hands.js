// Answers page: grabbing answers with your hands.
//
// filter.js runs MediaPipe's Hand Landmarker on each camera frame and passes
// the result here. Each hand gets a cursor, the answer under it is
// highlighted (and stops drifting), and closing the hand into a fist over
// it, or pinching it, grabs it. Clicking an answer, or pressing Enter on it,
// does the same for people who can't use gestures.

import { canvasToWindow } from './view.js';
import { glitchToEye } from './grab-transition.js';

// Hand landmark numbers in MediaPipe's hand model.
const WRIST = 0;
const THUMB_TIP = 4;
const KNUCKLES = [5, 9, 13, 17];        // where the fingers join the palm
const MIDDLE_KNUCKLE = 9;
const FINGERTIPS = [8, 12, 16, 20];     // index, middle, ring, little finger
const INDEX_TIP = 8;

// How far the fingertips reach from the wrist, in palm lengths: about 1.9
// for an open hand, under 1 for a fist (measured on MediaPipe's sample
// hand photos). A hand is open when the fingers reach far on average, and
// closed only when every finger is curled, so pointing doesn't count.
const OPEN_REACH = 1.5;
const CLOSED_REACH = 1.2;
// Thumb and index fingertips closer than this (in palm lengths) is a pinch.
const PINCH = 0.3;
const OPEN_PINCH = 0.45;

const OPEN_MEMORY_MS = 1500;  // a grab needs an open hand this recently, so a hand that's already closed doesn't count
const CLOSED_FRAMES = 2;      // ...and the hand closed for this many frames in a row
const HOVER_MEMORY_MS = 400;  // closing a hand moves its centre a little; the answer it was just over still counts
const HOVER_MARGIN = 20;      // px around an answer that still count as over it

const hands = new Map(); // by "Left" / "Right"
const cursorLayer = document.getElementById('hand-cursors');

const distance = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

// The answer at a window position, if any (the top one if they overlap).
function answerAt(x, y) {
  const answers = [...document.querySelectorAll('.answer')].reverse();
  return answers.find((el) => {
    const r = el.getBoundingClientRect();
    return x >= r.left - HOVER_MARGIN && x <= r.right + HOVER_MARGIN &&
           y >= r.top - HOVER_MARGIN && y <= r.bottom + HOVER_MARGIN;
  }) || null;
}

function handFor(label) {
  let hand = hands.get(label);
  if (!hand) {
    const cursor = document.createElement('div');
    cursor.className = 'hand-cursor';
    cursorLayer.appendChild(cursor);
    hand = { cursor, openAt: -Infinity, closedFrames: 0, hovered: null, hoveredAt: -Infinity };
    hands.set(label, hand);
  }
  return hand;
}

function setHover(hand, answer, now) {
  if (hand.hovered && hand.hovered !== answer) hand.hovered.classList.remove('grab-target');
  if (answer) {
    answer.classList.add('grab-target');
    hand.hovered = answer;
    hand.hoveredAt = now;
  }
}

// Called by filter.js with each Hand Landmarker result.
export function updateHands(result, canvas, now) {
  const toWindow = canvasToWindow(canvas);
  const seen = new Set();

  result.landmarks.forEach((landmarks, i) => {
    const label = result.handedness[i]?.[0]?.categoryName || `hand${i}`;
    seen.add(label);
    const hand = handFor(label);

    // Landmarks in camera picture pixels.
    const p = (k) => ({ x: landmarks[k].x * canvas.width, y: landmarks[k].y * canvas.height });
    const wrist = p(WRIST);
    const palm = distance(wrist, p(MIDDLE_KNUCKLE)) || 1;
    const reaches = FINGERTIPS.map((k) => distance(p(k), wrist) / palm);
    const averageReach = reaches.reduce((a, b) => a + b, 0) / reaches.length;
    const pinch = distance(p(THUMB_TIP), p(INDEX_TIP)) / palm;
    const pinching = pinch < PINCH;
    const closed = Math.max(...reaches) < CLOSED_REACH || pinching;
    const open = averageReach > OPEN_REACH && pinch > OPEN_PINCH;

    // Where the hand points: between the fingertips when pinching,
    // otherwise the middle of the palm.
    const centre = pinching
      ? { x: (p(THUMB_TIP).x + p(INDEX_TIP).x) / 2, y: (p(THUMB_TIP).y + p(INDEX_TIP).y) / 2 }
      : [WRIST, ...KNUCKLES].map(p).reduce((sum, q) => ({ x: sum.x + q.x / 5, y: sum.y + q.y / 5 }), { x: 0, y: 0 });
    const x = toWindow.x(centre.x);
    const y = toWindow.y(centre.y);

    hand.cursor.style.transform = `translate(${x}px, ${y}px)`;
    hand.cursor.classList.toggle('closed', closed);
    hand.cursor.hidden = false;

    const under = answerAt(x, y);
    if (open) hand.openAt = now;

    if (closed) {
      hand.closedFrames++;
      const target = under || (now - hand.hoveredAt < HOVER_MEMORY_MS ? hand.hovered : null);
      if (target && hand.closedFrames >= CLOSED_FRAMES && now - hand.openAt < OPEN_MEMORY_MS) {
        grab(target);
      }
    } else {
      hand.closedFrames = 0;
      setHover(hand, under, now);
    }
  });

  // Hands that left the picture.
  for (const [label, hand] of hands) {
    if (seen.has(label)) continue;
    hand.cursor.hidden = true;
    if (hand.hovered) hand.hovered.classList.remove('grab-target');
    hand.hovered = null;
    hand.closedFrames = 0;
  }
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
