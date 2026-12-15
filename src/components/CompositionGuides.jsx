/**
 * COMPOSITION GUIDES ON THE VIDEO (V2.9.42, shared/guides.js) — centre
 * lines, the rule of thirds, the safe area and a grid, drawn over the frame
 * in the editor only (never exported), plus the line a dragged object is
 * snapped to right now. Which are shown: src/store/guidesStore.js (the
 * Guides menu, GuidesMenu.jsx).
 *
 * Their colours are fixed on purpose: they sit over footage of any colour,
 * so each line is a light stroke on a dark one, readable on bright and dark
 * pictures alike, in either colour mode.
 */
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useGuidesStore } from '../store/guidesStore.js';
import { safeAreaFor, GRID_STEP } from '../../shared/guides.js';

const LIGHT = 'rgba(255,255,255,0.75)';
const DARK = 'rgba(0,0,0,0.45)';
const SNAP = '#FF2D95';

function Line({ x1, y1, x2, y2, color = LIGHT, width = 1, dash }) {
  return (
    <>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={DARK} strokeWidth={width + 1.5} vectorEffect="non-scaling-stroke" strokeDasharray={dash} />
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} vectorEffect="non-scaling-stroke" strokeDasharray={dash} />
    </>
  );
}

export function CompositionGuides() {
  const { centre, thirds, safe, grid, active } = useGuidesStore(useShallow((s) => ({ centre: s.centre, thirds: s.thirds, safe: s.safe, grid: s.grid, active: s.active })));
  const ref = useRef(null);
  const [aspect, setAspect] = useState(9 / 16);
  // The frame's shape decides the safe area (tall: social apps; wide: a margin).
  useEffect(() => {
    const frame = ref.current?.parentElement;
    if (!frame || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => { if (frame.offsetHeight > 0) setAspect(frame.offsetWidth / frame.offsetHeight); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    return () => ro.disconnect();
  }, []);
  const s = safeAreaFor(aspect);
  const gridLines = [];
  if (grid) for (let p = GRID_STEP; p < 100; p += GRID_STEP) gridLines.push(p);
  return (
    <div ref={ref} className="composition-guides" id="composition-guides" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%">
        {gridLines.map((p) => <Line key={`gx${p}`} x1={p} y1={0} x2={p} y2={100} width={0.5} />)}
        {gridLines.map((p) => <Line key={`gy${p}`} x1={0} y1={p} x2={100} y2={p} width={0.5} />)}
        {thirds && [100 / 3, 200 / 3].map((p) => <Line key={`tx${p}`} x1={p} y1={0} x2={p} y2={100} />)}
        {thirds && [100 / 3, 200 / 3].map((p) => <Line key={`ty${p}`} x1={0} y1={p} x2={100} y2={p} />)}
        {centre && <Line x1={50} y1={0} x2={50} y2={100} dash="4 3" />}
        {centre && <Line x1={0} y1={50} x2={100} y2={50} dash="4 3" />}
        {safe && (
          <g data-guide="safe">
            <path
              fillRule="evenodd" fill="rgba(0,0,0,0.32)"
              d={`M0 0H100V100H0Z M${s.left * 100} ${s.top * 100}V${100 - s.bottom * 100}H${100 - s.right * 100}V${s.top * 100}Z`}
            />
            <rect x={s.left * 100} y={s.top * 100} width={100 - (s.left + s.right) * 100} height={100 - (s.top + s.bottom) * 100} fill="none" stroke={LIGHT} strokeWidth={1} vectorEffect="non-scaling-stroke" strokeDasharray="5 3" />
          </g>
        )}
        {active.x.map((p) => <Line key={`ax${p}`} x1={p} y1={0} x2={p} y2={100} color={SNAP} width={1.5} />)}
        {active.y.map((p) => <Line key={`ay${p}`} x1={0} y1={p} x2={100} y2={p} color={SNAP} width={1.5} />)}
      </svg>
      {safe && (
        <span className="composition-guides-label" style={{ left: `${s.left * 100}%`, top: `${s.top * 100}%` }}>
          {s.kind === 'social' ? 'Safe from app buttons' : 'Safe area'}
        </span>
      )}
    </div>
  );
}
