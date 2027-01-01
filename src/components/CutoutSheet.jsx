/**
 * CUT OUT THE BACKGROUND (V2.9.90, src/js/components/pictureCutout.js): opens
 * with the subject already being found. What stays is shown as it is, what goes
 * is faded; a tap changes it. One main button. The same frame as the app's
 * other dialogs.
 */
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon.jsx';
import { DIALOG_PRIMARY, DIALOG_SECONDARY } from './ui/dialogButtons.js';
import { useCutout, tapCutout, drawCutout, undoCutout, setCutoutPaper, saveCutout, closeCutout } from '../js/components/pictureCutout.js';

/** Draws the picture faded, the chosen part solid (its finished edge once there is one). */
function draw(canvas, { picture, width, height, mask, maskWidth, maskHeight, fine }) {
  const k = Math.min(1, 1200 / Math.max(width, height));
  canvas.width = Math.round(width * k); canvas.height = Math.round(height * k);
  const c = canvas.getContext('2d'); const { width: W, height: H } = canvas;
  c.globalAlpha = mask ? 0.16 : 1; c.drawImage(picture, 0, 0, W, H); c.globalAlpha = 1;
  if (!mask) return;
  if (fine) { const p = fine.place; c.drawImage(fine.canvas, p.x * W, p.y * H, p.width * W, p.height * H); return; }
  const m = new OffscreenCanvas(maskWidth, maskHeight); const mc = m.getContext('2d'); const im = mc.createImageData(maskWidth, maskHeight);
  for (let i = 0; i < mask.length; i++) im.data[i * 4 + 3] = mask[i];
  mc.putImageData(im, 0, 0);
  const cut = new OffscreenCanvas(W, H); const cc = cut.getContext('2d');
  cc.drawImage(m, 0, 0, W, H); cc.globalCompositeOperation = 'source-in'; cc.drawImage(picture, 0, 0, W, H);
  c.drawImage(cut, 0, 0);
}

const EDGES = [[false, 'Clean'], [true, 'Paper']];

function Sheet() {
  const s = useCutout();
  const { state, picture, mask, fine, paper, past, problem, name } = s;
  const canvasRef = useRef(null);
  const boxRef = useRef(null);
  useEffect(() => { if (picture && canvasRef.current) draw(canvasRef.current, useCutout.getState()); }, [picture, mask, fine]);
  useEffect(() => {
    const before = document.activeElement;
    boxRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeCutout(); }
      // Undo here is this sheet's own, not the project's behind it.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); undoCutout(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); before?.focus?.(); };
  }, []);
  // A press that moves draws round something; one that stays is a tap.
  const [line, setLine] = useState(null);
  const press = useRef(null);
  const at = (e) => { const r = canvasRef.current.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  const down = (e) => { press.current = state === 'ready' && e.isPrimary ? { from: [e.clientX, e.clientY], points: [at(e)], drawing: false } : null; if (press.current) canvasRef.current.setPointerCapture?.(e.pointerId); };
  const move = (e) => {
    const p = press.current; if (!p) return;
    p.points.push(at(e));
    if (!p.drawing && Math.hypot(e.clientX - p.from[0], e.clientY - p.from[1]) > 8) p.drawing = true;
    if (p.drawing) setLine([...p.points]);
  };
  const up = (e) => { const p = press.current; setLine(null); if (p?.drawing && e.type === 'pointerup') drawCutout(p.points); else if (p) p.drawing ||= e.type !== 'pointerup'; };
  const tap = (e) => {
    if (press.current?.drawing) { press.current = null; return; }
    const r = canvasRef.current.getBoundingClientRect();
    tapCutout({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
  };
  const busy = state === 'finding' || state === 'choosing' || state === 'saving';
  const says = state === 'finding' ? 'Finding what to keep. The first time takes a little longer.'
    : state === 'choosing' ? 'Working out that part…'
      : state === 'saving' ? 'Making your cut-out…'
        : state === 'failed' ? problem
          : problem || (!mask ? 'Tap what you want to keep, or draw round it.' : fine ? 'Tap anything else to keep it too, or draw round it. Tap part of it to take that away.' : 'Smoothing the edge…');
  return (
    <div data-panel-floating="" className="fixed inset-0 z-[1100] grid place-items-center bg-black/55 backdrop-blur-[2px] p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) closeCutout(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="cutout-title" id="cutout-sheet" data-state={state} ref={boxRef} tabIndex={-1}
        className="bhynd-pop w-full max-w-[560px] max-h-[92dvh] overflow-y-auto rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)] p-5 flex flex-col gap-4 outline-none">
        <h2 id="cutout-title" className="m-0 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]">Cut out the background</h2>
        {state !== 'failed' && (
          <div className="cutout-stage" aria-busy={busy}>
            {picture && (
              <span className="relative grid">
              <canvas ref={canvasRef} id="cutout-picture" role="img" onClick={tap} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
                aria-label={`${name}. ${mask ? 'What is kept is shown clearly, the rest is faded.' : ''} Tap a part to keep it or take it away, or draw round it.`}
                className={state === 'ready' ? 'cursor-crosshair' : ''} />
              {line && (
                <svg id="cutout-line" className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
                  {[['#000000', 5], ['#FFFFFF', 2.5]].map(([colour, w]) => <polygon key={colour} points={line.map((q) => `${q.x},${q.y}`).join(' ')} fill="rgba(255,255,255,0.12)" stroke={colour} strokeWidth={w} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
                </svg>
              )}
              </span>
            )}
            {busy && <span className="cutout-busy"><Icon name="loading" size={26} className="media-spin" /></span>}
          </div>
        )}
        <p id="cutout-says" role="status" className={`m-0 text-[13px] leading-relaxed min-h-[40px] ${problem ? 'text-[var(--text-primary)] font-semibold' : 'text-[var(--text-secondary)]'}`}>{says}</p>
        {state !== 'failed' && (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2" role="radiogroup" aria-label="Edge">
              <span className="text-[13px] text-[var(--text-secondary)]">Edge</span>
              {EDGES.map(([value, label]) => (
                <button key={label} type="button" role="radio" aria-checked={paper === value} id={`cutout-edge-${label.toLowerCase()}`} disabled={!mask || state === 'saving'} onClick={() => setCutoutPaper(value)}
                  title={value ? 'A white border, as if cut with scissors' : 'Just the subject'}
                  className={`h-ctl px-3 rounded-lg text-[13px] font-semibold cursor-pointer border disabled:opacity-60 disabled:cursor-default ${paper === value ? 'border-[var(--accent-color)] text-[var(--accent-color)] bg-[var(--bg-hover)]' : 'border-[var(--border-color)] text-[var(--text-primary)] bg-transparent hover:bg-[var(--bg-hover)]'}`}>{label}</button>
              ))}
            </div>
            <button type="button" id="cutout-undo" disabled={!past.length || state !== 'ready'} onClick={undoCutout}
              className="h-ctl px-3 rounded-lg text-[13px] font-semibold cursor-pointer border border-[var(--border-color)] bg-transparent text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:cursor-default">Undo last</button>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" id="cutout-cancel" onClick={closeCutout} className={DIALOG_SECONDARY}>{state === 'failed' ? 'Close' : 'Cancel'}</button>
          {state !== 'failed' && <button type="button" id="cutout-use" onClick={saveCutout} disabled={!mask || state !== 'ready'} className={DIALOG_PRIMARY}>Use it</button>}
        </div>
      </div>
    </div>
  );
}

export function CutoutSheet() {
  const open = useCutout((s) => s.open);
  return open ? <Sheet /> : null;
}
