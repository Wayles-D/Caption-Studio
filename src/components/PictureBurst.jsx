/**
 * PICTURE BURST (V2.9.51): choose pictures and throw them out — from a word
 * (its panel) or from the middle of the frame (the Image panel) — and, on a
 * picture that belongs to one, change its shape or take it off.
 */
import { useRef, useState, useSyncExternalStore } from 'react';
import { subscribe } from '../js/state.js';
import { getMediaItems, ensureMediaThumb, importMediaFiles, useMediaThumbs, useMediaImports } from '../js/components/mediaLibrary.js';
import { makePictureBurst, setBurstShape, removeBurst, burstOf, lastBurstShape, rememberBurstShape } from '../js/components/pictureBurst.js';
import { BURST_SHAPES, burstPlaces, MIN_BURST, MAX_BURST } from '../../shared/pictureBurst.js';
import { IMAGE_ACCEPT } from '../../shared/imageFormats.js';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, SMALL_BTN, SECONDARY_BTN } from './LayerInspectorControls.jsx';

const subscribeMedia = (fn) => { const stops = ['mediaLibrary', 'imageLayers'].map((k) => subscribe(k, fn)); return () => stops.forEach((s) => s()); };
let cache = { from: null, list: [] };
function getPictures() {
  const items = getMediaItems();
  // (A picture known only from a scene carries no size, and cannot be laid out.)
  if (cache.from !== items) cache = { from: items, list: items.filter((i) => i.kind === 'image' && i.width > 0 && i.height > 0) };
  return cache.list;
}

/** A shape, drawn from where it really puts five pictures. */
function ShapeGlyph({ shape }) {
  const places = burstPlaces(shape, 5, { x: 50, y: shape === 'ring' ? 50 : 82 }, 9 / 16);
  return (
    <svg viewBox="0 0 90 160" className="h-14 w-auto" aria-hidden="true">
      {places.map((p, i) => {
        const w = p.side * 90;
        return <rect key={i} x={(p.x / 100) * 90 - w * 0.4} y={(p.y / 100) * 160 - w / 2} width={w * 0.8} height={w} rx="3"
          transform={`rotate(${p.rotation} ${(p.x / 100) * 90} ${(p.y / 100) * 160})`}
          fill="var(--bg-hover)" stroke="currentColor" strokeWidth="2.5" />;
      })}
      <rect x="27" y={(shape === 'ring' ? 80 : 131) - 4} width="36" height="8" rx="4" fill="var(--accent-color)" />
    </svg>
  );
}

