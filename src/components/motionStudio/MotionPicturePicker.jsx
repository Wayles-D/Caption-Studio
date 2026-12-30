/**
 * PICK A PICTURE FOR A MOTION PART (V2.9.34) — the pictures in Media as a
 * grid of tiles, plus "Add a picture" to bring a new one in (it lands in
 * Media too, like any other import). Used for a media part's picture and for
 * a picture inside a shape. Pictures only: a logo, a photo, a sticker you own.
 */
import { useRef, useState, useSyncExternalStore } from 'react';
import { subscribe } from '../../js/state.js';
import { getMediaItems, ensureMediaThumb, importMediaFiles, useMediaThumbs, useMediaImports } from '../../js/components/mediaLibrary.js';
import { openCutout, canCutOut } from '../../js/components/pictureCutout.js';
import { IMAGE_ACCEPT } from '../../../shared/imageFormats.js';
import { Icon } from '../Icon.jsx';
import { HINT, SMALL_BTN, GROUP_LABEL } from '../LayerInspectorControls.jsx';

const WATCHED = ['mediaLibrary', 'imageLayers', 'motionLayers'];
export const subscribeMedia = (fn) => { const stops = WATCHED.map((k) => subscribe(k, fn)); return () => stops.forEach((s) => s()); };

let pictureCache = { from: null, list: [] };
// Only the pictures, with the same array back while Media has not changed.
export function getPictures() {
  const items = getMediaItems();
  if (pictureCache.from !== items) pictureCache = { from: items, list: items.filter((i) => i.kind === 'image') };
  return pictureCache.list;
}

function PictureTile({ item, chosen, onPick }) {
  const thumb = useMediaThumbs((s) => s.thumbs[item.assetId]);
  return (
    <button
      type="button" role="radio" aria-checked={chosen} data-motion-picture={item.assetId}
      aria-label={item.name || 'Picture'} title={item.name || 'Picture'}
      ref={(el) => { if (el) ensureMediaThumb(item); }}
      onClick={() => onPick(item)}
      className={`relative aspect-square rounded-[var(--radius-sm)] overflow-hidden border-2 cursor-pointer bg-[var(--bg-input)] p-0
        focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)]
        ${chosen ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
    >
      {thumb?.url
        ? <img src={thumb.url} alt="" draggable={false} className="block w-full h-full object-contain" />
        : <span className="flex w-full h-full items-center justify-center text-[var(--text-secondary)]"><Icon name="picture" size={18} /></span>}
      {chosen && (
        <span className="absolute top-1 right-1 flex items-center justify-center size-5 rounded-full bg-[var(--accent-color)] text-white" aria-hidden="true">
          <Icon name="check" size={12} />
        </span>
      )}
    </button>
  );
}

/** Several pictures, in the order they are pressed: each shows its number. `value` = asset ids. */
export function MotionPicturesPicker({ id, value, onChange, max = 24, onFiles = null, keep = null }) {
  const all = useSyncExternalStore(subscribeMedia, getPictures);
  const thumbs = useMediaThumbs((s) => s.thumbs);
  const adding = useMediaImports((s) => s.pending.some((p) => p.kind === 'image'));
  const fileRef = useRef(null);
  const pictures = keep ? all.filter(keep) : all;
  const toggle = (assetId) => onChange(value.includes(assetId) ? value.filter((v) => v !== assetId) : [...value, assetId].slice(0, max));
  const add = async (e) => {
    const files = [...(e.target.files || [])].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    e.target.value = '';
    if (!files.length) return;
    const items = await importMediaFiles(files);
    const made = items.filter((i) => i.kind === 'image').map((i) => i.assetId);
    if (onFiles) onFiles(made); else onChange([...value, ...made].slice(0, max));
  };
  return (
    <div className="flex flex-col gap-2" id={id}>
      {pictures.length > 0
        ? (
          <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(64px,1fr))] max-h-[230px] overflow-y-auto p-0.5" role="group" aria-label="Pictures in Media">
            {[...pictures].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'en', { numeric: true })).map((item) => {
              const n = value.indexOf(item.assetId);
              return (
                <button key={item.assetId} type="button" aria-pressed={n >= 0} data-story-picture={item.assetId} aria-label={`${item.name || 'Picture'}${n >= 0 ? `, number ${n + 1}` : ''}`} title={item.name || 'Picture'}
                  ref={(el) => { if (el) ensureMediaThumb(item); }} onClick={() => toggle(item.assetId)}
                  className={`relative aspect-square rounded-[var(--radius-sm)] overflow-hidden border-2 cursor-pointer bg-[var(--bg-input)] p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)] ${n >= 0 ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}>
                  {thumbs[item.assetId]?.url ? <img src={thumbs[item.assetId].url} alt="" draggable={false} className="block w-full h-full object-cover" /> : <span className="flex w-full h-full items-center justify-center text-[var(--text-secondary)]"><Icon name="picture" size={18} /></span>}
                  {n >= 0 && <span className="absolute top-1 right-1 min-w-5 h-5 px-1 grid place-items-center rounded-full bg-[var(--accent-color)] text-[var(--text-on-accent)] text-[11px] font-bold tabular-nums" aria-hidden="true">{n + 1}</span>}
                </button>
              );
            })}
          </div>
        ) : <p className={HINT}>No pictures yet. Add your photos, drawings or screenshots.</p>}
      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden="true" id={`${id}-files`} onChange={add} />
      <button type="button" id={`${id}-add`} className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`} disabled={adding} onClick={() => fileRef.current?.click()}>
        <Icon name="plus" size={14} />{adding ? 'Adding…' : 'Add pictures'}
      </button>
    </div>
  );
}

/**
 * `value` = the chosen picture's asset id (or null); `onPick(item)` gets the
 * Media item ({ assetId, width, height, name }). `whole`: a cut-out made here keeps the photo's size, so it lies exactly over it.
 */
export function MotionPicturePicker({ id, value, onPick, whole = false }) {
  const pictures = useSyncExternalStore(subscribeMedia, getPictures);
  const adding = useMediaImports((s) => s.pending.some((p) => p.kind === 'image'));
  const fileRef = useRef(null);
  const chosen = pictures.find((p) => p.assetId === value) || null;
  const add = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    // Media says in plain words if the file can't come in; the first that does is picked.
    const [item] = await importMediaFiles(files.slice(0, 1));
    if (item) onPick(item);
  };
  return (
    <div className="flex flex-col gap-2" id={id}>
      {pictures.length > 0 ? (
        <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Pictures in Media">
          {pictures.map((item) => (
            <PictureTile key={item.assetId} item={item} chosen={item.assetId === value} onPick={onPick} />
          ))}
        </div>
      ) : (
        <p className={HINT}>No pictures in Media yet. Add a logo, a photo or anything you own.</p>
      )}
      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={add} />
      <div className="flex flex-wrap gap-2">
      <button type="button" id={`${id}-add`} className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`}
        disabled={adding} onClick={() => fileRef.current?.click()}>
        <Icon name="plus" size={14} />
        {adding ? 'Adding the picture…' : 'Add a picture'}
      </button>
      {canCutOut(chosen) && (
        // The cut-out takes the chosen picture's place here; the original stays in Media.
        <button type="button" id={`${id}-cutout`} className={`${SMALL_BTN} px-3 inline-flex items-center gap-1.5`} onClick={() => openCutout({ item: chosen, whole, onDone: onPick })}>
          <Icon name="cutout" size={14} />Cut out its background
        </button>
      )}
      </div>
    </div>
  );
}

