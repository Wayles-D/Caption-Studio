/**
 * REAL 3D (V2.9.121): the settings of a 3D part (shared/motionStudio/solid.js):
 * its words, picture or shape, what it is made of, how it stands, how it comes
 * in, what it does then and how it leaves. Every choice of look and move is
 * shown doing it, by the same drawing as the video.
 */
import { useEffect, useRef, useState } from 'react';
import * as motionLayers from '../../js/components/motionLayers.js';
import { liveSolids, loadSolidRenderer, solidProblem } from '../../js/components/solidSource.js';
import { valueAt, setValue, setNodeFields, updateNode } from '../../../shared/motionStudio/edit.js';
import { SOLID_SHAPES, SOLID_LOOKS, SOLID_ENTERS, SOLID_STAYS, SOLID_LIMITS, solidSafe, solidLayout, solidPose, solidBox } from '../../../shared/motionStudio/solid.js';
import { listFontOptions } from '../../../shared/fontRegistry.js';
import { motionPictureId, motionPictureSource } from '../../../shared/motionLayer.js';
import { MotionPicturePicker } from './MotionPicturePicker.jsx';
import { registerThumb, prepareThumbCanvas } from '../thumbLoop.js';
import { NumberField, TextRow, SelectRow } from '../MotionParts.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SMALL_BTN, ColorRow, Toggle, GestureSlider, Choice } from '../LayerInspectorControls.jsx';

const noRedraw = () => {};
const live = liveSolids(noRedraw);

/** The part itself, small, with one thing changed. A look stands still (drawn a few times, then left); a move plays. */
function SolidThumb({ solid, patch, moves }) {
  const ref = useRef(null); const key = JSON.stringify([solid, patch]);
  useEffect(() => {
    const canvas = ref.current; if (!canvas) return undefined;
    const [was, change] = JSON.parse(key); let seen = true; let done = false;
    // Many letters are only a grey line this small: the first few say it.
    const s = solidSafe({ ...was, ...(was.type === 'text' ? { content: was.content.trim().split(/\s+/)[0]?.slice(0, 5) || 'Abc' } : {}), size: 100, enter: 'none', stay: 'still', leave: 'none', ...change });
    const sources = { glyph: motionLayers.motionGlyphs.glyph, advance: motionLayers.motionGlyphs.advance };
    if (s.type === 'text') motionLayers.motionGlyphs.ready(s.font, s.weight);
    const watch = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => { seen = e.isIntersecting; }) : null; watch?.observe(canvas);
    const stop = registerThumb((t) => {
      if (!seen || done) return;
      const layout = solidLayout(s, sources); if (!layout?.pieces.length) return;
      const pose = solidPose(s, t, 2.6, layout.pieces.length); const still = solidPose({ ...s, enter: 'none' }, 0, 9, layout.pieces.length); const box = solidBox(s, layout, pose); const rest = solidBox(s, layout, still);
      const { ctx, cssW } = prepareThumbCanvas(canvas, 96, 64); const ratio = canvas.width / cssW;
      const k = Math.min((canvas.width * 0.8) / rest.w, (canvas.height * 0.72) / rest.h);
      const made = live({ solid: s, layout, pose, box, scale: k });
      if (!made) return;
      ctx.setTransform(k, 0, 0, k, canvas.width / 2, canvas.height / 2); ctx.drawImage(made.image, made.sx, made.sy, made.sw, made.sh, -made.w / 2, -made.h / 2, made.w, made.h);
      if (!moves && ratio > 0 && !(s.source && !made.image)) done = true;
    });
    return () => { stop(); watch?.disconnect(); };
  }, [key, moves]);
  return <canvas ref={ref} aria-hidden="true" className="block w-full aspect-[3/2] rounded-[6px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]" />;
}

