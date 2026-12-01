// Answers page: what happens when someone grabs an answer.
//
// The whole window glitches (it shakes, splits into red and cyan, and
// filter.js slices up the camera picture) while white tears close over it,
// then the eye page (eye.html) opens with the grabbed answer.

const SHAKE_MS = 800;         // the glitch builds up to full strength over this long
const TOTAL_MS = 1300;        // then the page is white and the eye page opens
const TEAR_FROM_MS = 450;     // white tears start closing over the page here
const STEP_MS = 60;           // the glitch changes this often
const TEARS = 9;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const randomBetween = (min, max) => min + Math.random() * (max - min);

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

  const white = document.createElement('div');
  white.className = 'grab-white';
  document.body.appendChild(white);

  if (reduceMotion) {
    // No glitch for people who ask for less motion: a fade to white instead.
    white.style.transition = 'opacity 0.6s';
    requestAnimationFrame(() => (white.style.opacity = '1'));
    setTimeout(openEyePage, 700);
    return;
  }

  // Red and cyan copies of the whole page, pulled apart.
  document.body.insertAdjacentHTML('beforeend', `
    <svg class="grab-filter" width="0" height="0" aria-hidden="true">
      <filter id="grab-split" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red"/>
        <feOffset id="grab-red" in="red" result="redMoved"/>
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" result="cyan"/>
        <feOffset id="grab-cyan" in="cyan" result="cyanMoved"/>
        <feBlend in="redMoved" in2="cyanMoved" mode="screen"/>
      </filter>
    </svg>`);
  const red = document.getElementById('grab-red');
  const cyan = document.getElementById('grab-cyan');
  document.body.style.filter = 'url(#grab-split)';

  // White tears spread down the screen, widening until they cover it.
  white.style.opacity = '1';
  white.style.background = 'none';
  const spacing = 100 / TEARS;
  const tears = Array.from({ length: TEARS }, (_, i) => {
    const tear = document.createElement('div');
    tear.className = 'grab-tear';
    white.appendChild(tear);
    return { el: tear, center: (i + Math.random()) * spacing, width: randomBetween(1.4, 2.2) * spacing };
  });

  const start = performance.now();
  const timer = setInterval(() => {
    const t = performance.now() - start;
    const strength = Math.min(1, t / SHAKE_MS);

    const split = strength * randomBetween(4, 18);
    red.setAttribute('dx', -split);
    red.setAttribute('dy', randomBetween(-2, 2) * strength);
    cyan.setAttribute('dx', split);
    document.body.style.transform =
      `translate(${randomBetween(-1, 1) * strength * 14}px, ${randomBetween(-1, 1) * strength * 5}px)`;

    const tear = Math.min(1, Math.max(0, (t - TEAR_FROM_MS) / (TOTAL_MS - TEAR_FROM_MS))) ** 1.6;
    for (const { el, center, width } of tears) {
      const height = width * tear;
      el.style.top = `${center - height / 2}%`;
      el.style.height = `${height}%`;
    }

    if (t >= TOTAL_MS) {
      clearInterval(timer);
      white.style.background = 'white'; // fully white for the hand-over
      openEyePage();
    }
  }, STEP_MS);
}

function openEyePage() {
  location.href = 'eye.html';
}
