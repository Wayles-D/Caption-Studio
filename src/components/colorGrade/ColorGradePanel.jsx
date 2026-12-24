/**
 * THE COLOUR PANEL (V2.9.33) — proper colour grading for everyone.
 *
 * Someone who is not a colourist picks a look (each tile is THEIR frame in
 * that look), presses Auto fix, or drops in a LUT they bought or downloaded,
 * and turns the strength to taste. Someone who is can start from scratch:
 * light and colour sliders, three colour wheels (lift / gamma / gain),
 * curves for brightness and each of red, green and blue, eight colours on
 * their own, and a LUT before or after the grade. What they make can be
 * kept as their own look, or downloaded as a .cube for any other editor.
 *
 * The grade is one pure function (shared/grade.js) baked into one table:
 * the preview (gradeRenderer.js, WebGL) and the export (FFmpeg lut3d) use
 * the same table, so what is seen is what exports. It covers the whole
 * video and every cut of it, and rides along with Undo and the project.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  BASIC_LABELS, WHEELS, CURVE_CHANNELS, HSL_RANGES, HSL_LABELS, HSL_HUES, HSL_SWATCHES,
  GRADE_LOOKS, GRADE_LUT_SIZE, lookById, isNeutralGrade, autoGrade, bakeGradeLut, applyLutToPixels,
  applyGradeToPixels, decodeLutData, lutFromCube, cubeText, normalizeGrade
} from '../../../shared/grade.js';
import { storedGrade, subscribeGrade, editGrade, writeGrade, applyLook, resetGrade, gradeKeyTimes } from '../../js/components/gradeEdit.js';
import { usePlayheadTime } from '../../lib/usePlayheadTime.js';
import { ColorTimeCard } from './ColorTimeCard.jsx';
import { DreamFlashbackCard } from '../DreamFlashbackCard.jsx';
import { WaveformScope, Vectorscope } from './Scopes.jsx';
import { sampleFrame, setGradeBypass } from '../../js/components/gradeRenderer.js';
import { useGradeLibrary } from '../../store/gradeLibraryStore.js';
import { useGradeView, GRADE_TABS, GRADE_TAB_LABELS } from '../../store/gradeViewStore.js';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, INPUT, PRIMARY_BTN, SECONDARY_BTN, choiceChip } from '../LayerInspectorControls.jsx';
import { GradeSlider, GradeGroup, LINK_BTN } from './controls.jsx';
import { ColorWheel } from './ColorWheel.jsx';
import { CurveEditor } from './CurveEditor.jsx';
import { RowActions } from '../RowActions.jsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.jsx';
import { Icon } from '../Icon.jsx';
import { FavouriteStar, FavouritesRow } from '../FavouriteStar.jsx';
import { useFavourites, useFavouriteIds } from '../../store/favouritesStore.js';

const LIGHT_FIELDS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'];
const COLOUR_FIELDS = ['temperature', 'tint', 'saturation', 'vibrance'];
// Tracks that show what a slider does.
const TRACKS = {
  temperature: 'linear-gradient(to right, #3E7BD6, #9AA4AE 50%, #E3A53B)',
  tint: 'linear-gradient(to right, #3FA34D, #9AA4AE 50%, #C04BB0)',
  saturation: 'linear-gradient(to right, #8C8C8C, #B9A49A 50%, #E5484D)',
  vibrance: 'linear-gradient(to right, #8C8C8C, #A8A49A 50%, #D9822B)'
};
const CURVE_LABELS = { master: 'Brightness', r: 'Red', g: 'Green', b: 'Blue' };
const CURVE_COLOURS = { master: 'var(--text-primary)', r: '#E5484D', g: '#46A758', b: '#3E8BDD' };
const SAMPLE_W = 160;
const THUMB_LUT = 17; // previews need far fewer points than the picture
const MAX_LUT_BYTES = 40 * 1024 * 1024;
const NAME_MAX = 40;

const useGrade = () => useSyncExternalStore(subscribeGrade, storedGrade);

// ── The frame being graded ───────────────────────────────────────────────

/** The frame on screen as shot, re-read whenever the video stops somewhere new. */
function useFrameSample() {
  const [sample, setSample] = useState(() => sampleFrame(SAMPLE_W));
  // The players are outside React: listening to them is what an effect is for.
  useEffect(() => {
    let timer = 0;
    const refresh = () => { clearTimeout(timer); timer = setTimeout(() => setSample(sampleFrame(SAMPLE_W)), 120); };
    const onMedia = (e) => { if (e.target instanceof HTMLVideoElement) refresh(); };
    const events = ['seeked', 'pause', 'loadeddata'];
    events.forEach((ev) => document.addEventListener(ev, onMedia, true));
    refresh();
    return () => { clearTimeout(timer); events.forEach((ev) => document.removeEventListener(ev, onMedia, true)); };
  }, []);
  return sample;
}

