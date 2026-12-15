/**
 * EASING PICKER (Motion engine V2, V2.9.31) — the ONE control for choosing
 * how a motion accelerates, used wherever a motion has an easing (the
 * motions of pictures, shapes and graphics today; keyframe curves next).
 *
 * The button shows the chosen curve and its name. It opens a panel with three
 * tabs:
 *   Presets  every named curve (shared/motion/easing.js's EASING_GROUPS), each
 *            drawn as its own graph, grouped Basic / Smooth / Sharp / Playful
 *            / Springs;
 *   Custom   a cubic-bezier editor: drag the two handles (or nudge them with
 *            the arrow keys) — the same curve CSS, After Effects and Figma use;
 *   Spring   one Bounce slider (0 = no overshoot) — the modern way springs
 *            are set (SwiftUI, Framer Motion), always settling in time.
 *
 * Every curve is drawn from sampleEasing(), the same function the preview and
 * the export evaluate, so what you see is the motion you get. A change is
 * committed once (one Undo): a drag commits when it is released.
 */
import { useId, useMemo, useRef, useState } from 'react';
import { Popover, PopoverTrigger, PopoverContent } from './ui/popover.jsx';
import { Tabs, TabsList, TabsTrigger, TabsContent } from './ui/tabs.jsx';
import {
  EASING_GROUPS, easingLabel, sampleEasing, cubicBezierSpec, springSpec, bezierHandles, springBounce, isEasing
} from '../../shared/motion/easing.js';
import { GROUP_LABEL, SLIDER, VALUE_BADGE, SELECT } from './LayerInspectorControls.jsx';

/** A curve as an SVG path in a w × h box, with headroom for overshoot. */
function curvePath(spec, w, h, pad = 0.22) {
  const span = 1 + pad * 2;
  return sampleEasing(spec, 40).map(([t, y], i) => {
    const px = t * w;
    const py = h - ((y + pad) / span) * h;
    return `${i ? 'L' : 'M'}${px.toFixed(2)},${py.toFixed(2)}`;
  }).join(' ');
}

