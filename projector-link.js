// Share page: sends everything after a submit to a second window on the
// projector (for a two-screen setup in Chrome).
//
// The projector window runs the Answers page and the eye page
// (projector-screen.js); the two windows talk over a BroadcastChannel.
// When someone submits:
//   - if a projector window is open, it's told to show the reply, and this
//     page stays ready for the next person;
//   - otherwise, on a computer with a second screen, a projector window is
//     opened there (Chrome asks once to "manage windows on all your
//     displays");
//   - otherwise the flow carries on in this window, as on a single screen.

const PROJECTOR_CHANNEL = 'visual-voice-projector';
const PROJECTOR_WINDOW = 'visual-voice-projector';
const PROJECTOR_TIMEOUT_MS = 5000; // the projector window says it's there every 2 s

const projectorChannel = 'BroadcastChannel' in window ? new BroadcastChannel(PROJECTOR_CHANNEL) : null;
let projectorSeenAt = -Infinity;

if (projectorChannel) {
  projectorChannel.addEventListener('message', (event) => {
    if (event.data === 'projector-here') projectorSeenAt = performance.now();
  });
  projectorChannel.postMessage('ping'); // an open projector window answers straight away
}

function projectorConnected() {
  return performance.now() - projectorSeenAt < PROJECTOR_TIMEOUT_MS;
}

// The screens attached to this computer (Chrome's Window Management API).
// Asked for early, when someone first clicks into the text box, so that by
// the time they submit the permission is settled and the window can open
// straight away. It's only asked once per browser: allow it while setting up.
let screenDetails = null;

async function findScreens() {
  if (screenDetails || !('getScreenDetails' in window)) return screenDetails;
  try {
    screenDetails = await window.getScreenDetails();
  } catch {
    screenDetails = null; // not allowed, or not supported
  }
  return screenDetails;
}

// Shows the reply on the projector. Returns false if there's no projector
// to show it on, so the caller can carry on in this window instead.
async function showOnProjector() {
  if (projectorConnected()) {
    projectorChannel.postMessage('submitted');
    return true;
  }

  // No projector window yet: open one filling the other screen.
  const details = await findScreens();
  const other = details?.screens.find((screen) => screen !== details.currentScreen);
  if (!other) return false;
  const opened = window.open(
    'answers.html?projector#response',
    PROJECTOR_WINDOW,
    `left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`
  );
  return Boolean(opened);
}
