/**
 * WHAT THE FLYING CAMERA VISITS (V2.9.138): pictures and words in order, one
 * row each. Drag a row by its handle (or press the arrow keys on it) to change
 * the order; a drag is one Undo step, made when it is let go. Each row opens
 * to change its picture, how long the camera stays, and the word it waits for.
 * The rules: shared/motionStudio/flightScenes.js.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { EXAMPLE_STOPS, MAX_STOPS, STAYS, STOP_TEXT_MAX } from '../../../shared/motionStudio/flightScenes.js';
import { motionPictureId, motionPictureSource } from '../../../shared/motionLayer.js';
import { getMediaItems, ensureMediaThumb, useMediaThumbs } from '../../js/components/mediaLibrary.js';
import { openCutout, canCutOut } from '../../js/components/pictureCutout.js';
import { toneOfPicture, topOfCutout } from '../../js/components/pictureTone.js';
import { MotionPicturePicker, MotionPicturesPicker, getPictures, subscribeMedia } from './MotionPicturePicker.jsx';
import { Icon } from '../Icon.jsx';
import { RowActions } from '../RowActions.jsx';
import { GROUP_LABEL, HINT, INPUT, SMALL_BTN, ICON_BTN, Choice } from '../LayerInspectorControls.jsx';

const EXAMPLE = JSON.stringify(EXAMPLE_STOPS);
const ratioOf = (item) => (item?.width > 0 && item?.height > 0 ? item.width / item.height : 1);
const pictureStop = (assetId) => ({ source: motionPictureSource(assetId), ratio: ratioOf(getMediaItems().find((i) => i.assetId === assetId)), text: '', word: '', stay: 'normal', tone: '', front: '', lift: 0 });
const moved = (list, from, to) => { const next = list.slice(); next.splice(to, 0, next.splice(from, 1)[0]); return next; };

function Thumb({ assetId }) {
  const thumb = useMediaThumbs((s) => s.thumbs[assetId]); const item = useSyncExternalStore(subscribeMedia, getPictures).find((p) => p.assetId === assetId);
  return (
    <span ref={(el) => { if (el && item) ensureMediaThumb(item); }} className="shrink-0 grid place-items-center size-9 rounded-[6px] overflow-hidden bg-[var(--bg-hover)] text-[var(--text-secondary)]" aria-hidden="true">
      {thumb?.url ? <img src={thumb.url} alt="" draggable={false} className="block w-full h-full object-cover" /> : <Icon name={assetId ? 'picture' : 'text'} size={16} />}
    </span>
  );
}

const itemOf = (source) => getMediaItems().find((i) => i.assetId === motionPictureId(source)) || null;

/** `canStand`: this look lets what is in a photo stand out of it. */
export function StopsField({ id, label, value, follows, canStand = false, onChange }) {
  const [open, setOpen] = useState(null); const [picking, setPicking] = useState(false); const [drag, setDrag] = useState(null); const [said, setSaid] = useState('');
  const rows = useRef([]); const typing = useRef(false); const focusNext = useRef(null); const holding = useRef(null);
  const examples = JSON.stringify(value) === EXAMPLE; const full = value.length >= MAX_STOPS;
  // Each picture's own colour, worked out once after it is picked. Not a change you made, so not an Undo step.
  const latest = useRef(null); latest.current = { value, onChange }; const missing = value.filter((s) => s.source && !s.tone).map((s) => s.source).join();
  useEffect(() => {
    if (!missing) return undefined;
    let here = true;
    Promise.all(missing.split(',').map(async (source) => [source, await toneOfPicture(motionPictureId(source))])).then((found) => {
      const tones = new Map(found.filter(([, tone]) => tone));
      if (here && tones.size) latest.current.onChange(latest.current.value.map((s) => (s.source && !s.tone && tones.has(s.source) ? { ...s, tone: tones.get(s.source) } : s)), { recordHistory: false });
    });
    return () => { here = false; };
  }, [missing]);
  // Cut out on this device, then put back over the photo with its top a little lower, so a head or a leaf rises out of it.
  const standOut = (source) => openCutout({ item: itemOf(source), whole: true, onDone: async (cut) => {
    const top = await topOfCutout(cut.assetId); const lift = Math.min(0.42, top + 0.13);
    latest.current.onChange(latest.current.value.map((s) => (s.source === source ? { ...s, front: motionPictureSource(cut.assetId), lift } : s)));
  } });
  const patch = (i, fields, o) => onChange(value.map((s, j) => (j === i ? { ...s, ...fields } : s)), o);
  const move = (from, to) => { if (to < 0 || to >= value.length || to === from) return; setOpen(null); onChange(moved(value, from, to)); setSaid(`Number ${from + 1} is now number ${to + 1}.`); };
  const nameOf = (s, i) => s.text.trim() || (s.source ? `picture ${i + 1}` : `words ${i + 1}`);

  // The row follows the finger; the others make room where it would land.
  const grab = (e, i) => {
    if (e.button > 0) return;
    e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); setOpen(null);
    const boxes = rows.current.slice(0, value.length).map((el) => el.getBoundingClientRect());
    holding.current = { from: i, to: i, y0: e.clientY, middles: boxes.map((b) => b.top + b.height / 2), step: boxes.length > 1 ? boxes[1].top - boxes[0].top : 0 };
    setDrag({ from: i, to: i, dy: 0 });
  };
  const pull = (e) => {
    const h = holding.current; if (!h) return;
    const dy = e.clientY - h.y0; const at = h.middles[h.from] + dy; let to = h.from;
    while (to < h.middles.length - 1 && at > h.middles[to + 1] - h.step / 2) to += 1;
    while (to > 0 && at < h.middles[to - 1] + h.step / 2) to -= 1;
    h.to = to; setDrag({ from: h.from, to, dy });
  };
  const drop = (keep) => { const h = holding.current; holding.current = null; setDrag(null); if (h && keep) move(h.from, h.to); };
  const shiftOf = (i) => { if (!drag) return undefined; const { from, to, dy } = drag; const step = holding.current?.step || 0; if (i === from) return `translateY(${dy}px)`; if (i > from && i <= to) return `translateY(${-step}px)`; if (i < from && i >= to) return `translateY(${step}px)`; return undefined; };

  const chosen = value.map((s) => motionPictureId(s.source)).filter(Boolean);
  // Pressed in Media: a new stop at the end; pressed again: its stop goes.
  const setPictures = (ids) => {
    const kept = (examples ? [] : value).filter((s) => !s.source || ids.includes(motionPictureId(s.source)));
    onChange([...kept, ...ids.filter((a) => !chosen.includes(a)).map(pictureStop)].slice(0, MAX_STOPS));
  };
  const addWords = () => { focusNext.current = value.length; onChange([...value, { source: '', ratio: 1, text: '', word: '', stay: 'normal', tone: '', front: '', lift: 0 }]); };
  const flown = value.filter((s) => s.source || s.text.trim()).length;

  return (
    <div className="flex flex-col gap-2" id={id}>
      <span className={GROUP_LABEL}>{label}</span>
      <ol className="flex flex-col gap-1.5 m-0 p-0 list-none">
        {value.map((s, i) => {
          const isOpen = open === i; const held = drag?.from === i;
          return (
            <li key={i} ref={(el) => { rows.current[i] = el; }} data-stop={i + 1}
              className={`rounded-[var(--radius-sm)] border bg-[var(--bg-card)] ${held ? 'relative z-10 border-[var(--accent-color)] shadow-lg' : 'border-[var(--border-color)]'}`}
              style={{ transform: shiftOf(i), transition: drag && !held ? 'transform 140ms ease' : undefined }}>
              <div className="flex items-center gap-1.5 p-1.5">
                <button type="button" id={`${id}-grab-${i + 1}`} aria-label={`Move ${nameOf(s, i)}. Number ${i + 1} of ${value.length}. Drag it, or press the up and down arrow keys.`}
                  className="shrink-0 grid place-items-center w-7 h-9 border-0 bg-transparent rounded-[6px] text-[var(--text-secondary)] cursor-grab active:cursor-grabbing touch-none hover:bg-[var(--bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
                  onPointerDown={(e) => grab(e, i)} onPointerMove={pull} onPointerUp={() => drop(true)} onPointerCancel={() => drop(false)}
                  onKeyDown={(e) => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!by) return; e.preventDefault(); const to = i + by; if (to < 0 || to >= value.length) return; move(i, to); document.getElementById(`${id}-grab-${to + 1}`)?.focus(); }}>
                  <Icon name="grip" size={16} />
                </button>
                <Thumb assetId={motionPictureId(s.source)} />
                <input id={`${id}-text-${i + 1}`} type="text" className={`${INPUT} min-w-0 flex-1`} value={s.text} maxLength={STOP_TEXT_MAX}
                  aria-label={s.source ? `Words with picture ${i + 1}` : `Words ${i + 1}`} placeholder={s.source ? 'Add words' : 'Type the words'}
                  ref={(el) => { if (el && focusNext.current === i) { focusNext.current = null; el.focus(); } }}
                  onChange={(e) => { const first = !typing.current; typing.current = true; patch(i, { text: e.target.value }, { recordHistory: first }); }}
                  onBlur={() => { typing.current = false; }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                <button type="button" id={`${id}-more-${i + 1}`} aria-expanded={isOpen} aria-label={`Settings for ${nameOf(s, i)}`} className={`${ICON_BTN} !border-0`} onClick={() => setOpen(isOpen ? null : i)}>
                  <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} />
                </button>
                <RowActions id={`${id}-actions-${i + 1}`} label={`More actions for ${nameOf(s, i)}`} items={[
                  { label: 'Move up', icon: 'arrow-up', disabled: i === 0, onSelect: () => move(i, i - 1) },
                  { label: 'Move down', icon: 'arrow-down', disabled: i === value.length - 1, onSelect: () => move(i, i + 1) },
                  { label: 'Take it out', icon: 'trash', danger: true, disabled: value.length === 1, onSelect: () => { setOpen(null); onChange(value.filter((_, j) => j !== i)); setSaid(`${nameOf(s, i)} is out.`); } }
                ]} />
              </div>
              {isOpen && (
                <div className="flex flex-col gap-3 px-2.5 pb-3 pt-1">
                  <div className="flex flex-col gap-1.5">
                    <span className={GROUP_LABEL}>The camera stays</span>
                    <Choice idPrefix={`${id}-stay-${i + 1}`} label="The camera stays" columns={3} value={s.stay} options={STAYS.map(([v, l]) => ({ value: v, label: l }))} onChoose={(v) => patch(i, { stay: v })} />
                    {follows && i > 0 && <span className={HINT}>Used only where the voice does not say when to arrive.</span>}
                  </div>
                  {follows && i > 0 && (
                    <label className="flex flex-col gap-1.5">
                      <span className={GROUP_LABEL}>Arrive when this is said</span>
                      <input id={`${id}-word-${i + 1}`} type="text" className={INPUT} value={s.word} maxLength={STOP_TEXT_MAX} placeholder={s.text.trim() || 'A word from the voice'}
                        onChange={(e) => { const first = !typing.current; typing.current = true; patch(i, { word: e.target.value }, { recordHistory: first }); }} onBlur={() => { typing.current = false; }} />
                    </label>
                  )}
                  {canStand && s.source && (s.front || canCutOut(itemOf(s.source))) && (
                    <div className="flex flex-col gap-1.5">
                      <span className={GROUP_LABEL}>In the photo, or out of it</span>
                      <Choice idPrefix={`${id}-out-${i + 1}`} label="In the photo, or out of it" columns={2} value={s.front ? 'out' : 'in'} options={[{ value: 'in', label: 'Inside it' }, { value: 'out', label: 'Stands out' }]} onChoose={(v) => (v === 'in' ? patch(i, { front: '', lift: 0 }) : !s.front && standOut(s.source))} />
                    </div>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <span className={GROUP_LABEL}>Its picture</span>
                    <MotionPicturePicker id={`${id}-picture-${i + 1}`} value={motionPictureId(s.source)} onPick={(item) => patch(i, { source: motionPictureSource(item.assetId), ratio: ratioOf(item), tone: '', front: '', lift: 0 })} />
                    {s.source && <button type="button" id={`${id}-no-picture-${i + 1}`} className={`${SMALL_BTN} px-3 self-start`} onClick={() => patch(i, { source: '', ratio: 1, tone: '', front: '', lift: 0 })}>Only the words</button>}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button type="button" id={`${id}-pictures`} aria-expanded={picking} className={`${SMALL_BTN} px-3 inline-flex items-center gap-1.5`} onClick={() => setPicking(!picking)}><Icon name={picking ? 'chevron-up' : 'picture'} size={14} />{picking ? 'Done' : 'Pictures'}</button>
        <button type="button" id={`${id}-words`} disabled={full} className={`${SMALL_BTN} px-3 inline-flex items-center gap-1.5 disabled:opacity-40`} onClick={addWords}><Icon name="plus" size={14} />Words</button>
      </div>
      {picking && <MotionPicturesPicker id={`${id}-media`} value={chosen} max={MAX_STOPS} onChange={setPictures} />}
      <p className={HINT}>{full ? `That is the most it can visit: ${MAX_STOPS}.` : examples ? 'These are only examples. Add your pictures and they make way.' : flown === 0 ? 'Add a picture or type some words, and the camera has somewhere to go.' : 'Drag a row to change the order.'}</p>
      <span role="status" className="sr-only">{said}</span>
    </div>
  );
}
