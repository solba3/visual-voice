// Answers page: the face filter.
//
// The webcam picture is drawn on two canvases with the answers in between:
//   #scene (behind the answers): the whole camera picture
//   #front (in front of the answers): only the person, cut out, plus the mask
// so the answers float behind the person. Both canvases are mirrored in CSS.
//
// MediaPipe finds the face (Face Landmarker) and which pixels belong to the
// person (Image Segmenter). It runs in the browser: camera frames are never
// uploaded. If MediaPipe can't load, the plain camera picture still shows.
//
// The arrow buttons switch between the face filters without reloading, so
// the answers keep floating where they are.

import { updatePose, drawMask } from './mask.js';
import { updateFace, drawGlitchFace, setGlitchFaceActive } from './glitch-face.js';

const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const PERSON_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';

// The person is found on a small copy of the picture: it's faster, and
// scaling the result back up softens the edge of the cut-out.
const CUTOUT_WIDTH = 256;

const FACE_LOST_MS = 150; // keep the mask this long after losing the face...
const FADE_MS = 250;      // ...then fade it out over this long

const video = document.querySelector('#container video');
const scene = document.getElementById('scene');
const front = document.getElementById('front');
const sceneCtx = scene.getContext('2d');
const frontCtx = front.getContext('2d');

// Each new camera frame is copied here once, and that copy is used for
// face tracking, the cut-out and drawing, so all three always match.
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

const small = document.createElement('canvas');
const smallCtx = small.getContext('2d');
const cutout = document.createElement('canvas');
const cutoutCtx = cutout.getContext('2d');
let cutoutPixels = null;
let hasCutout = false;

let faceLandmarker = null;
let personSegmenter = null;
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
    const { FilesetResolver, FaceLandmarker, ImageSegmenter } =
      await import(`${MEDIAPIPE}/vision_bundle.mjs`);
    const vision = await FilesetResolver.forVisionTasks(`${MEDIAPIPE}/wasm`);

    const [face, person] = await Promise.allSettled([
      createTask(FaceLandmarker, vision, FACE_MODEL, { numFaces: 1 }),
      createTask(ImageSegmenter, vision, PERSON_MODEL, {
        outputConfidenceMasks: true,
        outputCategoryMask: false
      })
    ]);

    if (face.status === 'fulfilled') faceLandmarker = face.value;
    else console.error('Face tracking is unavailable:', face.reason);

    if (person.status === 'fulfilled') personSegmenter = person.value;
    else console.error('Person cut-out is unavailable:', person.reason);
  } catch (err) {
    console.error('MediaPipe could not load:', err);
  }
}

// ---- Each frame ----

function matchVideoSize() {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (scene.width === width && scene.height === height) return;
  scene.width = front.width = still.width = width;
  scene.height = front.height = still.height = height;
  small.width = cutout.width = CUTOUT_WIDTH;
  small.height = cutout.height = Math.round((CUTOUT_WIDTH * height) / width);
  cutoutPixels = cutoutCtx.createImageData(cutout.width, cutout.height);
  hasCutout = false;
}

// Finds the face and the person in the current still.
function analyse(now) {
  if (faceLandmarker) {
    const result = faceLandmarker.detectForVideo(still, now);
    if (result.faceLandmarks.length > 0) {
      updatePose(result.faceLandmarks[0], scene.width, scene.height, now);
      updateFace(result.faceLandmarks[0], scene.width, scene.height, now);
      lastFaceAt = now;
    }
  }

  if (personSegmenter) {
    smallCtx.drawImage(still, 0, 0, small.width, small.height);
    personSegmenter.segmentForVideo(small, now, (result) => {
      // How sure the model is that each pixel is the person, from 0 to 1.
      const confidence = result.confidenceMasks[0].getAsFloat32Array();
      const pixels = cutoutPixels.data;
      for (let i = 0; i < confidence.length; i++) {
        // Below 0.3 counts as background, above 0.7 as person, blended between.
        const t = Math.min(1, Math.max(0, (confidence[i] - 0.3) / 0.4));
        pixels[i * 4 + 3] = t * 255;
      }
      cutoutCtx.putImageData(cutoutPixels, 0, 0);
      hasCutout = true;
    });
  }
}

function draw(now) {
  const { width, height } = scene;

  // Behind the answers: the whole picture.
  sceneCtx.drawImage(still, 0, 0);

  // In front of the answers: just the person...
  frontCtx.clearRect(0, 0, width, height);
  if (hasCutout) {
    frontCtx.drawImage(still, 0, 0);
    frontCtx.globalCompositeOperation = 'destination-in';
    frontCtx.drawImage(cutout, 0, 0, width, height);
    frontCtx.globalCompositeOperation = 'source-over';
  }

  // ...and the chosen filter on their face.
  const sinceFace = now - lastFaceAt;
  const opacity = sinceFace < FACE_LOST_MS ? 1 : 1 - (sinceFace - FACE_LOST_MS) / FADE_MS;
  FILTERS[currentFilter].draw(frontCtx, now, opacity);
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
  document.body.classList.add('filter-on'); // the canvases now show the camera
}

requestAnimationFrame(frame);
loadModels();