function CurveGlyph({ spec, w = 28, h = 20, className = '' }) {
  const d = useMemo(() => curvePath(spec, w, h), [spec, w, h]);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className={`shrink-0 overflow-visible ${className}`}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// --- Custom: the cubic-bezier editor -------------------------------------------------

const BOX = 168; // the unit square, in px
const ROOM = 44; // room above and below for overshooting handles
const toPx = (x, y) => [x * BOX, ROOM + (1 - y) * BOX];
const fromPx = (px, py) => [Math.max(0, Math.min(1, px / BOX)), Math.max(-0.5, Math.min(1.5, 1 - (py - ROOM) / BOX))];
const r2 = (v) => Math.round(v * 100) / 100;

function BezierEditor({ handles, onDraft, onCommit }) {
  const svgRef = useRef(null);
  const drag = useRef(null);
  const [x1, y1, x2, y2] = handles;
  const spec = cubicBezierSpec(x1, y1, x2, y2);
  const [p1x, p1y] = toPx(x1, y1);
  const [p2x, p2y] = toPx(x2, y2);
  const [ax, ay] = toPx(0, 0);
  const [bx, by] = toPx(1, 1);

  const pointAt = (e) => {
    const r = svgRef.current.getBoundingClientRect();
    return fromPx(((e.clientX - r.left) / r.width) * BOX, ((e.clientY - r.top) / r.height) * (BOX + ROOM * 2));
  };
  const move = (which, x, y) => {
    const next = which === 1 ? [r2(x), r2(y), x2, y2] : [x1, y1, r2(x), r2(y)];
    onDraft(next);
    return next;
  };
  const down = (which) => (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = which;
  };
  const moving = (e) => {
    if (!drag.current) return;
    const [x, y] = pointAt(e);
    move(drag.current, x, y);
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    onCommit(handles);
  };
  // Arrow keys nudge a focused handle by 0.01 (Shift: 0.1), committing each nudge.
  const key = (which) => (e) => {
    const step = e.shiftKey ? 0.1 : 0.01;
    const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
    const dy = e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const [hx, hy] = which === 1 ? [x1, y1] : [x2, y2];
    onCommit(move(which, Math.max(0, Math.min(1, hx + dx)), Math.max(-0.5, Math.min(1.5, hy + dy))));
  };
  const curve = useMemo(() => {
    return sampleEasing(spec, 60).map(([t, y], i) => { const [px, py] = toPx(t, y); return `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`; }).join(' ');
  }, [spec]);

  const handle = (which, hx, hy, label, value) => (
    <circle
      cx={hx} cy={hy} r="7" tabIndex={0} role="slider"
      aria-label={label} aria-valuetext={value}
      data-bezier-handle={which}
      className="fill-[var(--accent-color)] stroke-[var(--bg-sidebar)] cursor-grab focus:outline-none focus-visible:stroke-[var(--text-primary)]"
      strokeWidth="2"
      onPointerDown={down(which)} onPointerMove={moving} onPointerUp={up} onPointerCancel={up}
      onKeyDown={key(which)}
    />
  );

  return (
    <div className="flex flex-col gap-2">
      <svg
        ref={svgRef} viewBox={`-8 0 ${BOX + 16} ${BOX + ROOM * 2}`}
        className="w-full touch-none select-none rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-color)]"
        data-bezier-editor
      >
        <rect x={0} y={ROOM} width={BOX} height={BOX} className="fill-none stroke-[var(--border-color)]" strokeDasharray="3 3" />
        <line x1={ax} y1={ay} x2={p1x} y2={p1y} className="stroke-[var(--text-secondary)]" strokeWidth="1.2" />
        <line x1={bx} y1={by} x2={p2x} y2={p2y} className="stroke-[var(--text-secondary)]" strokeWidth="1.2" />
        <path d={curve} fill="none" className="stroke-[var(--text-primary)]" strokeWidth="2.2" strokeLinecap="round" />
        {handle(1, p1x, p1y, 'First handle', `${x1}, ${y1}`)}
        {handle(2, p2x, p2y, 'Second handle', `${x2}, ${y2}`)}
      </svg>
      <code className="text-[11px] text-[var(--text-secondary)] text-center" data-bezier-value>{`${x1}, ${y1}, ${x2}, ${y2}`}</code>
    </div>
  );
}

// --- The picker ---------------------------------------------------------------------

/**
 * @param {object} props
 * @param {string} props.id - id of the trigger button
 * @param {string} props.value - an easing spec (a name, cubic-bezier(…), spring(…))
 * @param {(spec: string) => void} props.onChange - commits a choice (one Undo)
 * @param {string} [props.label] - shown above the button; omit to render the button alone
 */
/**
 * @param {object} props
 * @param {boolean} [props.compact]  a small trigger (the curve and a short word) for a toolbar — the timeline's keyframe curve (V2.9.41)
 * @param {string} [props.hint]      a sentence at the top of the panel saying what the curve changes
 * @param {string} [props.title]     the trigger's accessible name when there is no label
 */
export function EasingPicker({ id, value, onChange, label = 'Easing', compact = false, hint = null, title = null }) {
  const uid = useId();
  const current = isEasing(value) ? value : 'ease-out';
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(() => (current.startsWith('cubic-bezier') ? 'custom' : current.startsWith('spring(') ? 'spring' : 'presets'));
  // Drafts while dragging; committed on release.
  const [handles, setHandles] = useState(() => bezierHandles(cubicBezierFor(current)) || [0.25, 0.1, 0.25, 1]);
  const [bounce, setBounce] = useState(() => springBounce(current) ?? 0.3);

  const commit = (spec) => { if (spec !== current) onChange(spec); };
  const openChange = (next) => {
    if (next) {
      // Re-seed the editors from what is stored now (it may have been undone).
      setHandles(bezierHandles(cubicBezierFor(current)) || [0.25, 0.1, 0.25, 1]);
      setBounce(springBounce(current) ?? 0.3);
    }
    setOpen(next);
  };
  const commitBounce = () => commit(springSpec(bounce));

  return (
    <div className="flex flex-col gap-1.5">
      {label && <label htmlFor={id} className={GROUP_LABEL}>{label}</label>}
      <Popover open={open} onOpenChange={openChange}>
        <PopoverTrigger asChild>
          <button
            type="button" id={id} aria-haspopup="dialog" aria-expanded={open}
            data-easing-value={current}
            aria-label={title ? `${title}: ${easingLabel(current)}` : undefined}
            title={title ? `${title}: ${easingLabel(current)}` : undefined}
            className={compact
              ? 'h-ctl-sm inline-flex items-center gap-1.5 px-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-input)] text-[var(--text-primary)] text-[12px] font-semibold cursor-pointer hover:border-[var(--accent-color)] max-w-[150px]'
              : `${SELECT} flex items-center gap-2 px-2.5 text-left cursor-pointer`}
          >
            <CurveGlyph spec={current} className="text-[var(--accent-color)]" />
            <span className={compact ? 'truncate timeline-btn-label' : 'truncate flex-1 text-[12.5px]'}>{easingLabel(current)}</span>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start" sideOffset={4}
          className="w-[264px] p-2.5 max-h-[min(460px,var(--radix-popover-content-available-height))] overflow-y-auto"
          aria-label="Choose an easing"
          data-easing-panel
        >
          {hint && <p className="m-0 mb-2 px-1 text-[12px] leading-snug text-[var(--text-secondary)]" data-easing-hint>{hint}</p>}
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="presets">Presets</TabsTrigger>
              <TabsTrigger value="custom">Custom</TabsTrigger>
              <TabsTrigger value="spring">Spring</TabsTrigger>
            </TabsList>

            <TabsContent value="presets">
              <div role="listbox" aria-label="Easing curves" className="flex flex-col gap-2">
                {EASING_GROUPS.map((group) => (
                  <div key={group.id} className="flex flex-col gap-1" role="group" aria-labelledby={`${uid}-${group.id}`}>
                    <span id={`${uid}-${group.id}`} className="px-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)]">{group.label}</span>
                    <div className="grid grid-cols-3 gap-1">
                      {group.curves.map((spec) => {
                        const on = spec === current;
                        return (
                          <button
                            key={spec} type="button" role="option" aria-selected={on}
                            data-easing-option={spec}
                            title={easingLabel(spec)}
                            onClick={() => { commit(spec); setOpen(false); }}
                            className={`flex flex-col items-center gap-1 px-1 py-1.5 rounded-[var(--radius-sm)] border cursor-pointer bg-[var(--bg-input)]
                              ${on ? 'border-[var(--accent-color)] text-[var(--accent-color)]' : 'border-transparent text-[var(--text-primary)] hover:border-[var(--border-color-hover)]'}`}
                          >
                            <CurveGlyph spec={spec} w={40} h={26} />
                            <span className="text-[10.5px] leading-tight text-center">{shortLabel(spec)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="custom">
              <BezierEditor handles={handles} onDraft={setHandles} onCommit={(h) => commit(cubicBezierSpec(...h))} />
              <div className="flex flex-col gap-1 mt-2">
                <label htmlFor={`${uid}-start-from`} className={GROUP_LABEL}>Start from</label>
                <select
                  id={`${uid}-start-from`} className={SELECT} value=""
                  onChange={(e) => {
                    const h = bezierHandles(cubicBezierFor(e.target.value));
                    if (h) { setHandles(h); commit(cubicBezierSpec(...h)); }
                  }}
                >
                  <option value="" disabled>Pick a curve to shape</option>
                  {Object.keys(BEZIER_EQUIVALENTS).map((name) => <option key={name} value={name}>{easingLabel(name)}</option>)}
                </select>
              </div>
            </TabsContent>

            <TabsContent value="spring">
              <div className="flex flex-col gap-2">
                <div className="flex justify-center py-1 text-[var(--accent-color)]">
                  <CurveGlyph spec={springSpec(bounce)} w={200} h={90} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor={`${uid}-bounce`} className={GROUP_LABEL}>Bounce</label>
                  <div className="flex items-center gap-2">
                    <input
                      id={`${uid}-bounce`} type="range" min={0} max={0.9} step={0.05} className={SLIDER}
                      value={bounce}
                      onChange={(e) => setBounce(Number(e.target.value))}
                      onPointerUp={commitBounce} onKeyUp={commitBounce}
                      data-spring-bounce
                    />
                    <span className={VALUE_BADGE}>{Math.round(bounce * 100)}%</span>
                  </div>
                </div>
                <p className="text-[11.5px] text-[var(--text-muted)] m-0">0% glides to a stop; higher overshoots and settles, always within the motion's time.</p>
              </div>
            </TabsContent>
          </Tabs>
        </PopoverContent>
      </Popover>
    </div>
  );
}

// Named curves and their closest cubic-bezier twins (the standard Penner
// fits, as on easings.net — Ease In/Out here are the quadratic family), to
// start a custom curve from.
const BEZIER_EQUIVALENTS = {
  linear: [0, 0, 1, 1],
  'ease-in': [0.11, 0, 0.5, 0],
  'ease-out': [0.5, 1, 0.89, 1],
  'ease-in-out': [0.45, 0, 0.55, 1],
  'sine-in-out': [0.37, 0, 0.63, 1],
  'cubic-out': [0.33, 1, 0.68, 1],
  'quint-out': [0.22, 1, 0.36, 1],
  'expo-out': [0.16, 1, 0.3, 1],
  'circ-in-out': [0.85, 0, 0.15, 1],
  'back-out': [0.34, 1.56, 0.64, 1],
  'back-in-out': [0.68, -0.6, 0.32, 1.6]
};
function cubicBezierFor(spec) {
  if (spec?.startsWith?.('cubic-bezier')) return spec;
  const h = BEZIER_EQUIVALENTS[spec];
  return h ? cubicBezierSpec(...h) : null;
}

/** The family name alone in a card whose group already says what it is ("In Out", "Gentle"). */
function shortLabel(spec) {
  if (spec === 'spring') return 'Classic';
  if (spec.startsWith('spring-')) return easingLabel(spec).replace(' spring', '');
  return easingLabel(spec);
}
