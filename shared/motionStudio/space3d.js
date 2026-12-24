/**
 * 3D IN MOTION STUDIO (V2.9.65) — parts placed and turned in depth, and a
 * camera that moves round them (After Effects' 3D layers and camera).
 *
 * Every part is still a FLAT drawing (its shape, text or picture); in 3D its
 * flat plane is placed in space: moved (x, y, and z = depth, + away from the
 * viewer), tilted (rotateX: + tips the top away; rotateY: + swings the right
 * side away), turned in its own plane (rotation), sized; a part inside
 * another is placed in its parent's space, so a group turns in 3D with
 * everything inside it.
 *
 *   world3 = parent.world3 · T(x, y, z) · Rx · Ry · Rz · Skew · S · T(-anchor)
 *
 * The CAMERA (a part of kind 'camera', never drawn) looks at the point
 * (x, y) of the scene from straight in front, `distance` away: its z pushes
 * it in (+ closer), rotateX / rotateY / rotation tilt, turn and roll it
 * round the point it looks at (an orbit), and camera.perspective is its lens
 * (0 nearly flat, 100 wide-angle; the same scale as captions' 3D). With no
 * camera, a default one looks at the middle of the scene, so a part at depth
 * 0, untilted, is drawn exactly where it always was.
 *
 * A flat plane seen through a pinhole camera is a homography (3×3, row-major,
 * maps [x, y, 1]): what render.js draws with. When it has no perspective in
 * it (nothing tilted toward the camera), it is an ordinary 2D matrix and the
 * part is drawn the normal, fast way.
 */
import { perspectiveDistance } from '../transform3d.js';

export const TRANSFORM_3D_FIELDS = ['rotateX', 'rotateY', 'z'];
export const TRANSFORM_3D_DEFAULTS = { rotateX: 0, rotateY: 0, z: 0 };
export const CAMERA_DEFAULTS = { perspective: 50 };
/** Tilts are kept short of edge-on, where a plane would fold away to a line. */
export const MAX_TILT = 89;

