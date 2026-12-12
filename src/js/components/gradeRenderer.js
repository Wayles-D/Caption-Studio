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
 * No WebGL 2 (very old browsers): the preview shows the video ungraded and
 * says so once; the export still has the grade.
 */
import { appState, subscribe } from '../state.js';
import { bakeGradeLut, isNeutralGrade, GRADE_LUT_SIZE } from '../../../shared/grade.js';
import { getVisiblePlayer } from '../timelineClock.js';

let canvas = null;
let gl = null;
let program = null;
let videoTex = null;
let lutTex = null;
let lutKey = '';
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
uniform float size;
out vec4 color;
void main() {
  vec4 src = texture(frame, uv);
  vec3 c = clamp(src.rgb, 0.0, 1.0);
  // Centre of the edge texels: the table's first and last points are exact.
  vec3 at = c * ((size - 1.0) / size) + 0.5 / size;
  color = vec4(texture(lut, at).rgb, src.a);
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
    lutTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    ['TEXTURE_WRAP_S', 'TEXTURE_WRAP_T', 'TEXTURE_WRAP_R'].forEach((w) => gl.texParameteri(gl.TEXTURE_3D, gl[w], gl.CLAMP_TO_EDGE));
    gl.uniform1i(gl.getUniformLocation(program, 'frame'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'lut'), 1);
    gl.uniform1f(gl.getUniformLocation(program, 'size'), GRADE_LUT_SIZE);
    return true;
  } catch {
    failed = true;
    gl = null;
    window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: "This browser can't show the colour grade while editing. It is still in the exported video." }));
    return false;
  }
}

/** The grade the preview shows (the video's own). */
export const currentGrade = () => appState.videoTransform?.grade || null;
export const gradeIsOn = () => !failed && !isNeutralGrade(currentGrade());

function uploadLut(grade) {
  const key = JSON.stringify(grade);
  if (key === lutKey) return;
  lutKey = key;
  const table = bakeGradeLut(grade);
  const bytes = new Uint8Array(table.length);
  for (let i = 0; i < table.length; i++) bytes[i] = Math.round(table[i] * 255);
  // 16-bit float would be finer; 8-bit RGB with linear filtering is what
  // the export's 8-bit video gets too.
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, lutTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, GRADE_LUT_SIZE, GRADE_LUT_SIZE, GRADE_LUT_SIZE, 0, gl.RGB, gl.UNSIGNED_BYTE, bytes);
  lastFrame.key = '';
}

/** The player on screen now. */
function shownPlayer() {
  const picture = document.getElementById('preview-video-picture');
  if (picture?.classList.contains('is-showing')) return picture;
  return getVisiblePlayer() || document.getElementById('preview-video');
}

/** Draws `video`'s current frame graded into the canvas (once per frame). */
function render(video) {
  if (!setup() || !video || !(video.videoWidth > 0) || video.readyState < 2) return false;
  const grade = bypass ? null : currentGrade();
  uploadLut(grade || {});
  const w = video.videoWidth; const h = video.videoHeight;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  if (lastFrame.el === video && lastFrame.time === video.currentTime && lastFrame.key === lutKey && lastFrame.w === w && !video.seeking && video.paused) return true;
  gl.viewport(0, 0, w, h);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, videoTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
  } catch {
    return false;
  }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  lastFrame = { el: video, time: video.currentTime, w, h, key: lutKey };
  // Painters that measure their source (videoWidth / videoHeight) frame it as they would the video.
  canvas.videoWidth = w; canvas.videoHeight = h;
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

function sync() {
  const on = gradeIsOn() || (bypass && !isNeutralGrade(currentGrade()));
  const stage = document.getElementById('state-video');
  if (on && !setup()) return;
  active = on;
  stage?.classList.toggle('is-graded', on);
  if (on && !raf) raf = requestAnimationFrame(tick);
  if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
}

/**
 * The video's frame as it should be painted by hand: the graded canvas when
 * a grade is on (rendered for `video`'s frame now), else the video itself.
 */
export function gradedFrame(video) {
  if (!active || bypass || !video) return video;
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
