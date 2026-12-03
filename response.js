// Answers page: the reply shown after someone submits an answer.
//
// The share page opens answers.html#response after saving an answer. This
// shows "Thinking..." for 5 seconds, types out the reply, and once it reaches
// the last sentence the whole reply starts glitching, then tears apart to
// show the webcam view underneath (which has been loading meanwhile).
//
// Wrapped in a function so its names don't clash with the page's other scripts.
(() => {
  if (location.hash !== '#response') return;

  const THINKING_MS = 5000;
  const TYPE_MS = 45;                                      // per letter
  const PAUSE_AFTER = { '.': 280, '!': 280, ',': 140, '\n': 600 };
  const REPLY =
    "I'm sorry to hear you're going through these troubles ❤️. I care about you and your wellbeing.\n" +
    "Just remember to take care of yourself. Your concerns are always valid! \n" +
    "Tell me more about your problems. Don't worry. Your secrets are safe with me...";
  const GLITCH_FROM = REPLY.indexOf('Your secrets');      // the last sentence
  const GLITCH_RAMP_MS = 2500;  // the glitch builds up to full strength over this long
  const TEAR_MS = 1600;         // after the last letter: the reply tears away
  const GLITCH_STEP_MS = 70;    // the glitch changes this often
  const STRIPS = 16;            // horizontal slices of the reply that shift around
  const GAPS = 7;               // tears that open to show the webcam

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const overlay = document.getElementById('response');
  const content = document.getElementById('response-content');
  const thinking = document.getElementById('thinking');
  const reply = document.getElementById('reply');
  const replyForScreenReaders = document.getElementById('reply-for-screen-readers');

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const randomBetween = (min, max) => min + Math.random() * (max - min);

  // Splits text into the letters people see, keeping emoji like ❤️ whole.
  function letters(text) {
    if (typeof Intl.Segmenter === 'function') {
      return Array.from(new Intl.Segmenter().segment(text), (part) => part.segment);
    }
    return Array.from(text);
  }

  // While the reply covers the page, keyboard users can't reach the
  // buttons hidden underneath it.
  const underneath = [...document.body.children].filter((el) => el !== overlay);
  underneath.forEach((el) => (el.inert = true));

  // While the reply fully covers the page, the face filter (filter.js)
  // pauses its work, so the typing stays smooth. It starts again when the
  // glitch begins and the webcam starts to show through.
  document.documentElement.dataset.covered = '';
  const uncover = () => delete document.documentElement.dataset.covered;

  function finish() {
    uncover();
    overlay.remove();
    underneath.forEach((el) => (el.inert = false));
    // So reloading the page shows the webcam view, not the reply again.
    history.replaceState(null, '', location.pathname + location.search);
  }

  // ---- The glitch ----

  let strips = [];
  let gaps = [];
  let glitchStart = 0;
  let tearStart = 0;
  let timer = null;
  let lastInvertAt = 0;

  function startGlitch() {
    glitchStart = performance.now();
    uncover();

    // Copies of the reply, each showing one horizontal slice, that shift
    // sideways independently.
    let top = 0;
    for (let i = 0; i < STRIPS; i++) {
      const bottom = i === STRIPS - 1 ? 100 : Math.min(100, top + randomBetween(2, 12));
      const strip = content.cloneNode(true);
      strip.removeAttribute('id');
      strip.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      strip.setAttribute('aria-hidden', 'true');
      strip.style.clipPath = `inset(${top}% 0 ${100 - bottom}% 0)`;
      overlay.appendChild(strip);
      strips.push({ el: strip, text: strip.querySelector('[data-reply]') });
      top = bottom;
      if (top >= 100) break;
    }

    // Where the tears will open (spread down the whole screen) and how wide
    // each gets, so that when fully open they leave nothing of the reply.
    const spacing = 100 / GAPS;
    gaps = Array.from({ length: GAPS }, (_, i) => ({
      center: (i + Math.random()) * spacing,
      width: randomBetween(1.4, 2.2) * spacing
    }));

    timer = setInterval(stepGlitch, GLITCH_STEP_MS);
  }

  function stepGlitch() {
    const now = performance.now();
    const strength = Math.min(1, (now - glitchStart) / GLITCH_RAMP_MS);
    // How far the tears have opened: a little while typing, then all the way.
    const tear = tearStart ? 0.15 + 0.85 * Math.min(1, (now - tearStart) / TEAR_MS) ** 2 : 0.15 * strength;

    // Slices of the reply jump sideways.
    for (const strip of strips) {
      strip.text.textContent = reply.textContent;
      const shift = Math.random() < strength * 0.5 ? randomBetween(-1, 1) * strength * 12 : 0;
      strip.el.style.transform = `translateX(${shift}vw)`;
      strip.el.style.filter = '';
    }

    // Now and then one thin slice flips black and white (rarely, and never
    // the whole screen, so it doesn't flash).
    if (now - lastInvertAt > 400 && Math.random() < strength * 0.5) {
      strips[Math.floor(Math.random() * strips.length)].el.style.filter = 'invert(1)';
      lastInvertAt = now;
    }

    // Red and cyan copies of the text pulled apart, and a little shake.
    const split = strength * randomBetween(2, 8);
    overlay.style.textShadow =
      `${-split}px 0 rgba(255, 0, 90, 0.8), ${split}px 0 rgba(0, 220, 255, 0.8)`;
    overlay.style.transform =
      `translate(${randomBetween(-1, 1) * strength * 6}px, ${randomBetween(-1, 1) * strength * 2}px)`;

    // Tears that show the webcam through the reply. They widen steadily
    // rather than jumping around.
    const holes = gaps.map((gap) => {
      const center = gap.center + randomBetween(-0.6, 0.6);
      const half = (gap.width * tear) / 2;
      return [Math.max(0, center - half), Math.min(100, center + half)];
    });
    const mask = tearMask(holes);
    overlay.style.maskImage = mask;
    overlay.style.webkitMaskImage = mask;
  }

  // A top-to-bottom gradient that's see-through inside each hole.
  function tearMask(holes) {
    holes.sort((a, b) => a[0] - b[0]);
    const stops = [];
    let y = 0;
    for (const [start, end] of holes) {
      if (end <= y) continue;
      if (start > y) stops.push(`black ${y}%`, `black ${start}%`);
      stops.push(`transparent ${Math.max(y, start)}%`, `transparent ${end}%`);
      y = end;
    }
    if (y < 100) stops.push(`black ${y}%`, 'black 100%');
    return `linear-gradient(to bottom, ${stops.join(', ')})`;
  }

  async function tearAway() {
    if (reduceMotion) {
      // No glitch for people who ask for less motion: a gentle fade instead.
      uncover();
      await sleep(800);
      overlay.style.transition = 'opacity 1s';
      overlay.style.opacity = '0';
      await sleep(1000);
    } else {
      tearStart = performance.now();
      await sleep(TEAR_MS);
      clearInterval(timer);
    }
    finish();
  }

  // ---- The sequence ----

  async function run() {
    await sleep(THINKING_MS);
    thinking.hidden = true;
    reply.hidden = false;
    replyForScreenReaders.textContent = REPLY.replace('\n', ' ');

    let typed = '';
    for (const letter of letters(REPLY)) {
      if (typed.length >= GLITCH_FROM && !glitchStart && !reduceMotion) startGlitch();
      typed += letter;
      reply.textContent = typed;
      await sleep(PAUSE_AFTER[letter] ?? TYPE_MS);
    }
    await tearAway();
  }

  run();
})();
