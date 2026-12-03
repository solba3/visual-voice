// Answers page: converts positions on the camera picture to window positions.
//
// The camera picture is drawn on a canvas that is mirrored and scaled to
// cover the window (see answers-styles.css), so a point in its pixels lands
// somewhere else on screen. Used to put the camera frame around the face
// (camera-frame.js) and to find what a hand is over (hands.js).

export function canvasToWindow(canvas) {
  const shown = canvas.getBoundingClientRect();
  const scale = Math.max(shown.width / canvas.width, shown.height / canvas.height);
  const cropX = (canvas.width * scale - shown.width) / 2;
  const cropY = (canvas.height * scale - shown.height) / 2;
  return {
    x: (x) => shown.right - (x * scale - cropX), // mirrored
    y: (y) => shown.top + y * scale - cropY,
    scale
  };
}
