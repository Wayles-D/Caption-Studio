/**
 * A COLOUR WHEEL (V2.9.33) — the colourist's lift / gamma / gain control.
 * Drag the dot toward a colour to push that part of the picture (shadows,
 * midtones or highlights) toward it; the further out, the stronger. The disc
 * is painted with the very hue mapping the grade uses (shared/grade.js
 * wheelVector), so the colour under the dot is the colour it adds.
 *
 * Keyboard: arrows move the dot (Shift: further), Home / Delete centres it.
 * Double-click the disc to centre it too. One Undo per drag.
 */
import { useRef } from 'react';
import { useOneUndoGesture, GradeSlider, LINK_BTN } from './controls.jsx';
import { Icon } from '../Icon.jsx';

const DISC_PX = 240; // drawn at this size, shown smaller (sharp on dense screens)
let discUrl = null;

/** The wheel's face, drawn once and shared by every wheel (a fixed picture, the same in both themes). */
function discImage() {
  if (discUrl) return discUrl;
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = DISC_PX; c.height = DISC_PX;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(DISC_PX, DISC_PX);
  const R = DISC_PX / 2;
  for (let py = 0; py < DISC_PX; py++) {
    for (let px = 0; px < DISC_PX; px++) {
      const x = (px + 0.5 - R) / R; const y = -(py + 0.5 - R) / R;
      const r = Math.hypot(x, y);
      const i = (py * DISC_PX + px) * 4;
      if (r > 1) { img.data[i + 3] = 0; continue; }
      const hue = Math.atan2(y, x);
      const k = Math.min(1, r) * 0.62;
      const rgb = [Math.cos(hue), Math.cos(hue - (2 * Math.PI) / 3), Math.cos(hue + (2 * Math.PI) / 3)].map((v) => 0.46 + v * k);
      img.data[i] = Math.max(0, Math.min(255, rgb[0] * 255));
      img.data[i + 1] = Math.max(0, Math.min(255, rgb[1] * 255));
      img.data[i + 2] = Math.max(0, Math.min(255, rgb[2] * 255));
      // A soft edge instead of jaggies.
      img.data[i + 3] = Math.round(255 * Math.min(1, (1 - r) * R));
    }
  }
  ctx.putImageData(img, 0, 0);
  discUrl = c.toDataURL();
  return discUrl;
}

const clampToDisc = (x, y) => { const r = Math.hypot(x, y); return r > 1 ? [x / r, y / r] : [x, y]; };
const pct = (v) => Math.round(v * 100);

/**
 * @param {{ id: string, label: string, title?: string, value: {x:number,y:number,l:number}, onChange: (v, opts) => void }} props
 */
export function ColorWheel({ id, label, title, value, onChange }) {
  const discRef = useRef(null);
  const g = useOneUndoGesture();
  const { x, y, l } = value;

  // Where the pointer is, in the disc's units (-1..1, y up).
  const pointerAt = (e) => {
    const box = discRef.current.getBoundingClientRect();
    const R = box.width / 2;
    return [(e.clientX - box.left - R) / R, -(e.clientY - box.top - R) / R];
  };
  const drag = useRef(null);

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.currentTarget.focus();
    g.begin();
    const at = pointerAt(e);
    // A press moves the dot there; with Shift held it stays put and the drag only nudges it.
    const pos = e.shiftKey ? [x, y] : clampToDisc(at[0], at[1]);
    drag.current = { last: at, pos };
    if (!e.shiftKey) onChange({ x: pos[0], y: pos[1], l }, g.opts());
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const at = pointerAt(e);
    // Shift: a tenth of the movement, for fine corrections.
    const k = e.shiftKey ? 0.1 : 1;
    d.pos = clampToDisc(d.pos[0] + (at[0] - d.last[0]) * k, d.pos[1] + (at[1] - d.last[1]) * k);
    d.last = at;
    onChange({ x: d.pos[0], y: d.pos[1], l }, g.opts());
  };
  const onPointerUp = () => { drag.current = null; g.end(); };

  const onKeyDown = (e) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    let nx = x; let ny = y;
    if (e.key === 'ArrowLeft') nx -= step;
    else if (e.key === 'ArrowRight') nx += step;
    else if (e.key === 'ArrowUp') ny += step;
    else if (e.key === 'ArrowDown') ny -= step;
    else if (e.key === 'Home' || e.key === 'Delete' || e.key === 'Backspace') { nx = 0; ny = 0; }
    else return;
    e.preventDefault();
    e.stopPropagation();
    [nx, ny] = clampToDisc(nx, ny);
    onChange({ x: nx, y: ny, l }, { recordHistory: true });
  };

  const moved = Math.hypot(x, y) > 1e-3;
  const changed = moved || l !== 0;
  const hueDeg = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
  return (
    <div className="flex flex-col items-center gap-2 min-w-0" id={id} title={title}>
      <div className="flex items-center justify-between w-full gap-1">
        <span className="text-[12px] font-medium text-[var(--text-secondary)] truncate">{label}</span>
        <button
          type="button" id={`${id}-reset`} className={LINK_BTN} disabled={!changed}
          aria-label={`Reset ${label}`} title={`Reset ${label}`}
          onClick={() => onChange({ x: 0, y: 0, l: 0 }, { recordHistory: true })}
        ><Icon name="reset" size={13} /></button>
      </div>
      <div
        ref={discRef}
        role="slider" tabIndex={0}
        aria-label={`${label} colour`}
        aria-valuetext={moved ? `Pushed ${pct(Math.hypot(x, y))}% toward hue ${hueDeg} degrees` : 'No colour push'}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct(Math.hypot(x, y))}
        className="cs-grade-wheel relative w-full max-w-[124px] aspect-square rounded-full cursor-crosshair touch-none outline-none select-none
          shadow-[inset_0_0_0_1px_rgba(0,0,0,0.35),0_1px_2px_rgba(0,0,0,0.25)] focus-visible:ring-2 focus-visible:ring-[var(--accent-color)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-card)]"
        style={{ backgroundImage: `url(${discImage()})`, backgroundSize: '100% 100%' }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onLostPointerCapture={onPointerUp}
        onDoubleClick={() => onChange({ x: 0, y: 0, l }, { recordHistory: true })}
        onKeyDown={onKeyDown}
      >
        {/* Crosshair through the centre. */}
        <span aria-hidden="true" className="absolute left-1/2 top-[12%] bottom-[12%] w-px -translate-x-1/2 bg-black/20" />
        <span aria-hidden="true" className="absolute top-1/2 left-[12%] right-[12%] h-px -translate-y-1/2 bg-black/20" />
        <span
          aria-hidden="true"
          className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.55),0_1px_3px_rgba(0,0,0,0.5)] pointer-events-none"
          style={{ left: `${50 + x * 50}%`, top: `${50 - y * 50}%` }}
        />
      </div>
      <div className="w-full">
        <GradeSlider
          id={`${id}-luma`} label="Brightness" value={l}
          track="linear-gradient(to right, #111 0%, #777 50%, #eee 100%)"
          onChange={(v, opts) => onChange({ x, y, l: v }, opts)}
        />
      </div>
    </div>
  );
}