function Pictures({ name, label, solid, options, value, patchOf, moves, onChoose }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className={GROUP_LABEL}>{label}</span>
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={value === o.id} data-solid={`${name}-${o.id}`} onClick={() => onChoose(o.id)}
            className={`flex flex-col gap-1 p-1 rounded-[var(--radius-sm)] border bg-[var(--bg-input)] cursor-pointer text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)] ${value === o.id ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}>
            <SolidThumb solid={solid} patch={patchOf(o.id)} moves={moves && !['none', 'still'].includes(o.id)} />
            <span className={`text-[12px] font-semibold ${value === o.id ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const TITLES = { text: '3D words', picture: '3D logo', shape: '3D shape', phone: '3D phone', laptop: '3D laptop' };

export function SolidCard({ node, t, edit, keyButton }) {
  const [openField, setOpenField] = useState(null); const [more, setMore] = useState(false); const [problem, setProblem] = useState(solidProblem());
  useEffect(() => { let on = true; loadSolidRenderer().then(() => { if (on) setProblem(solidProblem()); }); return () => { on = false; }; }, []);
  const id = node.id; const v = (k) => valueAt(node, `solid.${k}`, t);
  const now = solidSafe(Object.fromEntries(Object.keys(node.solid || {}).map((k) => [k, v(k)])));
  const set = (k, x, o) => edit((s) => setValue(s, id, `solid.${k}`, x, t), o);
  // A plain setting (never keyframed): written as it is.
  const put = (patch, o) => edit((s) => updateNode(s, id, (nd) => ({ ...nd, solid: { ...nd.solid, ...patch } })), o);
  const num = (k, label, unit = '', digits = 0) => <NumberField key={k} id={`motion-solid-${k}`} label={label} unit={unit} digits={digits} min={SOLID_LIMITS[k]?.[0]} max={SOLID_LIMITS[k]?.[1]} value={Number(v(k)) || 0} onCommit={(x) => set(k, x)} keyButton={keyButton(`solid.${k}`)} />;
  const slide = (k, label, min, max, unit = '°', step = 1) => (
    <div className="flex items-end gap-2" key={k}><div className="flex-1"><GestureSlider id={`motion-solid-${k}`} label={label} min={min} max={max} step={step} value={Math.max(min, Math.min(max, Number(v(k)) || 0))} format={(x) => `${Math.round(x)}${unit}`} write={(x, o) => set(k, x, o)} /></div>{keyButton(`solid.${k}`)}</div>
  );
  const colour = (k, label) => (
    <div className="flex items-center gap-2" key={k}><div className="flex-1"><ColorRow id={`motion-solid-${k}`} label={label} value={now[k].toUpperCase()} openField={openField} setOpenField={setOpenField} apply={(hex, o) => set(k, hex, o)} /></div>{keyButton(`solid.${k}`)}</div>
  );
  // Coming in starts where the playhead is, unless the part already has a moment it appears.
  const enter = (kind) => edit((s) => { const next = updateNode(s, id, (nd) => ({ ...nd, solid: { ...nd.solid, enter: kind } })); return kind !== 'none' && node.in === undefined && t > 0.05 ? setNodeFields(next, id, { in: Math.round(t * 100) / 100 }) : next; });
  const fonts = listFontOptions().map((f) => ({ value: f.value, label: f.label })); const things = ['phone', 'laptop'].includes(now.type); const letters = now.type === 'text';
  const moves = SOLID_ENTERS.filter((e) => letters || !e.letters);
  return (
    <>
      <div className={CARD} id="motion-part-solid">
        <span className={SECTION_TITLE}>{TITLES[now.type]}</span>
        {problem && <p role="alert" id="motion-solid-problem" className="text-[12px] text-[var(--error)] m-0">{problem}</p>}
        {letters && (
          <>
            <TextRow key={now.content} id="motion-solid-words" label="Words" required multiline max={80} value={now.content} onCommit={(x) => set('content', x)} />
            <SelectRow id="motion-solid-font" label="Font" value={now.font} options={fonts.some((f) => f.value === now.font) ? fonts : [{ value: now.font, label: now.font }, ...fonts]} onChange={(x) => put({ font: x })} />
            <Toggle id="motion-solid-bold" label="Bold" on={now.weight >= 600} onChange={(on) => put({ weight: on ? 800 : 400 })} />
          </>
        )}
        {now.type === 'shape' && (now.shape === 'path' ? <p className={HINT}>Your own shape, given thickness.</p> : <Choice idPrefix="motion-solid-shape" label="Shape" columns={3} value={now.shape} options={SOLID_SHAPES.map((x) => ({ value: x.id, label: x.label }))} onChoose={(x) => put({ shape: x })} />)}
        {(now.type === 'picture' || things) && (
          <>
            <span className={GROUP_LABEL}>{things ? 'On its screen' : 'Your logo'}</span>
            <MotionPicturePicker id="motion-solid-picture" value={motionPictureId(now.source)} onPick={(item) => put({ source: motionPictureSource(item.assetId), ...(things ? {} : { ratio: item.width > 0 && item.height > 0 ? item.width / item.height : 1 }) })} />
            {!things && <><Toggle id="motion-solid-cut" label="Cut round its shape" on={now.cut} onChange={(on) => put({ cut: on })} /><p className={HINT}>A logo on a plain or see-through background works best. Any other picture becomes a thick card.</p></>}
          </>
        )}
        {num('size', letters ? 'Letter size' : 'Size', 'px')}
        {!things && <Pictures name="look" label="Made of" solid={now} options={SOLID_LOOKS} value={now.look} patchOf={(x) => ({ look: x })} onChoose={(x) => put({ look: x })} />}
        {now.type !== 'picture' && (now.type !== 'shape' ? colour('color', things ? 'Body colour' : 'Front colour') : colour('color', 'Colour'))}
        {(now.type !== 'shape' || ['coin', 'star', 'heart', 'path'].includes(now.shape)) && colour('side', things ? 'Frame colour' : 'Side colour')}
        {!things && (now.type !== 'shape' || ['box', 'coin', 'star', 'heart', 'path'].includes(now.shape)) && slide('depth', 'How thick', 1, 120, '%')}
      </div>
      <div className={CARD} id="motion-part-solid-stand">
        <span className={SECTION_TITLE}>How it stands</span>
        {slide('turn', 'Turn sideways', -180, 180)}
        {slide('tilt', 'Tilt', -90, 90)}
        {now.type === 'laptop' && slide('open', 'How far open', 0, 130)}
        {slide('light', 'Light from', -180, 180)}
        <p className={HINT}>Give a value its diamond, move the playhead and change it: the thing turns between the two.</p>
        <button type="button" id="motion-solid-more" aria-expanded={more} className={`${SMALL_BTN} px-3 self-start`} onClick={() => setMore(!more)}>{more ? 'Fewer settings' : 'More settings'}</button>
        {more && <>{slide('roll', 'Lean', -180, 180)}{!things && slide('edge', 'Rounded edges', 0, 12, '%')}{letters && <>{num('tracking', 'Letter spacing', '%')}{num('lineHeight', 'Line height', '×', 2)}</>}</>}
      </div>
      <div className={CARD} id="motion-part-solid-moves">
        <span className={SECTION_TITLE}>How it moves</span>
        <Pictures name="enter" label="Comes in" solid={now} moves options={moves} value={now.enter} patchOf={(x) => ({ enter: x, enterTime: 1.3 })} onChoose={enter} />
        {now.enter !== 'none' && (
          <div className="flex gap-3">
            <div className="flex-1"><NumberField id="motion-solid-in" label="Starts at" unit="s" min={0} max={36000} digits={2} value={node.in ?? 0} onCommit={(x) => edit((s) => setNodeFields(s, id, { in: x }))} /></div>
            <div className="flex-1"><NumberField id="motion-solid-enterTime" label="Takes" unit="s" min={0.1} max={20} digits={2} value={now.enterTime} onCommit={(x) => put({ enterTime: x })} /></div>
          </div>
        )}
        <Pictures name="stay" label="Then" solid={now} moves options={SOLID_STAYS} value={now.stay} patchOf={(x) => ({ stay: x, pace: 2.6 })} onChoose={(x) => put({ stay: x })} />
        {now.stay !== 'still' && <NumberField id="motion-solid-pace" label="One round takes" unit="s" min={0.5} max={60} digits={1} value={now.pace} onCommit={(x) => put({ pace: x })} />}
        {now.stay === 'swing' && slide('sway', 'How far it swings', 5, 90)}
        <SelectRow id="motion-solid-leave" label="Leaves" value={now.leave} options={moves.map((x) => ({ value: x.id, label: x.id === 'none' ? 'It stays' : `${x.label}, backwards` }))} onChange={(x) => put({ leave: x })} />
      </div>
    </>
  );
}
