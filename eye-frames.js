// Eye page: plays the eye-opening animation (an animated PNG) frame by frame,
// and finds the pupil in each frame.
//
// The animation is drawn on a transparent background: the whites of the eye
// are the only filled area, and the pupil is the see-through hole inside
// them. eye.js draws the black pupil with the answer *behind* each frame,
// cut to the shape of that hole, so the eyelids cover and reveal it.
//
// Frames are read with Chrome's ImageDecoder, which gives each frame and how
// long it shows, so the page knows exactly when the animation ends.

const FIND_WIDTH = 480;      // the pupil is found on a copy of each frame at most this wide (fast, and thin strokes stay unbroken)
const SEE_THROUGH = 128;     // alpha below this counts as see-through
const MIN_PUPIL = 0.0005;    // ignore enclosed specks smaller than this share of the frame...
const MIN_THICKNESS = 0.035; // ...and thin slivers (like gaps between brush strands in a stroke):
                             // a pupil must average at least this share of the frame's height in thickness
const GROW = 2;              // grow the found hole by this many (search-size) pixels, to tuck under its outline

// Opens the animation at `url`. Resolves to null if it's missing or this
// browser can't read it frame by frame (eye.js then draws its own eye).
export async function openAnimation(url) {
  if (!('ImageDecoder' in window)) return null;
  try {
    if (!(await ImageDecoder.isTypeSupported('image/png'))) return null;
    const response = await fetch(url);
    if (!response.ok) return null;
    const decoder = new ImageDecoder({ data: response.body, type: 'image/png' });
    await decoder.tracks.ready;
    await decoder.completed;
    const frameCount = decoder.tracks.selectedTrack.frameCount;
    const first = await decoder.decode({ frameIndex: 0 });
    const width = first.image.displayWidth;
    const height = first.image.displayHeight;
    const frameMs = (first.image.duration ?? 0) / 1000 || 1000 / 24;
    first.image.close();
    return {
      frameCount,
      width,
      height,
      // How long the whole animation plays (assuming even frame timings).
      totalMs: frameCount * frameMs,
      // Frame i as an image to draw (close() it when done), and how long it shows.
      async frame(i) {
        const { image } = await decoder.decode({ frameIndex: i });
        return { image, durationMs: (image.duration ?? 0) / 1000 || 1000 / 24 };
      }
    };
  } catch {
    return null;
  }
}

const work = document.createElement('canvas');
const workCtx = work.getContext('2d', { willReadFrequently: true });

// Finds the pupil: the largest see-through area that's enclosed (can't be
// reached from the frame's edges without crossing the drawing) and isn't
// just a thin sliver inside a brush stroke. Returns
// null while the eye is closed, else { mask, x, y, radius } where mask is a
// small canvas of the hole (stretch it over the whole frame to use it) and
// x, y, radius are in frame pixels.
export function findPupil(image, width, height) {
  const scale = Math.min(1, FIND_WIDTH / width);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  work.width = w;
  work.height = h;
  workCtx.clearRect(0, 0, w, h);
  workCtx.drawImage(image, 0, 0, w, h);
  const pixels = workCtx.getImageData(0, 0, w, h).data;

  // 0 = drawing, 1 = see-through and enclosed (for now), 2 = see-through and reachable from the edge
  const state = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) state[i] = pixels[i * 4 + 3] < SEE_THROUGH ? 1 : 0;
  const stack = [];
  const reach = (i) => { if (state[i] === 1) { state[i] = 2; stack.push(i); } };
  for (let x = 0; x < w; x++) { reach(x); reach((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { reach(y * w); reach(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    if (x > 0) reach(i - 1);
    if (x < w - 1) reach(i + 1);
    if (i >= w) reach(i - w);
    if (i < w * (h - 1)) reach(i + w);
  }

  // The enclosed areas left over; keep the biggest that's thick enough.
  let best = null;
  const label = new Int32Array(w * h);
  let next = 1;
  for (let start = 0; start < w * h; start++) {
    if (state[start] !== 1 || label[start]) continue;
    const id = next++;
    const pixelsIn = [];
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      pixelsIn.push(i);
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && state[j] === 1 && !label[j]) { label[j] = id; stack.push(j); }
      }
    }
    let left = w;
    let right = 0;
    for (const i of pixelsIn) {
      const x = i % w;
      if (x < left) left = x;
      if (x > right) right = x;
    }
    const thickness = pixelsIn.length / (right - left + 1); // average height across its width
    if (thickness < h * MIN_THICKNESS) continue;
    if (!best || pixelsIn.length > best.length) best = pixelsIn;
  }
  if (!best || best.length < w * h * MIN_PUPIL) return null;

  // Its middle and size, and a mask of it grown a little.
  let sx = 0;
  let sy = 0;
  let minX = w, maxX = 0, minY = h, maxY = 0;
  const inside = new Uint8Array(w * h);
  for (const i of best) {
    const x = i % w;
    const y = (i - x) / w;
    sx += x; sy += y;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    inside[i] = 1;
  }
  const mask = document.createElement('canvas');
  mask.width = w;
  mask.height = h;
  const maskCtx = mask.getContext('2d');
  const maskPixels = maskCtx.createImageData(w, h);
  for (let y = Math.max(0, minY - GROW); y <= Math.min(h - 1, maxY + GROW); y++) {
    for (let x = Math.max(0, minX - GROW); x <= Math.min(w - 1, maxX + GROW); x++) {
      let near = false;
      for (let dy = -GROW; dy <= GROW && !near; dy++) {
        for (let dx = -GROW; dx <= GROW && !near; dx++) {
          const xx = x + dx, yy = y + dy;
          near = xx >= 0 && yy >= 0 && xx < w && yy < h && inside[yy * w + xx] === 1;
        }
      }
      if (near) maskPixels.data[(y * w + x) * 4 + 3] = 255;
    }
  }
  maskCtx.putImageData(maskPixels, 0, 0);

  return {
    mask,
    x: (sx / best.length + 0.5) / scale,
    y: (sy / best.length + 0.5) / scale,
    // Big enough to cover the whole hole, even while it's only half open.
    radius: (Math.max(maxX - minX, maxY - minY) / 2 + 1 + GROW) / scale
  };
}
