/**
 * THE SCOPES (V2.9.60) beside the levels: a WAVEFORM (how bright the picture
 * is, column by column) and a VECTORSCOPE (how colourful, and which way),
 * both read from the graded frame the Colour panel already samples. Like
 * every grading tool's they are drawn dark in both themes: their background,
 * marks and words are fixed together on purpose.
 *
 * Each is drawn once per frame sample and grade into a small picture (no
 * canvas kept on screen), so they cost nothing while nothing changes.
 */
import { useMemo } from 'react';

export const SCOPE_BG = '#0E1013';
const MARK = '#2A2E35';
const WORD = '#8A9099';

let work = null;
function toPicture(w, h, paint) {
  work ||= document.createElement('canvas');
  work.width = w; work.height = h;
  const ctx = work.getContext('2d');
  ctx.fillStyle = SCOPE_BG;
  ctx.fillRect(0, 0, w, h);
  paint(ctx);
  return work.toDataURL('image/png');
}

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Brightness per column: each pixel a faint dot at its height; many dots glow. */
function waveformPicture(pixels, width, height) {
  const W = 256; const H = 112;
  return toPicture(W, H, (ctx) => {
    const counts = new Float32Array(W * H);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const col = Math.min(W - 1, Math.floor((x / width) * W));
        const row = Math.min(H - 1, Math.max(0, Math.round((1 - luma(pixels[i], pixels[i + 1], pixels[i + 2]) / 255) * (H - 1))));
        counts[row * W + col] += 1;
      }
    }
    const max = Math.max(1, (width * height) / W / 6);
    const img = ctx.getImageData(0, 0, W, H);
    for (let k = 0; k < counts.length; k++) {
      if (!counts[k]) continue;
      const a = Math.min(1, 0.25 + counts[k] / max);
      img.data[k * 4] = 120 * a + 14 * (1 - a);
      img.data[k * 4 + 1] = 230 * a + 16 * (1 - a);
      img.data[k * 4 + 2] = 160 * a + 19 * (1 - a);
    }
    ctx.putImageData(img, 0, 0);
    // 0%, 50% and 100% brightness.
    ctx.strokeStyle = MARK; ctx.lineWidth = 1;
    [0.5, H / 2, H - 0.5].forEach((y) => { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); });
  });
}

/** Colour strength and direction: each pixel placed by its colour difference, drawn in its own colour. */
function vectorscopePicture(pixels, width, height) {
  const S = 160; const C = S / 2; const R = C - 6;
  return toPicture(S, S, (ctx) => {
    ctx.strokeStyle = MARK; ctx.lineWidth = 1;
    [R, R / 2].forEach((r) => { ctx.beginPath(); ctx.arc(C, C, r, 0, Math.PI * 2); ctx.stroke(); });
    ctx.beginPath(); ctx.moveTo(C - R, C); ctx.lineTo(C + R, C); ctx.moveTo(C, C - R); ctx.lineTo(C, C + R); ctx.stroke();
    // The skin tone line: skin of every shade sits close to it.
    const skin = (123 * Math.PI) / 180;
    ctx.strokeStyle = '#6B5A4A';
    ctx.beginPath(); ctx.moveTo(C, C); ctx.lineTo(C + Math.cos(skin) * R, C - Math.sin(skin) * R); ctx.stroke();
    // Where the six main colours would sit at full strength.
    const targets = [[255, 0, 0, '#E5484D'], [255, 255, 0, '#FFC53D'], [0, 255, 0, '#46A758'], [0, 255, 255, '#12A594'], [0, 0, 255, '#3E63DD'], [255, 0, 255, '#D6409F']];
    const place = (r, g, b) => {
      const y = luma(r, g, b);
      const cb = (b - y) / 1.8556; const cr = (r - y) / 1.5748;
      return [C + (cb / 128) * R, C - (cr / 128) * R];
    };
    targets.forEach(([r, g, b, colour]) => {
      const [x, y] = place(r, g, b);
      ctx.strokeStyle = colour; ctx.strokeRect(x - 3, y - 3, 6, 6);
    });
    ctx.globalAlpha = 0.35;
    const step = Math.max(1, Math.floor((width * height) / 6000));
    for (let p = 0; p < width * height; p += step) {
      const i = p * 4;
      const [x, y] = place(pixels[i], pixels[i + 1], pixels[i + 2]);
      ctx.fillStyle = `rgb(${pixels[i]},${pixels[i + 1]},${pixels[i + 2]})`;
      ctx.fillRect(x, y, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
  });
}

function ScopeFrame({ id, title, label, children, empty }) {
  return (
    <div className="relative rounded-[var(--radius-sm)] overflow-hidden border border-[#23262B]" style={{ background: SCOPE_BG }} id={id}>
      {children}
      <span className="absolute left-2 top-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] pointer-events-none" style={{ color: WORD }} aria-hidden="true">{title}</span>
      {empty && <span className="absolute inset-0 grid place-items-center text-[11px]" style={{ color: WORD }}>{label}</span>}
    </div>
  );
}

/** `graded`: { data, width, height } of the graded frame, or null. */
export function WaveformScope({ graded }) {
  const src = useMemo(() => (graded ? waveformPicture(graded.data, graded.width, graded.height) : null), [graded]);
  return (
    <ScopeFrame id="color-grade-waveform" title="Waveform" label="Load a video to see its brightness" empty={!src}>
      {src
        ? <img src={src} alt="Waveform: the graded picture's brightness, left to right as in the picture, dark at the bottom to bright at the top" className="block w-full h-28 [image-rendering:auto]" draggable="false" />
        : <div className="h-28" />}
    </ScopeFrame>
  );
}

export function Vectorscope({ graded }) {
  const src = useMemo(() => (graded ? vectorscopePicture(graded.data, graded.width, graded.height) : null), [graded]);
  return (
    <ScopeFrame id="color-grade-vectorscope" title="Vectorscope" label="Load a video to see its colour" empty={!src}>
      <div className="grid place-items-center py-1">
        {src
          ? <img src={src} alt="Vectorscope: how colourful the graded picture is and in which direction, stronger further from the centre" className="block w-40 h-40" draggable="false" />
          : <div className="w-40 h-40" />}
      </div>
    </ScopeFrame>
  );
}
