// Answers page and eye page: running as the projector window.
//
// A window becomes the projector window when it's opened with ?projector
// in its address (the share page does this, or open
// answers.html?projector yourself on the projector). It stays one for as
// long as the window is open, across pages. It then:
//   - tells the share page it's there (projector-link.js), every 2 s;
//   - starts the reply (answers.html#response) whenever someone submits on
//     the share page, even if it's in the middle of the flow;
//   - after the eye page, goes back to the Answers page instead of the share
//     page, which stays on the laptop (eye.js reads isProjector).

const PROJECTOR_CHANNEL = 'visual-voice-projector';
const ANNOUNCE_MS = 2000;

function readFlag() {
  try {
    if (new URLSearchParams(location.search).has('projector')) {
      sessionStorage.setItem('projector', '1'); // kept for this window only
      history.replaceState(null, '', location.pathname + location.hash); // tidy the address
    }
    return sessionStorage.getItem('projector') === '1';
  } catch {
    return false;
  }
}

export const isProjector = readFlag();

function showReply() {
  const reply = new URL('answers.html#response', location.href);
  if (location.pathname === reply.pathname) {
    // Already on the Answers page: changing only the #part wouldn't reload
    // it, so set the address and reload to start the reply from the top.
    history.replaceState(null, '', reply);
    location.reload();
  } else {
    location.href = reply.href;
  }
}

if (isProjector && 'BroadcastChannel' in window) {
  const channel = new BroadcastChannel(PROJECTOR_CHANNEL);
  const announce = () => channel.postMessage('projector-here');
  channel.addEventListener('message', (event) => {
    if (event.data === 'ping') announce();
    if (event.data === 'submitted') showReply();
  });
  announce();
  setInterval(announce, ANNOUNCE_MS);
}
