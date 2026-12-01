// Answers page: the face filter.
//
// The webcam picture and the chosen face filter are drawn on the #scene
// canvas, behind the floating answers. The canvas is mirrored in CSS.
//
// MediaPipe's Face Landmarker finds the face, and its Hand Landmarker finds
// hands, for grabbing answers (hands.js). It runs in the browser: camera
// frames are never uploaded. If MediaPipe can't load, the plain camera
// picture still shows.
//
// The arrow buttons switch between the face filters without reloading, so
// the answers keep floating where they are.

import { updateEyes, drawPixelEyes } from './pixel-eyes.js';
import { updateFace, drawGlitchFace, setGlitchFaceActive } from './glitch-face.js';
import { updateHands } from './hands.js';

const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

// The filter stays on the face through a single missed frame (on a slow
// computer a moving head can be lost for one frame), and only fades out
// once the face is missed this many frames in a row.
const MISSES_BEFORE_FADE = 2;
const FADE_MS = 250;

const video = document.querySelector('#container video');
const scene = document.getElementById('scene');
const sceneCtx = scene.getContext('2d');

// Each new camera frame is copied here once, and that copy is used for both
// face tracking and drawing, so the filter always matches the picture.
const still = document.createElement('canvas');
const stillCtx = still.getContext('2d');

// ---- The face filters ----

const FILTERS = [
  {
    name: 'Pixel eyes', // pixel-eyes.js
    draw: (ctx, now, opacity) => drawPixelEyes(ctx, now, opacity),
    setActive: () => {}
  },
  {
    name: 'Glitch', // glitch-face.js
    draw: (ctx, now) => drawGlitchFace(ctx, still, now),
    setActive: setGlitchFaceActive
  }
];
let currentFilter = 0;
const filterName = document.getElementById('filter-name');

function showFilter(index) {
  FILTERS[currentFilter].setActive(false);
  currentFilter = (index + FILTERS.length) % FILTERS.length;
  FILTERS[currentFilter].setActive(true);
  filterName.textContent = `Filter: ${FILTERS[currentFilter].name}`; // for screen readers
}

document.getElementById('filter-prev').addEventListener('click', () => showFilter(currentFilter - 1));
document.getElementById('filter-next').addEventListener('click', () => showFilter(currentFilter + 1));

let faceLandmarker = null;
let handLandmarker = null;
let lastVideoTime = -1;
let faceMisses = Infinity; // frames in a row without a face
let faceLostAt = -Infinity;
let frameCount = 0;
let reportedError = false;

// ---- Loading MediaPipe ----

async function createTask(TaskClass, vision, modelPath, options) {
  // Try the graphics card first (faster), then fall back to the processor.
  for (const delegate of ['GPU', 'CPU']) {
    try {
      return await TaskClass.createFromOptions(vision, {
        baseOptions: { modelAssetPath: modelPath, delegate },
        runningMode: 'VIDEO',
        ...options
      });
    } catch (err) {
      if (delegate === 'CPU') throw err;
    }
  }
}

async function loadModels() {
  try {
    const { FilesetResolver, FaceLandmarker, HandLandmarker } =
      await import(`${MEDIAPIPE}/vision_bundle.mjs`);
    const vision = await FilesetResolver.forVisionTasks(`${MEDIAPIPE}/wasm`);

    const [face, hand] = await Promise.allSettled([
      createTask(FaceLandmarker, vision, FACE_MODEL, { numFaces: 1 }),
      createTask(HandLandmarker, vision, HAND_MODEL, {
        numHands: 2,
        // Stricter than MediaPipe's default 0.5, so unclear hands are dropped.
        minHandDetectionConfidence: 0.7,
        minHandPresenceConfidence: 0.7
      })
    ]);

    if (face.status === 'fulfilled') faceLandmarker = face.value;
    else console.error('Face tracking is unavailable:', face.reason);

    if (hand.status === 'fulfilled') handLandmarker = hand.value;
    else console.error('Hand tracking is unavailable:', hand.reason);
  } catch (err) {
    console.error('MediaPipe could not load:', err);
  }
}

// ---- Each frame ----

function matchVideoSize() {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (scene.width === width && scene.height === height) return;
  scene.width = still.width = width;
  scene.height = still.height = height;
}

// Finds the face and hands in the current still.
function analyse(now) {
  if (faceLandmarker) {
    const result = faceLandmarker.detectForVideo(still, now);
    if (result.faceLandmarks.length > 0) {
      updateEyes(result.faceLandmarks[0], scene.width, scene.height);
      updateFace(result.faceLandmarks[0], scene.width, scene.height, now);
      faceMisses = 0;
    } else if (++faceMisses === MISSES_BEFORE_FADE) {
      faceLostAt = now;
    }
  }

  // Hands are checked every other frame, which keeps face tracking quick;
  // they stop counting once an answer has been grabbed (grab-transition.js).
  frameCount++;
  if (handLandmarker && !grabbed() && frameCount % 2 === 0) {
    updateHands(handLandmarker.detectForVideo(still, now), scene, now);
  }
}

const grabbed = () => document.documentElement.hasAttribute('data-grabbed');

function draw(now) {
  // The camera picture, then the chosen filter on the face.
  sceneCtx.drawImage(still, 0, 0);
  const opacity = faceMisses < MISSES_BEFORE_FADE ? 1 : 1 - (now - faceLostAt) / FADE_MS;
  FILTERS[currentFilter].draw(sceneCtx, now, opacity);

  // After a grab, the picture breaks into slices that jump sideways.
  if (grabbed()) {
    const { width, height } = scene;
    for (let y = 0; y < height;) {
      const h = Math.min(height - y, 8 + Math.random() * 60);
      if (Math.random() < 0.6) {
        sceneCtx.drawImage(scene, 0, y, width, h, (Math.random() - 0.5) * width * 0.15, y, width, h);
      }
      y += h;
    }
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  if (video.readyState < 2 || !video.videoWidth) return; // camera not ready yet
  if (document.documentElement.hasAttribute('data-covered')) return; // reply covers the page (response.js)

  matchVideoSize();
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    stillCtx.drawImage(video, 0, 0, still.width, still.height);
    try {
      analyse(now);
    } catch (err) {
      if (!reportedError) console.error('Face filter error:', err);
      reportedError = true;
    }
  }
  draw(now);
  document.body.classList.add('filter-on'); // the canvas now shows the camera
}

requestAnimationFrame(frame);
loadModels();