let thumbCanvas = null;
/** `sample` through `table`, as a small picture. */
function pictureOf(sample, table, size) {
  if (!sample) return null;
  thumbCanvas ||= document.createElement('canvas');
  thumbCanvas.width = sample.width; thumbCanvas.height = sample.height;
  const data = new Uint8ClampedArray(sample.data);
  if (table) applyLutToPixels(data, table, size);
  thumbCanvas.getContext('2d').putImageData(new ImageData(data, sample.width, sample.height), 0, 0);
  return thumbCanvas.toDataURL('image/jpeg', 0.82);
}
const lookPicture = (sample, grade) => (sample ? pictureOf(sample, bakeGradeLut({ ...grade, amount: 100, lut: grade.lut || null }, THUMB_LUT), THUMB_LUT) : null);

// ── The levels scope ─────────────────────────────────────────────────────

/** The sampled frame in `grade`: { data, width, height } (what every scope reads). */
function gradedSample(sample, grade) {
  if (!sample) return null;
  return { data: applyGradeToPixels(new Uint8ClampedArray(sample.data), grade), width: sample.width, height: sample.height };
}

function levelsOf(graded) {
  if (!graded) return null;
  const { data } = graded;
  const bins = [new Uint32Array(64), new Uint32Array(64), new Uint32Array(64)];
  for (let i = 0; i < data.length; i += 4) { bins[0][data[i] >> 2]++; bins[1][data[i + 1] >> 2]++; bins[2][data[i + 2] >> 2]++; }
  return bins;
}
function lumaBins(sample) {
  if (!sample) return null;
  const bins = new Uint32Array(64);
  const d = sample.data;
  for (let i = 0; i < d.length; i += 4) bins[Math.min(63, Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) >> 2)]++;
  return bins;
}

/**
 * The picture's levels, red, green and blue, after the grade: how much of it
 * is dark (left) and bright (right). A scope is always drawn dark, in both
 * themes, as in every grading tool (its background and marks are fixed together).
 */
function LevelsScope({ bins }) {
  const W = 256; const H = 64;
  const max = bins ? Math.max(1, ...bins.flatMap((b) => Array.from(b).slice(1, -1))) : 1;
  const area = (b) => {
    let d = `M0,${H}`;
    for (let i = 0; i < b.length; i++) d += `L${((i / (b.length - 1)) * W).toFixed(1)},${(H - Math.min(1, b[i] / max) * (H - 4)).toFixed(1)}`;
    return `${d}L${W},${H}Z`;
  };
  return (
    <div className="relative rounded-[var(--radius-sm)] overflow-hidden bg-[#0E1013] border border-[#23262B]" id="color-grade-scope">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block w-full h-16" role="img" aria-label="Levels of the graded picture: red, green and blue, dark on the left to bright on the right">
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={f * W} y1="0" x2={f * W} y2={H} stroke="#262A30" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
        {bins && (
          <g style={{ mixBlendMode: 'screen' }}>
            <path d={area(bins[0])} fill="#E5484D" opacity="0.75" />
            <path d={area(bins[1])} fill="#46A758" opacity="0.75" />
            <path d={area(bins[2])} fill="#3E8BDD" opacity="0.75" />
          </g>
        )}
      </svg>
      <span className="absolute left-2 top-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#8A9099] pointer-events-none">Levels</span>
      {!bins && <span className="absolute inset-0 grid place-items-center text-[11px] text-[#8A9099]">Load a video to see its levels</span>}
    </div>
  );
}

// ── The top: what is on, quick actions, strength ─────────────────────────

function gradeName(grade, myLooks) {
  if (isNeutralGrade(grade)) return 'As shot';
  const id = grade?.look;
  if (id === 'auto') return 'Auto fix';
  const builtIn = id && lookById(id);
  if (builtIn) return builtIn.label;
  const mine = id && myLooks.find((l) => l.id === id);
  if (mine) return mine.name;
  if (grade?.lut && !grade.look) return grade.lut.name;
  return 'Your grade';
}

function CompareButton() {
  const [held, setHeld] = useState(false);
  const hold = (on) => { setHeld(on); setGradeBypass(on); };
  return (
    <button
      type="button" id="color-grade-compare" aria-pressed={held}
      className={`${SECONDARY_BTN} flex-1 inline-flex items-center justify-center gap-1.5 select-none touch-none ${held ? '!border-[var(--accent-color)] !text-[var(--accent-color)]' : ''}`}
      title="Hold to see the video as shot"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); hold(true); }}
      onPointerUp={() => hold(false)} onPointerCancel={() => hold(false)} onLostPointerCapture={() => hold(false)}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); hold(true); } }}
      onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') hold(false); }}
      onBlur={() => held && hold(false)}
    >
      <Icon name="show" size={14} />{held ? 'As shot' : 'Compare'}
    </button>
  );
}

const SCOPES = [
  { id: 'levels', label: 'Levels', hint: 'How much of the picture is dark (left) and bright (right), in red, green and blue.' },
  { id: 'waveform', label: 'Waveform', hint: 'Brightness across the picture, left to right. Anything pressed flat against the top or the bottom has lost its detail.' },
  { id: 'vectorscope', label: 'Vectorscope', hint: 'How colourful the picture is, and which way: further from the centre is stronger. Skin of every shade sits near the brown line.' }
];

