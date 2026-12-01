// Answers page: what happens when someone grabs an answer.
//
// Saves the answer for the eye page, has filter.js stop tracking hands and
// slice up the camera picture, and glitches into the eye page (eye.html).

import { glitchOut } from './glitch-out.js';

let started = false;

export function glitchToEye(answerText) {
  if (started) return;
  started = true;

  // The eye page reads the answer from here. Kept out of the address, as
  // answers are private.
  try {
    sessionStorage.setItem('grabbedAnswer', answerText);
  } catch {
    // storage blocked: the eye page falls back to the newest answer
  }

  // Tells filter.js to stop tracking hands and slice up the camera picture.
  document.documentElement.dataset.grabbed = '';

  glitchOut('eye.html');
}
