/**
 * The fine edge (shared/objects/matteCore.js), in a worker of its own (V2.9.81).
 *
 * It works on frame N while the follow model is already on frame N+1, and a
 * small pool of these spreads the frames over the device's cores
 * (mattePool.js). Since V2.9.96 it is plain arithmetic: no model to load.
 *
 * Protocol: {id, rgba, width, height, coarse, coarseWidth, coarseHeight, steady}
 *   -> {id, alpha, ms} | {id, error}
 */
import { matteEdge } from '../../../shared/objects/matteCore.js';

self.onmessage = (e) => {
  const { id } = e.data || {};
  try {
    const t0 = performance.now();
    const { alpha } = matteEdge(e.data);
    self.postMessage({ id, alpha, ms: Math.round(performance.now() - t0) }, [alpha.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) });
  }
};