/** The scope chosen (Levels, Waveform, Vectorscope), with one sentence on what it shows. */
function ScopeView({ graded }) {
  const scope = useGradeView((s) => s.scope);
  const setScope = useGradeView((s) => s.setScope);
  const bins = useMemo(() => (scope === 'levels' ? levelsOf(graded) : null), [scope, graded]);
  const chosen = SCOPES.find((s) => s.id === scope) || SCOPES[0];
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-1" role="radiogroup" aria-label="Scope">
        {SCOPES.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={s.id === chosen.id} id={`color-scope-${s.id}`} className={choiceChip(s.id === chosen.id)} onClick={() => setScope(s.id)}>{s.label}</button>
        ))}
      </div>
      {chosen.id === 'levels' && <LevelsScope bins={bins} />}
      {chosen.id === 'waveform' && <WaveformScope graded={graded} />}
      {chosen.id === 'vectorscope' && <Vectorscope graded={graded} />}
      <p className="m-0 text-[12px] leading-snug text-[var(--text-muted)]" id="color-scope-hint">{chosen.hint}</p>
    </div>
  );
}

function GradeHeader({ grade, sample, myLooks, onNotify }) {
  const g = normalizeGrade(grade);
  const neutral = isNeutralGrade(grade);
  const graded = useMemo(() => gradedSample(sample, grade), [sample, grade]);
  const auto = () => {
    const frame = sampleFrame(320);
    if (!frame) { onNotify?.('Pick a moment in the video first, then try Auto fix again.'); return; }
    const fixed = autoGrade(frame.data);
    writeGrade({ ...fixed, amount: g.amount, lut: g.lut });
    onNotify?.('Auto fix balanced the colour and light. Fine-tune it below.');
  };
  return (
    <div className={CARD} id="color-grade-top">
      <div className="flex items-center justify-between gap-2">
        <span className={SECTION_TITLE}>Colour grade</span>
        <span
          id="color-grade-status"
          className={`inline-flex items-center gap-1.5 max-w-[60%] h-6 px-2 rounded-full text-[11px] font-semibold border truncate
            ${neutral ? 'border-[var(--border-color)] text-[var(--text-muted)]' : 'border-[var(--accent-color)] text-[var(--accent-color)]'}`}
        >
          <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full shrink-0 ${neutral ? 'bg-[var(--text-muted)]' : 'bg-[var(--accent-color)]'}`} />
          <span className="truncate">{gradeName(grade, myLooks)}</span>
        </span>
      </div>
      <ScopeView graded={graded} />
      <div className="flex items-center gap-2">
        <button type="button" id="color-grade-auto" className={`${PRIMARY_BTN} flex-1 inline-flex items-center justify-center gap-1.5`} onClick={auto}>
          <Icon name="sparkles" size={14} />Auto fix
        </button>
        <CompareButton />
        <button
          type="button" id="color-grade-reset" className={`${SECONDARY_BTN} w-ctl-lg shrink-0 inline-flex items-center justify-center`}
          disabled={!grade} aria-label="Reset the colour grade" title="Back to as shot (Undo brings it back)"
          onClick={resetGrade}
        ><Icon name="reset" size={14} /></button>
      </div>
      <GradeSlider
        id="color-grade-amount" label="Strength" value={g.amount} min={0} max={100} rest={100}
        format={(v) => `${Math.round(v)}%`}
        onChange={(v, opts) => editGrade((d) => { d.amount = v; }, opts)}
      />
    </div>
  );
}

// ── Looks ────────────────────────────────────────────────────────────────

function LookTile({ id, label, picture, on, onPick, star = null }) {
  return (
    <div className="relative min-w-0">
    <button
      type="button" role="radio" aria-checked={on} id={id} onClick={onPick}
      className="group w-full flex flex-col gap-1.5 p-0 border-0 bg-transparent cursor-pointer text-left min-w-0 outline-none"
    >
      <span
        className={`relative block w-full aspect-video rounded-[var(--radius-sm)] overflow-hidden bg-[var(--bg-input)] transition-shadow duration-150
          ${on ? 'shadow-[0_0_0_2px_var(--accent-color)]' : 'shadow-[0_0_0_1px_var(--border-color)] group-hover:shadow-[0_0_0_1px_var(--accent-color)]'}
          group-focus-visible:shadow-[0_0_0_2px_var(--accent-color)]`}
      >
        {picture
          ? <img src={picture} alt="" className="absolute inset-0 w-full h-full object-cover" draggable="false" />
          : <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-br from-[var(--border-color-hover)] to-[var(--bg-input)]" />}
        {on && (
          <span className="absolute right-1 top-1 w-4 h-4 rounded-full bg-[var(--accent-color)] text-[var(--text-on-accent)] grid place-items-center" aria-hidden="true">
            <Icon name="check" size={10} />
          </span>
        )}
      </span>
      <span className={`text-[11px] leading-tight truncate ${on ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{label}</span>
    </button>
    {star && <FavouriteStar kind="look" id={star} name={label} className="absolute -top-1.5 -left-1.5" />}
    </div>
  );
}

function LooksCard({ grade, sample, myLooks, onAskDelete }) {
  const neutralNoLut = isNeutralGrade({ ...normalizeGrade(grade), lut: null });
  const pictures = useMemo(() => ({
    asShot: pictureOf(sample, null),
    ...Object.fromEntries(GRADE_LOOKS.map((l) => [l.id, lookPicture(sample, l.grade)])),
    ...Object.fromEntries(myLooks.map((l) => [l.id, lookPicture(sample, l.grade)]))
  }), [sample, myLooks]);
  // FAVOURITES (V2.9.59): starred looks, built-in and your own, first.
  const starred = useFavouriteIds('look').map((id) => {
    const builtIn = GRADE_LOOKS.find((l) => l.id === id);
    if (builtIn) return { id, label: builtIn.label, grade: builtIn.grade };
    const mine = myLooks.find((l) => l.id === id);
    return mine ? { id, label: mine.name, grade: mine.grade } : null;
  }).filter(Boolean);
  return (
    <div className={CARD} id="color-grade-looks">
      <div className="flex items-baseline justify-between gap-2">
        <span className={SECTION_TITLE}>Looks</span>
        <span className="text-[11px] text-[var(--text-muted)]">Your frame, in each look</span>
      </div>
      <FavouritesRow id="color-look-favourites" count={starred.length} columns="grid-cols-3 gap-y-3">
        {starred.map((l) => (
          <LookTile key={l.id} id={`color-look-fav-${l.id}`} label={l.label} picture={pictures[l.id]} star={l.id} on={grade?.look === l.id && !neutralNoLut} onPick={() => applyLook(l.grade, l.id)} />
        ))}
      </FavouritesRow>
      <div className="grid grid-cols-3 gap-x-2 gap-y-3" role="radiogroup" aria-label="Looks">
        <LookTile id="color-look-none" label="As shot" picture={pictures.asShot} on={neutralNoLut} onPick={() => applyLook(null, null)} />
        {GRADE_LOOKS.map((l) => (
          <LookTile key={l.id} id={`color-look-${l.id}`} label={l.label} picture={pictures[l.id]} star={l.id} on={grade?.look === l.id && !neutralNoLut} onPick={() => applyLook(l.grade, l.id)} />
        ))}
      </div>
      {myLooks.length > 0 && (
        <GradeGroup title="Your looks">
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5" id="color-my-looks">
            {myLooks.map((l) => {
              const on = grade?.look === l.id;
              return (
                <li key={l.id} className={`flex items-center gap-2 pl-1.5 pr-1 py-1 rounded-[var(--radius-sm)] border ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)]'} bg-[var(--bg-input)]`}>
                  <button type="button" className="flex-1 min-w-0 flex items-center gap-2 border-0 bg-transparent p-0 cursor-pointer text-left" onClick={() => applyLook(l.grade, l.id)} aria-pressed={on}>
                    <span className="w-12 aspect-video rounded-[4px] overflow-hidden bg-[var(--border-color)] shrink-0">
                      {pictures[l.id] && <img src={pictures[l.id]} alt="" className="w-full h-full object-cover" draggable="false" />}
                    </span>
                    <span className={`truncate text-[12px] ${on ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{l.name}</span>
                  </button>
                  <FavouriteStar kind="look" id={l.id} name={l.name} className="relative shrink-0" />
                  <RowActions label={`More actions for ${l.name}`} items={[
                    { label: 'Use this look', icon: 'check', onSelect: () => applyLook(l.grade, l.id) },
                    { label: 'Download as .cube', icon: 'download', onSelect: () => downloadCube(l.grade, l.name) },
                    { label: 'Delete', icon: 'trash', danger: true, onSelect: () => onAskDelete({ kind: 'look', item: l }) }
                  ]} />
                </li>
              );
            })}
          </ul>
        </GradeGroup>
      )}
    </div>
  );
}

// ── The tabs ─────────────────────────────────────────────────────────────

function BasicTab({ g }) {
  const field = (f) => (
    <GradeSlider
      key={f} id={`color-grade-${f}`} label={BASIC_LABELS[f]} value={g.basic[f]} track={TRACKS[f] || null}
      onChange={(v, opts) => editGrade((d) => { d.basic[f] = v; }, opts)}
    />
  );
  const resetFields = (fields) => editGrade((d) => { fields.forEach((f) => { d.basic[f] = 0; }); });
  const any = (fields) => fields.some((f) => g.basic[f] !== 0);
  return (
    <div className="flex flex-col gap-5">
      <GradeGroup title="Light" action={<button type="button" className={LINK_BTN} disabled={!any(LIGHT_FIELDS)} onClick={() => resetFields(LIGHT_FIELDS)} id="color-grade-light-reset">Reset</button>}>
        {LIGHT_FIELDS.map(field)}
      </GradeGroup>
      <GradeGroup title="Colour" action={<button type="button" className={LINK_BTN} disabled={!any(COLOUR_FIELDS)} onClick={() => resetFields(COLOUR_FIELDS)} id="color-grade-colour-reset">Reset</button>}>
        {COLOUR_FIELDS.map(field)}
      </GradeGroup>
    </div>
  );
}

const WHEEL_SHORT = { lift: 'Shadows', gamma: 'Midtones', gain: 'Highlights' };
const WHEEL_TITLES = {
  lift: 'Lift: tints and brightens or darkens the dark parts',
  gamma: 'Gamma: tints and brightens or darkens the middle tones',
  gain: 'Gain: tints and brightens or darkens the bright parts'
};

function WheelsTab({ g }) {
  return (
    <div className="flex flex-col gap-3">
      <p className={HINT}>Drag a dot toward a colour to tint that part of the picture. Hold Shift for fine moves; double-click a wheel to centre it.</p>
      <div className="grid grid-cols-3 gap-3">
        {WHEELS.map((w) => (
          <ColorWheel
            key={w} id={`color-wheel-${w}`} label={WHEEL_SHORT[w]} title={WHEEL_TITLES[w]} value={g.wheels[w]}
            onChange={(v, opts) => editGrade((d) => { d.wheels[w] = v; }, opts)}
          />
        ))}
      </div>
    </div>
  );
}

function CurvesTab({ g, sample }) {
  const channel = useGradeView((s) => s.curveChannel);
  const setChannel = useGradeView((s) => s.setCurveChannel);
  const ch = CURVE_CHANNELS.includes(channel) ? channel : 'master';
  const histogram = useMemo(() => lumaBins(sample), [sample]);
  const isIdentity = (pts) => pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 1 && pts[1][1] === 1;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-color)]" role="radiogroup" aria-label="Curve">
          {CURVE_CHANNELS.map((c) => (
            <button
              key={c} type="button" role="radio" aria-checked={ch === c} id={`color-curve-${c}`}
              className={`inline-flex items-center gap-1.5 h-ctl-sm px-3 rounded-md border-0 text-[12px] font-semibold cursor-pointer transition-colors
                ${ch === c ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]' : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
              onClick={() => setChannel(c)}
            >
              <span aria-hidden="true" className="w-2 h-2 rounded-full" style={{ background: CURVE_COLOURS[c], boxShadow: c === 'master' ? 'inset 0 0 0 1px var(--border-color-hover)' : 'none' }} />
              {CURVE_LABELS[c]}
              {!isIdentity(g.curves[c]) && <span className="sr-only"> (changed)</span>}
            </button>
          ))}
        </div>
        <button
          type="button" id="color-curve-reset" className={LINK_BTN} disabled={isIdentity(g.curves[ch])}
          onClick={() => editGrade((d) => { d.curves[ch] = [[0, 0], [1, 1]]; })}
        >Reset</button>
      </div>
      <CurveEditor
        id="color-curve-editor" points={g.curves[ch]} colour={CURVE_COLOURS[ch]} label={CURVE_LABELS[ch]}
        histogram={histogram}
        onChange={(pts, opts) => editGrade((d) => { d.curves[ch] = pts; }, opts)}
      />
      <p className={HINT}>Click the line to add a point and drag it. Up brightens, down darkens; an S shape adds contrast. Double-click a point to remove it.</p>
    </div>
  );
}

const hueTrack = (h) => `linear-gradient(to right, hsl(${h - 30} 75% 55%), hsl(${h} 75% 55%) 50%, hsl(${h + 30} 75% 55%))`;

function ColoursTab({ g }) {
  const range = useGradeView((s) => s.hslRange);
  const setRange = useGradeView((s) => s.setHslRange);
  const r = HSL_RANGES.includes(range) ? range : 'orange';
  const v = g.hsl[r];
  const swatch = HSL_SWATCHES[r];
  const edited = (k) => g.hsl[k].h || g.hsl[k].s || g.hsl[k].l;
  return (
    <div className="flex flex-col gap-4">
      <p className={HINT}>Change one colour without touching the rest: bluer skies, greener grass, warmer skin.</p>
      <div className="flex items-center justify-between gap-1" role="radiogroup" aria-label="Colour to change">
        {HSL_RANGES.map((k) => (
          <button
            key={k} type="button" role="radio" aria-checked={r === k} id={`color-hsl-${k}`} aria-label={HSL_LABELS[k]} title={HSL_LABELS[k]}
            className="relative grid place-items-center w-9 h-9 rounded-full border-0 bg-transparent p-0 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-color)]"
            onClick={() => setRange(k)}
          >
            <span
              className={`block w-6 h-6 rounded-full transition-shadow ${r === k ? 'shadow-[0_0_0_2px_var(--bg-card),0_0_0_4px_var(--accent-color)]' : 'shadow-[inset_0_0_0_1px_rgba(0,0,0,0.2)]'}`}
              style={{ background: HSL_SWATCHES[k] }}
            />
            {edited(k) ? <span aria-hidden="true" className="absolute bottom-0 w-1 h-1 rounded-full bg-[var(--text-primary)]" /> : null}
          </button>
        ))}
      </div>
      <GradeGroup
        title={HSL_LABELS[r]}
        action={<button type="button" className={LINK_BTN} disabled={!edited(r)} id="color-hsl-reset" onClick={() => editGrade((d) => { d.hsl[r] = { h: 0, s: 0, l: 0 }; })}>Reset</button>}
      >
        <GradeSlider id="color-hsl-hue" label="Hue" value={v.h} track={hueTrack(HSL_HUES[r])} onChange={(x, opts) => editGrade((d) => { d.hsl[r].h = x; }, opts)} />
        <GradeSlider id="color-hsl-saturation" label="Saturation" value={v.s} track={`linear-gradient(to right, #8C8C8C, ${swatch})`} onChange={(x, opts) => editGrade((d) => { d.hsl[r].s = x; }, opts)} />
        <GradeSlider id="color-hsl-brightness" label="Brightness" value={v.l} track={`linear-gradient(to right, #1A1A1A, ${swatch} 50%, #F2F2F2)`} onChange={(x, opts) => editGrade((d) => { d.hsl[r].l = x; }, opts)} />
      </GradeGroup>
    </div>
  );
}

const baseName = (file) => file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 80) || 'LUT';

function LutTab({ g, sample, luts, onNotify, onAskDelete }) {
  const inputRef = useRef(null);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const addLut = useGradeLibrary((s) => s.addLut);
  const pictures = useMemo(() => Object.fromEntries(luts.map((l) => [l.id, pictureOf(sample, decodeLutData(l.data, l.size), l.size)])), [sample, luts]);

  const pickLut = (item) => editGrade((d) => {
    d.lut = { id: item.id, name: item.name, size: item.size, data: item.data, amount: d.lut?.amount ?? 100, first: d.lut?.first ?? false };
  });

  const importFiles = async (files) => {
    setError('');
    const list = Array.from(files || []);
    if (!list.length) return;
    let last = null; const problems = [];
    for (const file of list) {
      if (!/\.cube$/i.test(file.name)) { problems.push(`${file.name} is not a .cube file.`); continue; }
      if (file.size > MAX_LUT_BYTES) { problems.push(`${file.name} is too big to be a LUT.`); continue; }
      let text = '';
      try { text = await file.text(); } catch { problems.push(`${file.name} could not be read.`); continue; }
      const made = lutFromCube(text, baseName(file));
      if (made.error) { problems.push(`${file.name}: ${made.error}`); continue; }
      const item = await addLut({ name: baseName(file), size: made.lut.size, data: made.lut.data });
      if (!item.saved) problems.push(`${item.name} works now, but this device would not keep it for next time.`);
      last = item;
    }
    if (last) {
      pickLut(last);
      onNotify?.(list.length > 1 ? `Added ${list.length - problems.length} LUTs. ${last.name} is on.` : `${last.name} is on. It is kept on this device for every project.`);
    }
    if (problems.length) setError(problems.join(' '));
  };

  return (
    <div className="flex flex-col gap-4">
      {g.lut ? (
        <div className="flex flex-col gap-3 p-3 rounded-[var(--radius-sm)] border border-[var(--accent-color)] bg-[var(--bg-input)]" id="color-lut-current">
          <div className="flex items-center gap-2 min-w-0">
            <Icon name="aperture" size={15} className="text-[var(--accent-color)] shrink-0" />
            <span className="flex-1 truncate text-[13px] font-semibold text-[var(--text-primary)]" title={g.lut.name}>{g.lut.name}</span>
            <button type="button" id="color-lut-remove" className={LINK_BTN} onClick={() => editGrade((d) => { d.lut = null; })}>Remove</button>
          </div>
          <GradeSlider id="color-lut-amount" label="LUT strength" value={g.lut.amount} min={0} max={100} rest={100} format={(v) => `${Math.round(v)}%`}
            onChange={(v, opts) => editGrade((d) => { d.lut.amount = v; }, opts)} />
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox" id="color-lut-first" className="mt-0.5 w-4 h-4 accent-[var(--accent-color)] cursor-pointer"
              checked={g.lut.first} onChange={(e) => editGrade((d) => { d.lut.first = e.target.checked; })}
            />
            <span className="flex flex-col gap-0.5">
              <span className="text-[12px] font-medium text-[var(--text-primary)]">Use it before the grade</span>
              <span className="text-[11px] text-[var(--text-muted)]">For camera LUTs that turn flat or log footage into normal colour. Leave off for creative looks.</span>
            </span>
          </label>
        </div>
      ) : (
        <p className={HINT}>A LUT is a ready-made colour look in a .cube file, from a camera maker, a colourist or a pack you bought. Every grading app can make one.</p>
      )}

      <div
        className={`flex flex-col items-center gap-2 px-3 py-4 rounded-[var(--radius-sm)] border border-dashed text-center transition-colors
          ${dragOver ? 'border-[var(--accent-color)] bg-[var(--bg-input)]' : 'border-[var(--border-color-hover)]'}`}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); importFiles(e.dataTransfer.files); }}
      >
        <button type="button" id="color-lut-import" className={`${SECONDARY_BTN} px-4 inline-flex items-center gap-1.5`} onClick={() => inputRef.current?.click()}>
          <Icon name="file-up" size={14} />Import .cube LUTs
        </button>
        <span className="text-[11px] text-[var(--text-muted)]">or drop them here. Several at once is fine.</span>
        <input
          ref={inputRef} type="file" accept=".cube" multiple hidden id="color-lut-file"
          onChange={(e) => { importFiles(e.target.files); e.target.value = ''; }}
        />
      </div>
      {error && <p role="alert" id="color-lut-error" className="m-0 text-[12px] text-[var(--error)]">{error}</p>}

      {luts.length > 0 && (
        <GradeGroup title="Your LUTs">
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5" id="color-lut-list">
            {luts.map((l) => {
              const on = g.lut?.id === l.id;
              return (
                <li key={l.id} className={`flex items-center gap-2 pl-1.5 pr-1 py-1 rounded-[var(--radius-sm)] border ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)]'} bg-[var(--bg-input)]`}>
                  <button type="button" className="flex-1 min-w-0 flex items-center gap-2 border-0 bg-transparent p-0 cursor-pointer text-left" aria-pressed={on} onClick={() => pickLut(l)}>
                    <span className="w-12 aspect-video rounded-[4px] overflow-hidden bg-[var(--border-color)] shrink-0">
                      {pictures[l.id] && <img src={pictures[l.id]} alt="" className="w-full h-full object-cover" draggable="false" />}
                    </span>
                    <span className={`truncate text-[12px] ${on ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{l.name}</span>
                  </button>
                  <RowActions label={`More actions for ${l.name}`} items={[
                    { label: 'Use this LUT', icon: 'check', onSelect: () => pickLut(l) },
                    { label: 'Download as .cube', icon: 'download', onSelect: () => downloadText(cubeText(decodeLutData(l.data, l.size), l.size, l.name), l.name) },
                    { label: 'Delete', icon: 'trash', danger: true, onSelect: () => onAskDelete({ kind: 'lut', item: l }) }
                  ]} />
                </li>
              );
            })}
          </ul>
        </GradeGroup>
      )}
    </div>
  );
}

function GradeTabs({ g, sample, luts, onNotify, onAskDelete }) {
  const tab = useGradeView((s) => s.tab);
  const setTab = useGradeView((s) => s.setTab);
  const active = GRADE_TABS.includes(tab) ? tab : 'basic';
  const onKey = (e) => {
    const i = GRADE_TABS.indexOf(active);
    let next = null;
    if (e.key === 'ArrowRight') next = GRADE_TABS[(i + 1) % GRADE_TABS.length];
    if (e.key === 'ArrowLeft') next = GRADE_TABS[(i - 1 + GRADE_TABS.length) % GRADE_TABS.length];
    if (e.key === 'Home') next = GRADE_TABS[0];
    if (e.key === 'End') next = GRADE_TABS[GRADE_TABS.length - 1];
    if (!next) return;
    e.preventDefault();
    setTab(next);
    requestAnimationFrame(() => document.getElementById(`color-tab-${next}`)?.focus());
  };
  return (
    <div className={CARD} id="color-grade-tabs">
      <div role="tablist" aria-label="Grade controls" className="grid grid-cols-5 gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-color)]" onKeyDown={onKey}>
        {GRADE_TABS.map((t) => (
          <button
            key={t} type="button" role="tab" id={`color-tab-${t}`} aria-selected={active === t} aria-controls="color-tab-panel" tabIndex={active === t ? 0 : -1}
            className={`h-ctl-sm rounded-md border-0 text-[12px] font-semibold cursor-pointer transition-colors outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent-color)]
              ${active === t ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]' : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}
            onClick={() => setTab(t)}
          >{GRADE_TAB_LABELS[t]}</button>
        ))}
      </div>
      <div role="tabpanel" id="color-tab-panel" aria-labelledby={`color-tab-${active}`} className="pt-1">
        {active === 'basic' && <BasicTab g={g} />}
        {active === 'wheels' && <WheelsTab g={g} />}
        {active === 'curves' && <CurvesTab g={g} sample={sample} />}
        {active === 'colours' && <ColoursTab g={g} />}
        {active === 'lut' && <LutTab g={g} sample={sample} luts={luts} onNotify={onNotify} onAskDelete={onAskDelete} />}
      </div>
    </div>
  );
}

// ── Keep and share ───────────────────────────────────────────────────────

function downloadText(text, name) {
  const blob = new Blob([text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${String(name || 'BHYND grade').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'BHYND grade'}.cube`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function downloadCube(grade, name) {
  downloadText(cubeText(bakeGradeLut({ ...normalizeGrade(grade), amount: 100 }, GRADE_LUT_SIZE), GRADE_LUT_SIZE, name), name);
}

function nameProblem(name, myLooks) {
  const n = name.trim();
  if (!n) return 'Give your look a name.';
  if (n.length > NAME_MAX) return `Keep the name to ${NAME_MAX} characters or fewer.`;
  if (myLooks.some((l) => l.name.toLowerCase() === n.toLowerCase())) return 'You already have a look with that name. Pick another.';
  return '';
}

function KeepCard({ grade, myLooks, onNotify }) {
  const draft = useGradeView((s) => s.lookDraft);
  const setDraft = useGradeView((s) => s.setLookDraft);
  const addLook = useGradeLibrary((s) => s.addLook);
  const [touched, setTouched] = useState(false);
  const neutral = isNeutralGrade(grade);
  const open = draft !== null;
  const name = draft?.name ?? '';
  const problem = nameProblem(name, myLooks);
  const showProblem = touched && problem;

  const save = async (e) => {
    e.preventDefault();
    setTouched(true);
    if (problem || neutral) return;
    const g = normalizeGrade(grade);
    const item = await addLook({ name: name.trim(), grade: { ...g, look: null } });
    // The grade is now this look, so the gallery shows it chosen.
    writeGrade({ ...g, look: item.id });
    setDraft(null);
    setTouched(false);
    onNotify?.(item.saved ? `Saved "${item.name}" to your looks.` : `"${item.name}" is in your looks for now, but this device would not keep it for next time.`);
  };

  return (
    <div className={CARD} id="color-grade-keep">
      <span className={SECTION_TITLE}>Keep and share</span>
      {open ? (
        <form className="flex flex-col gap-2" onSubmit={save} noValidate id="color-look-form">
          <label htmlFor="color-look-name" className={GROUP_LABEL}>Name of your look</label>
          <input
            id="color-look-name" className={`${INPUT} ${showProblem ? '!border-[var(--error)]' : ''}`} autoFocus
            value={name} maxLength={NAME_MAX + 10} placeholder="For example: Warm interviews"
            aria-invalid={!!showProblem} aria-describedby={showProblem ? 'color-look-name-error' : undefined}
            onChange={(e) => setDraft(e.target.value)} onBlur={() => setTouched(true)}
          />
          {showProblem && <p id="color-look-name-error" role="alert" className="m-0 text-[12px] text-[var(--error)]">{problem}</p>}
          <div className="flex gap-2">
            <button type="submit" id="color-look-save" className={`${PRIMARY_BTN} flex-1`} disabled={neutral}>Save look</button>
            <button type="button" id="color-look-cancel" className={`${SECONDARY_BTN} flex-1`} onClick={() => { setDraft(null); setTouched(false); }}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" id="color-look-new" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} disabled={neutral} onClick={() => setDraft('')}>
            <Icon name="save" size={14} />Save as my look
          </button>
          <button type="button" id="color-grade-download" className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} disabled={neutral}
            onClick={() => downloadCube(grade, gradeName(grade, myLooks) === 'As shot' ? 'BHYND grade' : gradeName(grade, myLooks))}
          >
            <Icon name="download" size={14} />Download .cube
          </button>
        </div>
      )}
      <p className={HINT}>{neutral ? 'Make a grade first, then keep it for other videos or take it to another editor.' : 'Your looks are kept on this device for every project. The .cube works in Premiere, DaVinci Resolve, Final Cut and CapCut.'}</p>
    </div>
  );
}

// ── The panel ────────────────────────────────────────────────────────────

export function ColorGradePanel({ onNotify }) {
  const grade = useGrade();
  const g = useMemo(() => normalizeGrade(grade), [grade]);
  const sample = useFrameSample();
  const luts = useGradeLibrary((s) => s.luts);
  const myLooks = useGradeLibrary((s) => s.looks);
  const load = useGradeLibrary((s) => s.load);
  const removeLut = useGradeLibrary((s) => s.removeLut);
  const removeLook = useGradeLibrary((s) => s.removeLook);
  const [asking, setAsking] = useState(null);
  // With colour keyframes, what the controls show changes as the playhead moves (V2.9.60).
  const keyed = useSyncExternalStore(subscribeGrade, () => gradeKeyTimes().length > 0);
  // Five times a second is plenty for the sample picture and scopes (every frame made playback stutter).
  usePlayheadTime(keyed, 0.2);
  // The library is on the device (IndexedDB): read it the first time the panel opens.
  useEffect(() => { load(); }, [load]);

  const confirmDelete = async () => {
    const { kind, item } = asking;
    setAsking(null);
    if (kind === 'lut') {
      await removeLut(item.id);
      onNotify?.(`Deleted ${item.name}. Videos already using it keep their colour.`);
    } else {
      await removeLook(item.id);
      useFavourites.getState().forget('look', item.id);
      onNotify?.(`Deleted "${item.name}" from your looks.`);
    }
  };

  return (
    <div className="flex flex-col gap-3" id="color-grade-panel">
      <GradeHeader grade={grade} sample={sample} myLooks={myLooks} onNotify={onNotify} />
      <ColorTimeCard onNotify={onNotify} />
      <LooksCard grade={grade} sample={sample} myLooks={myLooks} onAskDelete={setAsking} />
      <DreamFlashbackCard idPrefix="color" onNotify={onNotify} />
      <GradeTabs g={g} sample={sample} luts={luts} onNotify={onNotify} onAskDelete={setAsking} />
      <KeepCard grade={grade} myLooks={myLooks} onNotify={onNotify} />
      <ConfirmDialog
        open={!!asking} id="color-delete-dialog" danger
        title={asking?.kind === 'lut' ? 'Delete this LUT?' : 'Delete this look?'}
        message={asking ? `"${asking.item.name}" will be removed from this device. Videos that already use it keep their colour.` : ''}
        confirmLabel="Delete" onConfirm={confirmDelete} onCancel={() => setAsking(null)}
      />
    </div>
  );
}
