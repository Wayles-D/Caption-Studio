/**
 * THE GRADE IN THE PREVIEW (V2.9.33, shared/grade.js). The video's grade is
 * one 3D table; WebGL 2 looks every pixel of the playing frame up in it, on
 * the graphics card, into a canvas that takes the video's place on the stage
 * (#preview-grade-canvas). The export uses the very same table (FFmpeg's
 * lut3d), so what you see is what exports.
 *
 * The canvas copies the inline placement of whichever player is on screen
 * (the video, the stand-in over a cut, or the picture cut on its own) —
 * the way those players copy each other — so it sits exactly where the video
 * would, with the same crop, turn, fade and Adjust filter (Adjust and the
 * focus flash run after the grade, as in the export). The players themselves
 * are hidden while a grade is on.
 *
 * Painters that draw the video by hand (an object's blur, a scene's speaker
 * background) take gradedFrame(video) instead of the video.
 *
 * COLOUR OVER TIME AND PER PART (V2.9.60, shared/gradeTimeline.js): the
 * grade at the playhead is two tables and a mix (one table and 0 most of the
 * time); the shader mixes the two looks by that amount, as the export's blend
 * does. Tables are baked once per grade and kept for the next frames.
 *
 * No WebGL 2 (very old browsers): the preview shows the video ungraded and
 * says so once; the export still has the grade.
 */
import { appState, subscribe } from '../state.js';
import { bakeGradeLut, GRADE_LUT_SIZE } from '../../../shared/grade.js';
import { gradeStateAt, isGradedAnywhere } from '../../../shared/gradeTimeline.js';
import { getVisiblePlayer, getTimelineTime, getPictureSegments } from '../timelineClock.js';

let canvas = null;
let gl = null;
let program = null;
let videoTex = null;
let lutTex = null;
let lutTexB = null;
let mixLoc = null;
let lutKey = '';
// Baked tables by grade, the latest few (a flow uses two; scrubbing comes back to them).
const baked = new Map();
const KEEP_BAKED = 8;
let failed = false;
let active = false;
let lastFrame = { el: null, time: -1, w: 0, h: 0, key: '' };
let raf = 0;
// Showing the video as shot while a button is held (Compare).
let bypass = false;

const VERT = `#version 300 es
in vec2 p;
out vec2 uv;
void main() { uv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
uniform sampler2D frame;
uniform sampler3D lut;
uniform sampler3D lutB;
uniform float mixB;
uniform float size;
out vec4 color;
void main() {
  vec4 src = texture(frame, uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);
  // Centre of the edge texels: the table's first and last points are exact.
  vec3 at = c * ((size - 1.0) / size) + 0.5 / size;
  vec3 a = texture(lut, at).rgb;
  color = vec4(mixB > 0.0 ? mix(a, texture(lutB, at).rgb, mixB) : a, src.a);
}`;

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
  return s;
}

function setup() {
  if (gl || failed) return !!gl;
  canvas = document.getElementById('preview-grade-canvas');
  if (!canvas) return false;
  try {
    gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error('no webgl2');
    program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('link');
    gl.useProgram(program);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    videoTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, videoTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const table = (unit) => {
      const tex = gl.createTexture();
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_3D, tex);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      ['TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'TEXTURE_WRAP_R'].forEach((w) => gl.texParameteri(gl.TEXTURE_3D, gl[w], gl.CLAMP_TO_EDGE));
      return tex;
    };
    lutTex = table(gl.TEXTURE1);
    lutTexB = table(gl.TEXTURE2);
    gl.uniform1i(gl.getUniformLocation(program, 'frame'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'lut'), 1);
    gl.uniform1i(gl.getUniformLocation(program, 'lutB'), 2);
    mixLoc = gl.getUniformLocation(program, 'mixB');
    gl.uniform1f(mixLoc, 0);
    gl.uniform1f(gl.getUniformLocation(program, 'size'), GRADE_LUT_SIZE);
    return true;
  } catch {
    failed = true;
    gl = null;
    window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: "This browser can't show the colour grade while editing. It is still in the exported video." }));
    return false;
  }
}

/** The colour the preview shows now: { a, b, mix } at the playhead (shared/gradeTimeline.js). */
export const currentGradeState = () => gradeStateAt(appState.videoTransform, getTimelineTime(), getPictureSegments());
let gradedMemo = { vt: undefined, segments: undefined, on: false };
/** Whether any moment of the video is graded (asked on every drawn frame: remembered per change). */
function gradedAnywhere() {
  const vt = appState.videoTransform;
  const segments = getPictureSegments();
  if (gradedMemo.vt !== vt || gradedMemo.segments !== segments) gradedMemo = { vt, segments, on: isGradedAnywhere(vt, segments) };
  return gradedMemo.on;
}
export const gradeIsOn = () => !failed && gradedAnywhere();

