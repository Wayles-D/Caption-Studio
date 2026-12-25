/**
 * OpenCV.js (@techstark/opencv-js) is ready only once its WebAssembly has
 * started. Its module object is also "thenable" (it has its own `then`), so
 * resolving a promise WITH it waits forever: it is handed back wrapped,
 * `{ cv }`, by the one loader the worker and the tests share.
 */
export function openCvReady(mod) {
  return new Promise((resolve) => {
    if (mod?.Mat) { resolve({ cv: mod }); return; }
    const prior = mod.onRuntimeInitialized;
    mod.onRuntimeInitialized = () => {
      if (typeof prior === 'function') prior();
      resolve({ cv: mod });
    };
  });
}
