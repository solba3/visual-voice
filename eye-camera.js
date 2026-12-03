// Eye page: the webcam, cropped to follow the person's face, for the red
// pupil (eye.js puts it inside the red, with the red laid over it).
//
// The camera starts as the eye page opens (the eye is closed at first, so
// there's time). MediaPipe's Face Landmarker finds the face in each camera
// frame, and the crop glides to keep it centred and filling the pupil.
// Everything runs in the browser; camera frames are never uploaded. If the
// camera or the face tracking isn't available, draw() reports it, and the
// red pupil is shown as drawn.

const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const FACE_ROOM = 1.7;    // the crop is this many times the face's size, so the whole head fits
const FOLLOW_MS = 180;    // how smoothly the crop follows the face

const video = document.createElement('video');
video.muted = true;
video.playsInline = true;

let faceLandmarker = null;
let crop = null;          // smoothed { x, y, size } in camera pixels (a square)
let lastVideoTime = -1;
let lastStepAt = 0;

async function startCamera() {
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
    await video.play();
  } catch (err) {
    console.error('The camera could not start on the eye page:', err);
  }
}

async function startFaceTracking() {
  try {
    const { FilesetResolver, FaceLandmarker } = await import(`${MEDIAPIPE}/vision_bundle.mjs`);
    const vision = await FilesetResolver.forVisionTasks(`${MEDIAPIPE}/wasm`);
    for (const delegate of ['GPU', 'CPU']) {
      try {
        faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_MODEL, delegate },
          runningMode: 'VIDEO',
          numFaces: 1
        });
        return;
      } catch (err) {
        if (delegate === 'CPU') throw err;
      }
    }
  } catch (err) {
    console.error('Face tracking is unavailable on the eye page:', err);
  }
}

// Where the crop should be: around the face if one is found, otherwise the
// middle of the picture.
function targetCrop(now) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const whole = Math.min(vw, vh);
  let target = { x: (vw - whole) / 2, y: (vh - whole) / 2, size: whole };
  if (faceLandmarker && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const face = faceLandmarker.detectForVideo(video, now).faceLandmarks[0];
    if (face) {
      const xs = face.map((p) => p.x * vw);
      const ys = face.map((p) => p.y * vh);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const size = Math.min(whole, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * FACE_ROOM);
      target = {
        x: Math.min(Math.max(cx - size / 2, 0), vw - size),
        y: Math.min(Math.max(cy - size / 2, 0), vh - size),
        size
      };
    } else if (crop) {
      target = crop; // face lost for a moment: stay put
    }
  } else if (crop) {
    target = crop; // no new camera frame yet
  }
  return target;
}

// Draws the face crop, mirrored, into the square at (x, y) of `size` on ctx.
// Returns false if the camera isn't running.
export function drawFace(ctx, x, y, size) {
  if (video.readyState < 2 || !video.videoWidth) return false;
  const now = performance.now();
  const target = targetCrop(now);
  if (!crop) {
    crop = { ...target };
  } else {
    const t = 1 - Math.exp(-(now - lastStepAt) / FOLLOW_MS);
    crop.x += (target.x - crop.x) * t;
    crop.y += (target.y - crop.y) * t;
    crop.size += (target.size - crop.size) * t;
  }
  lastStepAt = now;

  ctx.save();
  ctx.translate(x + size, y);
  ctx.scale(-1, 1); // mirrored, like a mirror
  ctx.drawImage(video, crop.x, crop.y, crop.size, crop.size, 0, 0, size, size);
  ctx.restore();
  return true;
}

export function startEyeCamera() {
  startCamera();
  startFaceTracking();
}