function ShapePicker({ value, onPick }) {
  return (
    <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Shape">
      {BURST_SHAPES.map((s) => (
        <button key={s.id} type="button" role="radio" aria-checked={value === s.id} data-burst-shape={s.id} title={s.description} onClick={() => onPick(s.id)}
          className={`flex flex-col items-center gap-1 p-1.5 rounded-[var(--radius-sm)] border bg-transparent cursor-pointer text-[var(--text-secondary)]
            ${value === s.id ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}>
          <ShapeGlyph shape={s.id} />
          <span className="text-[12px] font-medium text-[var(--text-primary)]">{s.label}</span>
        </button>
      ))}
    </div>
  );
}

function Tile({ item, order, full, onToggle }) {
  const thumb = useMediaThumbs((s) => s.thumbs[item.assetId]);
  const on = order > 0;
  return (
    <button type="button" aria-pressed={on} disabled={!on && full} data-burst-picture={item.assetId} aria-label={item.name || 'Picture'} title={item.name || 'Picture'}
      ref={(el) => { if (el) ensureMediaThumb(item); }} onClick={() => onToggle(item.assetId)}
      className={`relative aspect-square rounded-[var(--radius-sm)] overflow-hidden border-2 cursor-pointer bg-[var(--bg-input)] p-0 disabled:opacity-40 disabled:cursor-default
        ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}>
      {thumb?.url
        ? <img src={thumb.url} alt="" draggable={false} className="block w-full h-full object-cover" />
        : <span className="flex w-full h-full items-center justify-center text-[var(--text-secondary)]"><Icon name="picture" size={18} /></span>}
      {on && <span aria-hidden="true" className="absolute top-1 right-1 flex items-center justify-center size-5 rounded-full bg-[var(--accent-color)] text-[var(--text-on-accent)] text-[11px] font-bold">{order}</span>}
    </button>
  );
}

export function PictureBurstMaker({ wordIndex = null, text = '' }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState([]);
  const [shape, setShape] = useState(lastBurstShape);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const pictures = useSyncExternalStore(subscribeMedia, getPictures);
  const adding = useMediaImports((s) => s.pending.filter((p) => p.kind === 'image').length);
  const fileRef = useRef(null);

  const add = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    // Media says in plain words if one cannot come in; those that do are chosen.
    const items = (await importMediaFiles(files)).filter((i) => i.kind === 'image');
    setPicked((p) => [...new Set([...p, ...items.map((i) => i.assetId)])].slice(0, MAX_BURST));
  };
  const toggle = (assetId) => setPicked((p) => (p.includes(assetId) ? p.filter((x) => x !== assetId) : [...p, assetId]));
  const chosen = picked.map((a) => pictures.find((i) => i.assetId === a)).filter(Boolean);
  const go = async () => {
    setProblem('');
    setBusy(true);
    try {
      const made = await makePictureBurst({ pictures: chosen, shape, wordIndex });
      if (!made) setProblem('That word is cut out of the video, so there is nothing to throw them from.');
    } finally { setBusy(false); }
  };

  if (!open) {
    return (
      <div className="flex flex-col gap-1.5" id="picture-burst">
        {wordIndex != null && <p className={HINT}>Throw pictures out round <b>“{text}”</b> as you say it.</p>}
        <button type="button" id="picture-burst-open" className={wordIndex != null ? `${SMALL_BTN} px-3` : SECONDARY_BTN} onClick={() => setOpen(true)}>Picture burst</button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5" id="picture-burst">
      <span className="text-[13px] font-semibold text-[var(--text-primary)]">Picture burst</span>
      <p className={HINT}>Choose {MIN_BURST} to {MAX_BURST} pictures. They fly out {wordIndex != null ? <>from <b>“{text}”</b> as you say it</> : 'from the middle at the playhead'}, in the order you choose them.</p>
      {pictures.length > 0 && (
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="Pictures in Media">
          {pictures.map((item) => <Tile key={item.assetId} item={item} order={picked.indexOf(item.assetId) + 1} full={picked.length >= MAX_BURST} onToggle={toggle} />)}
        </div>
      )}
      <input ref={fileRef} type="file" multiple accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={add} />
      <button type="button" id="picture-burst-add" className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`} disabled={adding > 0} onClick={() => fileRef.current?.click()}>
        <Icon name="plus" size={14} />{adding > 0 ? 'Adding…' : 'Add pictures'}
      </button>
      <ShapePicker value={shape} onPick={(id) => { setShape(id); rememberBurstShape(id); }} />
      <div className="flex gap-2">
        <button type="button" id="picture-burst-go" className={`${SMALL_BTN} px-3 flex-1`} disabled={chosen.length < MIN_BURST || busy || adding > 0} onClick={go}>
          {chosen.length < MIN_BURST ? 'Choose at least 2' : `Throw ${chosen.length} pictures`}
        </button>
        <button type="button" className={`${SMALL_BTN} px-3`} onClick={() => setOpen(false)}>Cancel</button>
      </div>
      {problem && <p className={HINT} role="alert">{problem}</p>}
    </div>
  );
}

export function BurstCard({ layer }) {
  const count = burstOf(layer).length;
  return (
    <div className={CARD} id="burst-card">
      <div className="flex items-center justify-between gap-2">
        <span className={SECTION_TITLE}>Picture burst</span>
        <span className="text-[12px] text-[var(--text-muted)]">{count} pictures</span>
      </div>
      <ShapePicker value={layer.burst.shape} onPick={(id) => setBurstShape(layer, id)} />
      <p className={HINT}>On the video, one click moves them all. Double-click a picture to move just that one.</p>
      <button type="button" id="burst-remove" className={SECONDARY_BTN} onClick={() => removeBurst(layer)}>Remove all {count}</button>
    </div>
  );
}
