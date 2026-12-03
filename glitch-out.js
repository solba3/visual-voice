// Leaves the page with a glitch: the whole window shakes and splits into
// separate red, green and blue copies (which overlap into the other SMPTE
// colour-bar colours: yellow, cyan and magenta) while white tears close
// over it, then the next page opens.
// Used when an answer is grabbed (grab-transition.js) and when the eye page
// goes back to the share page (eye.js).

const SHAKE_MS = 800;         // the glitch builds up to full strength over this long
const TOTAL_MS = 1300;        // then the page is white and the next page opens
const TEAR_FROM_MS = 450;     // white tears start closing over the page here
const STEP_MS = 60;           // the glitch changes this often
const TEARS = 9;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const randomBetween = (min, max) => min + Math.random() * (max - min);

let leaving = false;

// `replace`: true replaces this page in the browser history, so Back
// doesn't come back to it.
export function glitchOut(url, { replace = false } = {}) {
  if (leaving) return;
  leaving = true;
  const go = () => (replace ? location.replace(url) : (location.href = url));

  const white = document.createElement('div');
  white.setAttribute('aria-hidden', 'true');
  Object.assign(white.style, {
    position: 'fixed', inset: '0', zIndex: '30', pointerEvents: 'none', background: 'white', opacity: '0'
  });
  document.body.appendChild(white);

  if (reduceMotion) {
    // No glitch for people who ask for less motion: a fade to white instead.
    white.style.transition = 'opacity 0.6s';
    requestAnimationFrame(() => (white.style.opacity = '1'));
    setTimeout(go, 700);
    return;
  }

  // Red, green and blue copies of the whole page, pulled apart.
  document.body.insertAdjacentHTML('beforeend', `
    <svg width="0" height="0" style="position: absolute" aria-hidden="true">
      <filter id="glitch-split" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red"/>
        <feOffset id="glitch-red" in="red" result="redMoved"/>
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green"/>
        <feOffset id="glitch-green" in="green" result="greenMoved"/>
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue"/>
        <feOffset id="glitch-blue" in="blue" result="blueMoved"/>
        <feBlend in="redMoved" in2="greenMoved" mode="screen" result="redGreen"/>
        <feBlend in="redGreen" in2="blueMoved" mode="screen"/>
      </filter>
    </svg>`);
  const red = document.getElementById('glitch-red');
  const green = document.getElementById('glitch-green');
  const blue = document.getElementById('glitch-blue');
  document.body.style.filter = 'url(#glitch-split)';

  // White tears spread down the screen, widening until they cover it.
  white.style.opacity = '1';
  white.style.background = 'none';
  const spacing = 100 / TEARS;
  const tears = Array.from({ length: TEARS }, (_, i) => {
    const tear = document.createElement('div');
    Object.assign(tear.style, { position: 'absolute', left: '-5%', right: '-5%', background: 'white' });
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
    green.setAttribute('dx', randomBetween(-0.5, 0.5) * split);
    green.setAttribute('dy', randomBetween(-1, 1) * split * 0.4);
    blue.setAttribute('dx', split);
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
      go();
    }
  }, STEP_MS);
}