// 4×4 row-major matrices on column vectors [x, y, z, 1].
export const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function mul4(a, b) {
  const o = new Array(16);
  for (let r = 0; r < 4; r += 1) for (let c = 0; c < 4; c += 1) {
    o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c];
  }
  return o;
}
const T4 = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
const rad = (d) => (d * Math.PI) / 180;
const RX = (deg) => { const c = Math.cos(rad(deg)); const s = Math.sin(rad(deg)); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1]; };
const RY = (deg) => { const c = Math.cos(rad(deg)); const s = Math.sin(rad(deg)); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1]; };
const RZ = (deg) => { const c = Math.cos(rad(deg)); const s = Math.sin(rad(deg)); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
const tilt = (v) => Math.max(-MAX_TILT, Math.min(MAX_TILT, Number(v) || 0));
const tiltY = (v) => Number(v) || 0; // turning sideways goes all the way round (a card flip)

/** A 2D matrix [a, b, c, d, e, f] as a 4×4 acting in the plane (z kept). */
export const from2d = (m) => [m[0], m[2], 0, m[4], m[1], m[3], 0, m[5], 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * A part's own placement: its 2D local matrix (move, turn, skew, size,
 * anchor) with depth and tilt put between the move and the rest.
 */
export function local3(tr, local2d) {
  // local2d = T(x, y) · rest: take the move out, put it back with depth and the tilts.
  const rest = [...from2d(local2d)];
  rest[3] -= tr.x; rest[7] -= tr.y;
  // (+z is away from the viewer, so + on a tilt turns that edge away: the angles go in negated.)
  return mul4(mul4(mul4(T4(tr.x, tr.y, Number(tr.z) || 0), RX(-tilt(tr.rotateX))), RY(-tiltY(tr.rotateY))), rest);
}

/** Whether a part is placed in 3D at all (keys or code included). */
export function nodeIs3d(nd) {
  if (nd.kind === 'camera') return true;
  const tr = nd.transform || {};
  return TRANSFORM_3D_FIELDS.some((k) => (tr[k] !== undefined && tr[k] !== 0) || nd.code?.[`transform.${k}`]);
}
const sceneFlags = new WeakMap();
/** Whether a scene uses 3D anywhere (then every part goes through the camera). */
export function sceneIs3d(scene) {
  if (!scene?.nodes) return false;
  if (!sceneFlags.has(scene)) sceneFlags.set(scene, scene.nodes.some(nodeIs3d));
  return sceneFlags.get(scene);
}

/**
 * The view at a moment: scene space → the frame (scene units), as a 3×4
 * (rows of [x, y, z, 1] → homogeneous [X, Y, W]). `cam` is the camera part
 * resolved ({ tr, world3, camera }) or null for the default camera.
 */
export function viewFor(scene, cam) {
  const W = scene.width; const H = scene.height;
  const f = perspectiveDistance(cam?.camera?.perspective ?? CAMERA_DEFAULTS.perspective, W);
  let target = [W / 2, H / 2, 0];
  let turn = I4; let distance = f;
  if (cam) {
    const w = cam.world3; const ax = cam.tr.anchorX || 0; const ay = cam.tr.anchorY || 0;
    // Its z is how far it has pushed in, not where it looks: taken out of the point it looks at.
    target = [w[0] * ax + w[1] * ay + w[3], w[4] * ax + w[5] * ay + w[7], w[8] * ax + w[9] * ay + w[11] - (Number(cam.tr.z) || 0)];
    // Orbit: tilt, turn and roll round the point it looks at; the inverse turn is the transpose.
    const R = mul4(mul4(RY(-tiltY(cam.tr.rotateY)), RX(-tilt(cam.tr.rotateX))), RZ(Number(cam.tr.rotation) || 0));
    turn = [R[0], R[4], R[8], 0, R[1], R[5], R[9], 0, R[2], R[6], R[10], 0, 0, 0, 0, 1];
    distance = Math.max(f * 0.02, f - (Number(cam.tr.z) || 0));
  }
  const V = mul4(mul4(T4(0, 0, distance), turn), T4(-target[0], -target[1], -target[2]));
  // K: the pinhole, centred on the frame's middle.
  const K = [f, 0, W / 2, 0, 0, f, H / 2, 0, 0, 0, 1, 0];
  const P = new Array(12);
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 4; c += 1) {
    P[r * 4 + c] = K[r * 4] * V[c] + K[r * 4 + 1] * V[4 + c] + K[r * 4 + 2] * V[8 + c] + K[r * 4 + 3] * V[12 + c];
  }
  return { P, f, V };
}

/**
 * The homography of a part's flat plane onto the frame, in canvas pixels:
 * base (scene → canvas) · view · pre (copies, in the plane) · world3, on the
 * plane's points (x, y, 0, 1).
 */
export function planeHomography(base, view, pre, world3) {
  const M = pre ? mul4(from2d(pre), world3) : world3;
  // view.P (3×4) · M, columns 0, 1 and 3.
  const P = view.P; const h = new Array(9);
  const cols = [0, 1, 3];
  for (let r = 0; r < 3; r += 1) for (let j = 0; j < 3; j += 1) {
    const c = cols[j];
    h[r * 3 + j] = P[r * 4] * M[c] + P[r * 4 + 1] * M[4 + c] + P[r * 4 + 2] * M[8 + c] + P[r * 4 + 3] * M[12 + c];
  }
  // base3 · h
  const b = [base[0], base[2], base[4], base[1], base[3], base[5], 0, 0, 1];
  const o = new Array(9);
  for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) o[r * 3 + c] = b[r * 3] * h[c] + b[r * 3 + 1] * h[3 + c] + b[r * 3 + 2] * h[6 + c];
  return o;
}

/**
 * The 2D matrix a homography is, when it has no perspective in it over a
 * region of about `reach` pixels; else null.
 */
export function affineOf(h, reach = 4096) {
  if (!(Math.abs(h[8]) > 1e-12)) return null;
  if ((Math.abs(h[6]) + Math.abs(h[7])) * reach > Math.abs(h[8]) * 1e-6) return null;
  const k = 1 / h[8];
  return [h[0] * k, h[3] * k, h[1] * k, h[4] * k, h[2] * k, h[5] * k];
}

/** How deep a part sits (scene units, + away), for drawing nearer parts on top. */
export function depthOf(world3, ax = 0, ay = 0) {
  return world3[8] * ax + world3[9] * ay + world3[11];
}
