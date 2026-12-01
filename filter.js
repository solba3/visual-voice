// Answers page: the face filter.
//
// The webcam picture and the chosen face filter are drawn on the #scene
// canvas, behind the floating answers. The canvas is mirrored in CSS.
//
// MediaPipe's Face Landmarker finds the face. It runs in the browser: camera
// frames are never uploaded. If MediaPipe can't load, the plain camera
// picture still shows.
//
// The arrow buttons switch between the face filters without reloading, so
// the answers keep floating where they are.

import { updatePose, drawMask } from './mask.js';
import { updateFace, drawGlitchFace, setGlitchFaceActive } from './glitch-face.js';

const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const FACE_LOST_MS = 150; // keep the mask this long after losing the face...
const FADE_MS = 250;      // ...then fade it out over this long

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
    name: 'Smiley mask', // mask.js
    draw: (ctx, now, opacity) => drawMask(ctx, now, opacity),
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
let lastVideoTime = -1;
let lastFaceAt = -Infinity;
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
    const { FilesetResolver, FaceLandmarker } = await import(`${MEDIAPIPE}/vision_bundle.mjs`);
    const vision = await FilesetResolver.forVisionTasks(`${MEDIAPIPE}/wasm`);
    faceLandmarker = await createTask(FaceLandmarker, vision, FACE_MODEL, { numFaces: 1 });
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

// Finds the face in the current still.
function analyse(now) {
  if (faceLandmarker) {
    const result = faceLandmarker.detectForVideo(still, now);
    if (result.faceLandmarks.length > 0) {
      updatePose(result.faceLandmarks[0], scene.width, scene.height, now);
      updateFace(result.faceLandmarks[0], scene.width, scene.height, now);
      lastFaceAt = now;
    }
  }
}

function draw(now) {
  // The camera picture, then the chosen filter on the face.
  sceneCtx.drawImage(still, 0, 0);
  const sinceFace = now - lastFaceAt;
  const opacity = sinceFace < FACE_LOST_MS ? 1 : 1 - (sinceFace - FACE_LOST_MS) / FADE_MS;
  FILTERS[currentFilter].draw(sceneCtx, now, opacity);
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
