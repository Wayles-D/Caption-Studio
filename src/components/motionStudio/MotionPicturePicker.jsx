/**
 * PICK A PICTURE FOR A MOTION PART (V2.9.34) — the pictures in Media as a
 * grid of tiles, plus "Add a picture" to bring a new one in (it lands in
 * Media too, like any other import). Used for a media part's picture and for
 * a picture inside a shape. Pictures only: a logo, a photo, a sticker you own.
 */
import { useRef, useSyncExternalStore } from 'react';
import { subscribe } from '../../js/state.js';
import { getMediaItems, ensureMediaThumb, importMediaFiles, useMediaThumbs, useMediaImports } from '../../js/components/mediaLibrary.js';
import { IMAGE_ACCEPT } from '../../../shared/imageFormats.js';
import { Icon } from '../Icon.jsx';
import { HINT, SMALL_BTN } from '../LayerInspectorControls.jsx';

const WATCHED = ['mediaLibrary', 'imageLayers', 'motionLayers'];
const subscribeMedia = (fn) => { const stops = WATCHED.map((k) => subscribe(k, fn)); return () => stops.forEach((s) => s()); };

let pictureCache = { from: null, list: [] };
// Only the pictures, with the same array back while Media has not changed.
function getPictures() {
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

/**
 * `value` = the chosen picture's asset id (or null); `onPick(item)` gets the
 * Media item ({ assetId, width, height, name }).
 */
export function MotionPicturePicker({ id, value, onPick }) {
  const pictures = useSyncExternalStore(subscribeMedia, getPictures);
  const adding = useMediaImports((s) => s.pending.some((p) => p.kind === 'image'));
  const fileRef = useRef(null);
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
      <button type="button" id={`${id}-add`} className={`${SMALL_BTN} px-3 self-start inline-flex items-center gap-1.5`}
        disabled={adding} onClick={() => fileRef.current?.click()}>
        <Icon name="plus" size={14} />
        {adding ? 'Adding the picture…' : 'Add a picture'}
      </button>
    </div>
  );
}
