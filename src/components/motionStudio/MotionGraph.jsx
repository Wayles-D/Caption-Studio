/**
 * CURVES (V2.9.118): one setting of the picked part as a line over time, on the
 * timeline of the Motion Studio page. Drag a point to change when and how much; drag a round
 * handle to shape the speed between two points: flat is slow, steep is fast. Double-press the line
 * to add a point. shared/motionStudio/graph.js does the sums; every drag is one Undo.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { appState, captureDocument, commitAsOneUndo } from '../../js/state.js';
import * as motionLayers from '../../js/components/motionLayers.js';
import { findNode, animatedProps, toggleKey, hasKeyAt, KEY_TOLERANCE } from '../../../shared/motionStudio/edit.js';
import { graphOf, segmentLine, segmentHandles, pulledCurve, setCurve, moveGraphKey, graphRange } from '../../../shared/motionStudio/graph.js';
import { propLabel } from '../MotionParts.jsx';

const same = (a, b) => Math.abs(a - b) < KEY_TOLERANCE;
const PAD = { left: 16, right: 20, top: 34, bottom: 24 };
const SHARE = /opacity|trim|progress|taper|\.scale|tint|edge$|duotone|shadowOpacity/i;
const show = (root, v) => (SHARE.test(root) ? `${Math.round(v * 100)}%` : `${Math.abs(v) >= 20 ? Math.round(v) : Math.round(v * 10) / 10}`);

export function MotionGraph({ layer, compact, t, length, picks, setPicks, seekScene }) {
  const scene = layer.scene;
  const node = findNode(scene, appState.selectedMotionNodeId);
  const props = useMemo(() => animatedProps(node), [node]);
  const [chosen, setChosen] = useState(null);
  const fromPick = picks.length && picks[0].id === node?.id ? picks[0].root : null;
  const root = [chosen, fromPick].find((r) => r && props.some((p) => p.root === r)) || props[0]?.root || null;
  const graph = root ? graphOf(node, root) : null;
  const boxRef = useRef(null);
  const [size, setSize] = useState({ w: 600, h: 180 });
  // Held still while something is dragged, so the graph does not run from the pointer.
  const [held, setHeld] = useState(null);
  // Close up: just the time it moves in, so a quick movement has room for its handles.
  const [whole, setWhole] = useState(false);
  const has = !!graph;
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const read = () => setSize({ w: Math.max(160, el.clientWidth), h: Math.max(90, el.clientHeight) });
    read();
    const seen = new ResizeObserver(read); seen.observe(el);
    return () => seen.disconnect();
  }, [has]);
  // Another part: its own first setting.
  useEffect(() => { setChosen(null); }, [node?.id]);

  if (!graph) {
    return <p id="motion-graph-empty" className="m-0 p-4 text-[12.5px] text-[var(--text-secondary)]">{node ? 'Nothing on this part moves yet. Give it an animation, or press a diamond beside a setting, and its curve shows here.' : 'Pick a part that moves to see its curve.'}</p>;
  }

  // The handles count too: one that overshoots must still be in reach.
  const reach = graph.points.slice(1).flatMap((b, i) => (segmentHandles(graph.points[i], b) || []).map((h) => h.v));
  const [least, most] = graphRange([graph]);
  const [lo, hi] = held?.v || [Math.min(least, ...reach), Math.max(most, ...reach)];
  const first = graph.points[0].t; const last = graph.points[graph.points.length - 1].t;
  const room = Math.max(0.15, (last - first) * 0.25);
  const [from, to] = held?.t || (whole ? [0, length] : [Math.max(0, first - room), Math.min(length, last + room)]);
  const X = (s) => PAD.left + ((s - from) / Math.max(0.01, to - from)) * (size.w - PAD.left - PAD.right);
  const Y = (v) => size.h - PAD.bottom - ((v - lo) / (hi - lo)) * (size.h - PAD.top - PAD.bottom);
  const place = (e) => { const r = boxRef.current.getBoundingClientRect(); return { t: Math.max(0, Math.min(length, from + ((e.clientX - r.left - PAD.left) / (size.w - PAD.left - PAD.right)) * (to - from))), v: lo + ((size.h - PAD.bottom - (e.clientY - r.top)) / (size.h - PAD.top - PAD.bottom)) * (hi - lo) }; };
  const pts = graph.points;
  const pickedAt = (p) => picks.some((q) => q.id === node.id && q.root === root && same(q.t, p.t));
  const pick = (time) => setPicks([{ id: node.id, root, t: time }]);
  const edit = (fn, o) => motionLayers.editMotionScene(layer.id, fn, o);

  /** Follows the pointer until it lets go; `each(place, event)` gives the scene, from how it was at the press. */
  const drag = (e, each, done) => {
    if (e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.focus?.({ preventScroll: true });
    const captured = captureDocument(); const down = [e.clientX, e.clientY];
    let moved = false;
    setHeld({ v: [lo, hi], t: [from, to] });
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) < 3) return;
      moved = true;
      edit(() => each(place(ev), ev), { recordHistory: false });
    };
    const up = () => {
      ['pointermove', 'pointerup', 'pointercancel'].forEach((n) => window.removeEventListener(n, n === 'pointermove' ? move : up));
      setHeld(null);
      if (moved) commitAsOneUndo(captured);
      done?.(moved);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const dragKey = (e, p) => {
    const start = place(e); let landed = p.t;
    pick(p.t);
    drag(e, (at, ev) => {
      let time = p.t + at.t - start.t; let v = p.v + at.v - start.v;
      // Shift keeps it to one way; near the playhead it catches.
      if (ev.shiftKey) { if (Math.abs(X(time) - X(p.t)) > Math.abs(Y(v) - Y(p.v))) v = p.v; else time = p.t; }
      if (Math.abs(X(time) - X(t)) < 6) time = t;
      const digits = hi - lo > 20 ? 1 : 100;
      const r = moveGraphKey(scene, node, root, p.t, { t: time, v: Math.round(v * digits) / digits, length });
      landed = r.t;
      return r.scene;
    }, (moved) => { pick(landed); if (!moved) seekScene(p.t); });
  };
  const nudgeKey = (e, p) => {
    const dt = e.key === 'ArrowRight' ? 1 / 30 : e.key === 'ArrowLeft' ? -1 / 30 : 0; const dv = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (!dt && !dv) return;
    e.preventDefault(); e.stopPropagation();
    let at = p.t;
    edit((s) => { const r = moveGraphKey(s, node, root, p.t, { t: p.t + dt, v: p.v + dv * (hi - lo) * (e.shiftKey ? 0.1 : 0.01), length }); at = r.t; return r.scene; });
    pick(at);
  };
  const near = pts.map(pickedAt);
  const anyPicked = near.some(Boolean);
  const line = pts.slice(1).map((b, i) => segmentLine(pts[i], b));
  const d = [`M${X(from)},${Y(pts[0].v)}`, `L${X(pts[0].t)},${Y(pts[0].v)}`, ...line.map((l) => l.map(([s, v]) => `L${X(s).toFixed(1)},${Y(v).toFixed(1)}`).join('')), `L${X(to)},${Y(pts[pts.length - 1].v)}`].join('');

  return (
    <div className="flex flex-1 min-h-0" id="motion-graph">
      {!compact && (
        <div role="listbox" aria-label="Settings that move" className="w-[180px] shrink-0 overflow-y-auto border-r border-[var(--border-color)] p-1.5 flex flex-col gap-0.5">
          {props.map((p) => (
            <button key={p.root} type="button" role="option" aria-selected={p.root === root} data-graph-prop={p.root} onClick={() => { setChosen(p.root); setPicks([]); }}
              className={`h-8 px-2.5 shrink-0 rounded-[var(--radius-sm)] border-0 text-left text-[12.5px] cursor-pointer truncate ${p.root === root ? 'bg-[var(--bg-input)] text-[var(--text-primary)] font-semibold' : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>{propLabel(p.root)}</button>
          ))}
        </div>
      )}
      <div className="flex-1 min-w-0 flex flex-col">
        {compact && (
          <div className="flex gap-1 overflow-x-auto p-1.5 shrink-0" role="listbox" aria-label="Settings that move">
            {props.map((p) => <button key={p.root} type="button" role="option" aria-selected={p.root === root} data-graph-prop={p.root} onClick={() => { setChosen(p.root); setPicks([]); }}
              className={`h-9 px-3 shrink-0 rounded-[var(--radius-sm)] border text-[12.5px] cursor-pointer bg-transparent ${p.root === root ? 'border-[var(--accent-color)] text-[var(--text-primary)]' : 'border-[var(--border-color)] text-[var(--text-secondary)]'}`}>{propLabel(p.root)}</button>)}
          </div>
        )}
        <div ref={boxRef} className="relative flex-1 min-h-0 overflow-hidden">
          <svg width={size.w} height={size.h} className="absolute inset-0 touch-none select-none" role="group" aria-label={`${propLabel(root)} over time`}
            onPointerDown={(e) => { if (e.button > 0) return; e.preventDefault(); const go = (ev) => seekScene(place(ev).t); go(e); setPicks([]); const up = () => { window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up); }; window.addEventListener('pointermove', go); window.addEventListener('pointerup', up); }}
            onDoubleClick={(e) => { const at = Math.round(Math.max(0, Math.min(length, place(e).t)) * 100) / 100; if (hasKeyAt(node, root, at)) return; edit((s) => toggleKey(s, node.id, root, at)); pick(at); }}>
            {[0, 0.5, 1].map((k) => { const y = PAD.top + k * (size.h - PAD.top - PAD.bottom); return <line key={k} x1={0} x2={size.w} y1={y} y2={y} stroke="var(--border-color)" strokeWidth="1" />; })}
            {graph.numeric && <text x={6} y={PAD.top - 7} fontSize="10.5" fill="var(--text-secondary)">{show(root, hi)}</text>}
            {graph.numeric && <text x={6} y={size.h - 7} fontSize="10.5" fill="var(--text-secondary)">{show(root, lo)}</text>}
            <text x={size.w - 6} y={size.h - 7} textAnchor="end" fontSize="10.5" fill="var(--text-secondary)">{from.toFixed(1)} s to {to.toFixed(1)} s</text>
            <line x1={X(t)} x2={X(t)} y1={0} y2={size.h} stroke="var(--accent-color)" strokeWidth="1" />
            <path d={d} fill="none" stroke="var(--text-primary)" strokeWidth="2.2" strokeLinejoin="round" data-graph-line />
            {pts.slice(1).map((b, i) => {
              const a = pts[i];
              // With many keys, only the picked one's own curves carry handles.
              if (pts.length > 6 && !(near[i] || near[i + 1])) return null;
              const hs = segmentHandles(a, b);
              return hs && hs.map((h, which) => {
                const foot = which ? b : a;
                const shape = (at) => setCurve(scene, node.id, root, b.t, pulledCurve(a, b, which, at.t, at.v));
                return (
                  <g key={`${b.t}-${which}`} opacity={anyPicked && !(near[i] || near[i + 1]) ? 0.45 : 1}>
                    <line x1={X(foot.t)} y1={Y(foot.v)} x2={X(h.t)} y2={Y(h.v)} stroke="var(--accent-color)" strokeWidth="1.4" />
                    <circle cx={X(h.t)} cy={Y(h.v)} r="6" fill="var(--bg-sidebar)" stroke="var(--accent-color)" strokeWidth="2" />
                    <circle cx={X(h.t)} cy={Y(h.v)} r="15" fill="transparent" tabIndex={0} role="slider" aria-label={which ? `Speed into the point at ${b.t.toFixed(2)} seconds` : `Speed out of the point at ${a.t.toFixed(2)} seconds`} aria-valuetext={b.e}
                      data-graph-handle={`${i}-${which}`} className="cursor-grab active:cursor-grabbing outline-none focus-visible:stroke-[var(--text-primary)]" strokeWidth="1.5"
                      onDoubleClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => { pick(b.t); drag(e, shape); }}
                      onKeyDown={(e) => {
                        const by = e.shiftKey ? 0.1 : 0.02; const dx = e.key === 'ArrowRight' ? by : e.key === 'ArrowLeft' ? -by : 0; const dy = e.key === 'ArrowUp' ? by : e.key === 'ArrowDown' ? -by : 0;
                        if (!dx && !dy) return;
                        e.preventDefault(); e.stopPropagation(); edit(() => shape({ t: h.t + dx * (b.t - a.t), v: h.v + dy * Math.abs(b.v - a.v) }));
                      }} />
                  </g>
                );
              });
            })}
            {pts.map((p) => (
              <g key={p.t}>
                <rect x={-5} y={-5} width="10" height="10" rx="1.5" transform={`translate(${X(p.t)} ${Y(p.v)}) rotate(45)`} fill={pickedAt(p) ? 'var(--accent-color)' : 'var(--bg-card)'} stroke={pickedAt(p) ? 'var(--accent-color)' : 'var(--text-primary)'} strokeWidth="1.8" />
                {graph.numeric && pickedAt(p) && <text x={Math.max(26, Math.min(size.w - 30, X(p.t)))} y={Math.max(12, Y(p.v) - 13)} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--text-primary)">{show(root, p.v)}</text>}
                <circle cx={X(p.t)} cy={Y(p.v)} r="13" fill="transparent" tabIndex={0} role="button" aria-label={`${propLabel(root)} at ${p.t.toFixed(2)} seconds`} aria-pressed={pickedAt(p)} data-graph-key={p.t.toFixed(2)}
                  className="cursor-move outline-none focus-visible:stroke-[var(--text-primary)]" onDoubleClick={(e) => e.stopPropagation()} onPointerDown={(e) => dragKey(e, p)} onKeyDown={(e) => nudgeKey(e, p)} />
              </g>
            ))}
          </svg>
          <button type="button" id="motion-graph-whole" aria-pressed={whole} onClick={() => setWhole(!whole)}
            className="absolute top-1 right-1 h-7 max-lg:h-9 px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-card)] text-[11.5px] font-medium text-[var(--text-secondary)] cursor-pointer hover:text-[var(--text-primary)]">{whole ? 'Close up' : 'Whole length'}</button>
        </div>
        {!compact && <p className="m-0 px-3 py-1 text-[11.5px] text-[var(--text-secondary)] shrink-0 border-t border-[var(--border-color)]">Pull a round handle to change the speed: flat is slow, steep is fast. Double-press the line to add a point.</p>}
      </div>
    </div>
  );
}
