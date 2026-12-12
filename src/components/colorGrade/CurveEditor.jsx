/**
 * THE CURVE EDITOR (V2.9.33). Input brightness across, output up. Click the
 * line to add a point and drag it; drag a point to bend the curve;
 * double-click a point (or focus it and press Delete) to take it away. The
 * line is the same smooth, never-doubling-back curve the grade uses
 * (shared/grade.js curveTable), drawn over the frame's own levels.
 *
 * Keyboard: Tab to a point, arrows move it (Shift: further).
 */
import { useRef } from 'react';
import { curveTable } from '../../../shared/grade.js';
import { useOneUndoGesture } from './controls.jsx';

const VB = 1000; // viewBox units
const MAX_POINTS = 16;
const GAP = 0.012; // how close two points may come, across
const HIT = 0.045; // how near a press must be to grab a point (fraction of the width)

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function pathOf(points) {
  const table = curveTable(points, 160);
  let d = '';
  for (let i = 0; i < table.length; i++) {
    const x = (i / (table.length - 1)) * VB;
    const y = (1 - clamp01(table[i])) * VB;
    d += `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return d;
}

function histogramPath(bins) {
  if (!bins) return null;
  const max = Math.max(1, ...Array.from(bins).slice(2, -2));
  let d = `M0,${VB}`;
  for (let i = 0; i < bins.length; i++) {
    const x = (i / (bins.length - 1)) * VB;
    const y = VB - Math.min(1, bins[i] / max) * VB * 0.92;
    d += `L${x.toFixed(1)},${y.toFixed(1)}`;
  }
  return `${d}L${VB},${VB}Z`;
}

/**
 * @param {{ id: string, points: number[][], colour: string, label: string, histogram?: Uint32Array|null,
 *   onChange: (points: number[][], opts: object) => void }} props
 */
export function CurveEditor({ id, points, colour, label, histogram = null, onChange }) {
  const svgRef = useRef(null);
  const g = useOneUndoGesture();
  const drag = useRef(null);

  const at = (e) => {
    const box = svgRef.current.getBoundingClientRect();
    return [clamp01((e.clientX - box.left) / box.width), clamp01(1 - (e.clientY - box.top) / box.height)];
  };

  /** Point `i` moved to (x, y), kept between its neighbours; the ends only move up and down. */
  const moved = (pts, i, x, y) => {
    const next = pts.map((p) => p.slice());
    const last = next.length - 1;
    const lo = i === 0 ? 0 : next[i - 1][0] + GAP;
    const hi = i === last ? 1 : next[i + 1][0] - GAP;
    next[i] = [i === 0 ? 0 : i === last ? 1 : Math.min(hi, Math.max(lo, x)), clamp01(y)];
    return next;
  };

  const nearest = (x, y) => {
    let best = -1; let dist = HIT;
    points.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < dist) { dist = d; best = i; } });
    return best;
  };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const [x, y] = at(e);
    let i = nearest(x, y);
    let pts = points;
    if (i < 0) {
      // A new point where the press is — if there is room for one.
      if (points.length >= MAX_POINTS) return;
      const after = points.findIndex((p) => p[0] > x);
      if (after <= 0 || x - points[after - 1][0] < GAP || points[after][0] - x < GAP) return;
      pts = [...points.slice(0, after), [x, y], ...points.slice(after)];
      i = after;
    }
    svgRef.current.setPointerCapture?.(e.pointerId);
    g.begin();
    drag.current = { i, pts };
    onChange(moved(pts, i, x, y), g.opts());
    // Keyboard focus follows the point being moved.
    requestAnimationFrame(() => svgRef.current?.querySelector(`[data-point="${i}"]`)?.focus({ preventScroll: true }));
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = at(e);
    d.pts = moved(d.pts, d.i, x, y);
    onChange(d.pts, g.opts());
  };
  const onPointerUp = () => { if (drag.current) { drag.current = null; g.end(); } };

  const remove = (i) => {
    if (i <= 0 || i >= points.length - 1) return;
    onChange(points.filter((_, k) => k !== i), { recordHistory: true });
  };

  const onPointKey = (e, i) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const [px, py] = points[i];
    let next = null;
    if (e.key === 'ArrowLeft') next = moved(points, i, px - step, py);
    else if (e.key === 'ArrowRight') next = moved(points, i, px + step, py);
    else if (e.key === 'ArrowUp') next = moved(points, i, px, py + step);
    else if (e.key === 'ArrowDown') next = moved(points, i, px, py - step);
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); remove(i); return; }
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(next, { recordHistory: true });
  };

  const hist = histogramPath(histogram);
  return (
    <div className="relative w-full aspect-square rounded-[var(--radius-sm)] overflow-hidden border border-[var(--border-color)] bg-[var(--bg-input)]" id={id}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${VB} ${VB}`} preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full touch-none cursor-crosshair select-none"
        role="group" aria-label={`${label} curve. Click the line to add a point, drag a point to move it, double-click a point to remove it.`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onLostPointerCapture={onPointerUp}
        onDoubleClick={(e) => { const [x, y] = at(e); const i = nearest(x, y); if (i >= 0) remove(i); }}
      >
        {hist && <path d={hist} fill="var(--text-muted)" opacity="0.16" />}
        {[0.25, 0.5, 0.75].map((f) => (
          <g key={f} stroke="var(--border-color)" strokeWidth="2" vectorEffect="non-scaling-stroke">
            <line x1={f * VB} y1="0" x2={f * VB} y2={VB} vectorEffect="non-scaling-stroke" />
            <line x1="0" y1={f * VB} x2={VB} y2={f * VB} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
        <line x1="0" y1={VB} x2={VB} y2="0" stroke="var(--text-muted)" strokeWidth="1" strokeDasharray="4 5" opacity="0.6" vectorEffect="non-scaling-stroke" />
        <path d={pathOf(points)} fill="none" stroke={colour} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* The points, as real focusable controls laid over the drawing (so they stay round at any size). */}
      {points.map(([x, y], i) => (
        <button
          key={i} type="button" data-point={i}
          className="cs-curve-point absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 bg-[var(--bg-card)] p-0 cursor-grab outline-none
            focus-visible:ring-2 focus-visible:ring-[var(--accent-color)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-input)] pointer-events-none"
          style={{ left: `${x * 100}%`, top: `${(1 - y) * 100}%`, borderColor: colour }}
          aria-label={`${label} point ${i + 1} of ${points.length}: in ${Math.round(x * 100)}%, out ${Math.round(y * 100)}%${i > 0 && i < points.length - 1 ? '. Delete removes it.' : ''}`}
          onKeyDown={(e) => onPointKey(e, i)}
        />
      ))}
    </div>
  );
}