/** The grade's table as bytes, baked once and kept. */
const keyOf = new WeakMap();
function tableBytes(grade) {
  // Stored grades keep their object between changes: stringified once each (a LUT is long).
  let key = grade && typeof grade === 'object' ? keyOf.get(grade) : '{}';
  if (key == null) { key = JSON.stringify(grade); keyOf.set(grade, key); }
  let bytes = baked.get(key);
  if (bytes) { baked.delete(key); baked.set(key, bytes); return { key, bytes }; }
  const table = bakeGradeLut(grade || {});
  bytes = new Uint8Array(table.length);
  for (let i = 0; i < table.length; i++) bytes[i] = Math.round(table[i] * 255);
  baked.set(key, bytes);
  while (baked.size > KEEP_BAKED) baked.delete(baked.keys().next().value);
  return { key, bytes };
}

let shownKeys = ['', ''];
function uploadInto(slot, grade) {
  const { key, bytes } = tableBytes(grade);
  if (shownKeys[slot] === key) return key;
  shownKeys[slot] = key;
  // 16-bit float would be finer; 8-bit RGB with linear filtering is what
  // the export's 8-bit video gets too.
  gl.activeTexture(slot ? gl.TEXTURE2 : gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, slot ? lutTexB : lutTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, GRADE_LUT_SIZE, GRADE_LUT_SIZE, GRADE_LUT_SIZE, 0, gl.RGB, gl.UNSIGNED_BYTE, bytes);
  return key;
}

/** The tables and mix for the state; the key says what is drawn. */
function uploadState(state) {
  const a = uploadInto(0, state.a);
  const flowing = !!state.b && state.mix > 0;
  const b = flowing ? uploadInto(1, state.b) : '';
  const mix = flowing ? state.mix : 0;
  gl.uniform1f(mixLoc, mix);
  const key = `${a}|${b}|${mix.toFixed(4)}`;
  if (key !== lutKey) { lutKey = key; lastFrame.key = ''; }
}

/** The player on screen now. */
function shownPlayer() {
  const picture = document.getElementById('preview-video-picture');
  if (picture?.classList.contains('is-showing')) return picture;
  return getVisiblePlayer() || document.getElementById('preview-video');
}

/**
 * The frame UPRIGHT. A phone video is stored sideways with a note to turn it
 * (rotation metadata). <video> and a 2D canvas's drawImage always follow the
 * note; a WebGL upload of the video does not on some browsers and graphics
 * cards (hardware-decoded Chrome/Edge on Windows), which showed a phone video
 * on its side as soon as a colour look was on (24/12/2026). So the frame is
 * drawn into a 2D canvas first, which is upright everywhere, and that is
 * uploaded: one extra copy on the graphics card.
 */
let upright = null;
function uprightFrame(video, w, h) {
  if (!upright) upright = document.createElement('canvas');
  if (upright.width !== w) upright.width = w;
  if (upright.height !== h) upright.height = h;
  const ctx = upright.getContext('2d', { alpha: false });
  ctx.drawImage(video, 0, 0, w, h);
  return upright;
}

/**
 * HOW BIG TO GRADE (V2.9.130): as big as the video is shown, not as big as it
 * is. A 1080x1920 video in a 300 px preview was graded and copied at full
 * size on every frame, which a computer without a strong graphics card shows
 * as lag. In steps, so a zoom does not resize the canvas on every frame, and
 * never above the video's own size. A painter that keeps a larger copy
 * (videoAdjustedCopy) says so, and is remembered for a moment.
 */
const SIZE_STEPS = [0.25, 0.375, 0.5, 0.75, 1];
let asked = { longSide: 0, at: 0 };
function sizeFor(video) {
  const { width, height } = shownPlayer()?.getBoundingClientRect() || { width: 0, height: 0 };
  if (!(width > 0)) return 1; // hidden or not laid out: nothing to go by
  const shown = Math.max(width, height) * (window.devicePixelRatio || 1);
  const copy = performance.now() - asked.at < 1000 ? asked.longSide : 0;
  const need = Math.max(shown, copy) / Math.max(video.videoWidth, video.videoHeight);
  return SIZE_STEPS.find((step) => step >= need) || 1;
}

/**
 * Which picture of the video is on screen, counted by the browser as it shows
 * each one: a 30-a-second video on a 60-a-second screen is graded 30 times.
 * Null where the browser does not count them.
 */
const shownFrames = new WeakMap();
function frameNumber(video) {
  if (typeof video.requestVideoFrameCallback !== 'function') return null;
  let n = shownFrames.get(video);
  if (n === undefined) {
    n = 0;
    const next = () => { shownFrames.set(video, (shownFrames.get(video) || 0) + 1); video.requestVideoFrameCallback(next); };
    video.requestVideoFrameCallback(next);
    shownFrames.set(video, n);
  }
  return n;
}

