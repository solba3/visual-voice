// Share page: saves submitted answers and shows floating affirmations.
// Needs storage.js and projector-link.js loaded first.

const form = document.getElementById('share-form');
const field = document.getElementById('struggle');
const sendButton = document.getElementById('send');

// The send button only shows once something has been typed.
function updateSendButton() {
  sendButton.hidden = field.value.trim() === '';
}
field.addEventListener('input', updateSendButton);
window.addEventListener('pageshow', updateSendButton); // e.g. coming back with Back

// On a two-screen setup, find the screens early (see projector-link.js).
field.addEventListener('focus', findScreens, { once: true });

// Save the answer in this browser, then show the reply, which leads into
// the webcam view: on the projector if there is one (this page then stays
// ready for the next person), otherwise in this window.
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const text = field.value.trim();
  if (!text) return; // skip empty submissions
  saveAnswer(text);
  form.reset(); // clears the box for the next person, and so going back doesn't show it ready to send twice
  updateSendButton();
  if (await showOnProjector()) return;
  location.href = 'answers.html#response';
});

const lines = [
  "You don't have to be afraid anymore",
  "Your fears are valid",
  "You always have a point",
  "You are strong",
  "You are brave"
];

const FADE_MS = 500;    // matches the CSS transition
const VISIBLE_MS = 1000; // time fully on screen

const affirmation = document.getElementById('affirmation');
let index = 0;

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function showNextLine() {
  affirmation.textContent = lines[index];
  index = (index + 1) % lines.length;

  // Random size from 12px to 16px.
  affirmation.style.fontSize = Math.round(randomBetween(12, 16)) + 'px';

  // Random position that keeps the whole line inside the window.
  const maxLeft = Math.max(0, window.innerWidth - affirmation.offsetWidth);
  const maxTop = Math.max(0, window.innerHeight - affirmation.offsetHeight);
  affirmation.style.left = randomBetween(0, maxLeft) + 'px';
  affirmation.style.top = randomBetween(0, maxTop) + 'px';

  affirmation.style.opacity = 1;
  setTimeout(() => {
    affirmation.style.opacity = 0;
    setTimeout(showNextLine, FADE_MS);
  }, FADE_MS + VISIBLE_MS);
}

showNextLine();