/** Where things are on a picture: choose one by name, then press it on the picture. `value` = [[x, y] | null], shares of its width and height. */
export function SpotsField({ id, field, names, pictureId, value, onChange }) {
  const [now, setNow] = useState(0); const thumb = useMediaThumbs((s) => s.thumbs[pictureId]); const item = useSyncExternalStore(subscribeMedia, getPictures).find((p) => p.assetId === pictureId); const at = Math.min(now, names.length - 1);
  const place = (x, y) => { const next = names.map((_, i) => value[i] || null); next[at] = [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]; onChange(next); };
  const press = (e) => { const r = e.currentTarget.getBoundingClientRect(); place((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); if (at < names.length - 1) setNow(at + 1); };
  const nudge = (e) => { const d = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key]; if (!d) return; e.preventDefault(); const [x, y] = value[at] || [0.5, 0.5]; place(x + d[0], y + d[1]); };
  return (
    <div className="flex flex-col gap-1.5" id={id}>
      <span className={GROUP_LABEL}>{field.label}</span>
      {!item ? <p className={HINT}>Pick a picture first.</p> : (
        <>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={field.label}>
            {names.map((n, i) => <button key={i} type="button" role="radio" aria-checked={i === at} data-spot={i} onClick={() => setNow(i)} className={`${SMALL_BTN} px-2.5 ${i === at ? '!border-[var(--accent-color)]' : ''}`}>{i + 1}. {n}</button>)}
          </div>
          <button type="button" id={`${id}-picture`} aria-label={`Press where “${names[at]}” is. The arrow keys move it.`} ref={(el) => { if (el) ensureMediaThumb(item); }} onClick={(e) => { if (e.detail) press(e); }} onKeyDown={nudge}
            className="relative block self-start p-0 border border-[var(--border-color)] rounded-[var(--radius-sm)] overflow-hidden cursor-crosshair bg-[var(--bg-input)]" style={{ aspectRatio: `${item.width || 1} / ${item.height || 1}`, width: item.width >= item.height ? '100%' : 'auto', height: item.width >= item.height ? 'auto' : 280, maxWidth: '100%' }}>
            {thumb?.url && <img src={thumb.url} alt="" draggable={false} className="block w-full h-full" />}
            {names.map((_, i) => value[i] && <span key={i} aria-hidden="true" className={`absolute grid place-items-center size-6 -ml-3 -mt-3 rounded-full text-[12px] font-bold border-2 border-white ${i === at ? 'bg-[var(--accent-color)] text-[var(--text-on-accent)]' : 'bg-black/70 text-white'}`} style={{ left: `${value[i][0] * 100}%`, top: `${value[i][1] * 100}%` }}>{i + 1}</span>)}
          </button>
          <p className={HINT}>Press the picture where “{names[at]}” is.</p>
        </>
      )}
    </div>
  );
}