/** Draws `video`'s current frame graded into the canvas (once per frame). */
function render(video) {
  if (!setup() || !video || !(video.videoWidth > 0) || video.readyState < 2) return false;
  uploadState(bypass ? { a: null, b: null, mix: 0 } : currentGradeState());
  // While playing, once per screen frame: the video on screen and a subject cut from it show the same picture.
  const now = document.timeline?.currentTime ?? performance.now();
  const frame = frameNumber(video);
  if (!video.paused && !video.seeking && lastFrame.el === video && lastFrame.key === lutKey && (lastFrame.at === now || (frame !== null && lastFrame.frame === frame && now - lastFrame.at < 200))) return true;
  const size = sizeFor(video);
  const w = Math.max(1, Math.round(video.videoWidth * size)); const h = Math.max(1, Math.round(video.videoHeight * size));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  if (lastFrame.el === video && lastFrame.time === video.currentTime && lastFrame.key === lutKey && lastFrame.w === w && lastFrame.at !== null && !video.seeking && video.paused) return true;
  gl.viewport(0, 0, w, h);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, videoTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, uprightFrame(video, w, h));
  } catch {
    return false;
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  lastFrame = { el: video, time: video.currentTime, w, h, key: lutKey, frame, at: video.seeking ? null : now };
  // Painters that measure their source (videoWidth / videoHeight) frame it as they would the video.
  canvas.videoWidth = video.videoWidth; canvas.videoHeight = video.videoHeight;
  return true;
}

/** Keeps the canvas where the player on screen is, looking as it does (its fade, its Adjust filter). */
function place(player) {
  if (!canvas || !player) return;
  const css = player.style.cssText;
  if (canvas.dataset.copied !== css) {
    canvas.style.cssText = css;
    canvas.dataset.copied = css;
  }
}

function tick() {
  raf = 0;
  if (!active) return;
  const player = shownPlayer();
  place(player);
  render(player);
  raf = requestAnimationFrame(tick);
}

// The stage's "is-graded" class is drawn by React (PreviewStage.jsx), which
// would otherwise wipe one added here when it re-renders (a project restored
// at start-up opening the video view did exactly that).
const activeListeners = new Set();
export function subscribeGradeActive(fn) { activeListeners.add(fn); return () => activeListeners.delete(fn); }
export const isGradeActive = () => active;

let retry = 0;
function sync() {
  const on = gradeIsOn() || (bypass && gradedAnywhere());
  const stage = document.getElementById('state-video');
  clearTimeout(retry);
  if (on && !setup()) {
    // A project opened at start-up is restored before the editor's canvas
    // exists: look again until it does (nothing else would say so), unless
    // WebGL itself is missing.
    if (!failed) retry = setTimeout(sync, 150);
    return;
  }
  if (active !== on) { active = on; activeListeners.forEach((fn) => fn()); }
  stage?.classList.toggle('is-graded', on);
  if (on && !raf) raf = requestAnimationFrame(tick);
  if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
}

/**
 * The video's frame as it should be painted by hand: the graded canvas when
 * a grade is on (rendered for `video`'s frame now), else the video itself.
 * `longSide`: how many pixels the painter needs, when that is more than what is shown.
 */
export function gradedFrame(video, longSide = 0) {
  if (!active || bypass || !video) return video;
  if (longSide) asked = { longSide, at: performance.now() };
  return render(video) ? canvas : video;
}

/** Shows the video as shot while held (the Compare button), then the grade again. */
export function setGradeBypass(on) {
  bypass = !!on;
  lutKey = '';
  sync();
}

let started = false;
export function initGradeRenderer() {
  if (started) return;
  started = true;
  subscribe('videoTransform', sync);
  // A part's own colour follows the picture's pieces (V2.9.60).
  subscribe('pictureEdits', sync);
  subscribe('videoEdits', sync);
  subscribe('stateChanged', sync);
  sync();
}

/**
 * The frame on screen now, AS SHOT (no grade), as small RGBA pixels at most
 * `maxW` wide — for the Colour panel's look previews, its Auto fix and its
 * curve backdrop. Null while there is no frame to read.
 */
export function sampleFrame(maxW = 160) {
  const video = shownPlayer();
  if (!video || !(video.videoWidth > 0) || video.readyState < 2) return null;
  const scale = Math.min(1, maxW / video.videoWidth);
  const w = Math.max(1, Math.round(video.videoWidth * scale));
  const h = Math.max(1, Math.round(video.videoHeight * scale));
  try {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  } catch {
    return null;
  }
}

/** The player whose frame sampleFrame reads (to know when it moves). */
export const gradeSourcePlayer = () => shownPlayer();
