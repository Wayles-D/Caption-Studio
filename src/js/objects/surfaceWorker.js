/**
 * THE SURFACE TRACKER'S WORKER (V2.9.70) — OpenCV.js (Apache-2.0, ~10 MB)
 * loads here, off the page, and only the first time a surface is tracked.
 * It runs one step at a time (shared/objects/surfaceTracker.js's
 * createSurfaceStep): frame A, frame B and the corners in A → the corners in B.
 *
 *   in   { id, prev, next, corners }   frames: { data (grey bytes), width, height }
 *   out  { id, result }  |  { id, error }
 *        { ready: true } once OpenCV is in
 */
import cvModule from '@techstark/opencv-js';
import { openCvReady } from '../../../shared/objects/openCvReady.js';
import { createSurfaceStep } from '../../../shared/objects/surfaceTracker.js';

const ready = openCvReady(cvModule).then(({ cv }) => {
  self.postMessage({ ready: true });
  return createSurfaceStep(cv);
});

self.onmessage = async (e) => {
  const { id, prev, next, corners, carry, exclude } = e.data || {};
  try {
    const step = await ready;
    self.postMessage({ id, result: step(prev, next, corners, carry, exclude) });
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) });
  }
};
