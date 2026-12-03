// Share page: saves submitted answers.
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
