/**
 * THE MEDIA PANEL (V2.9.26) — beside the video on a computer, a big tablet or
 * an unfolded phone, as CapCut has it: everything brought into the project
 * (pictures, video clips, sounds), ready to drag onto the video or the
 * timeline, or to add at the playhead with its +. Files dropped on it (or
 * straight onto the video or the timeline) come in too.
 *
 * It sits on the left; Swap moves it to the other side of the video. It folds
 * to a slim strip — when the person folds it, or by itself when the canvas
 * needs the room (a wide canvas on a narrow screen) and back when there is
 * room again. The library itself is src/js/components/mediaLibrary.js; the
 * dragging, src/js/components/mediaDrag.js.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribe } from '../js/state.js';
import { Icon } from './Icon.jsx';
import { useMediaPanelStore, MEDIA_PANEL_WIDTH, MEDIA_RAIL_WIDTH } from '../store/mediaPanelStore.js';
import {
  getMediaItems, usedAssetIds, removeMediaItem, promptForMedia, placeMediaItem, ensureMediaThumb, audioUrlFor, roleOf, setMediaRole,
  useMediaImports, useMediaThumbs
} from '../js/components/mediaLibrary.js';
import { mySounds, subscribeMySounds, keptId, keepSound, dropSound, useMySound as putMySound } from '../js/components/mySounds.js';
import { pressMediaTile, listenForFileDrops } from '../js/components/mediaDrag.js';
import { openCutout, canCutOut } from '../js/components/pictureCutout.js';
import { drawWaveform } from '../js/components/audioWaveform.js';
import { getComposition } from '../js/components/compositionView.js';
import { create } from 'zustand';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Pictures' },
  { id: 'video', label: 'Videos' },
  // Sounds, as music or as sound effects (V2.9.28, mediaLibrary.js roleOf).
  { id: 'music', label: 'Music' },
  { id: 'sfx', label: 'SFX' }
];
/** Which filter an item is under. */
const filterOf = (item) => (item.kind === 'audio' ? roleOf(item) : item.kind);
const KIND_NAME = { image: 'Picture', video: 'Video clip', audio: 'Sound' };
const KIND_ICON = { image: 'picture', video: 'film', audio: 'sound' };

const WATCHED = ['mediaLibrary', 'imageLayers', 'audioTracks', 'textElements', 'soundEvents', 'motionLayers'];
const subscribeLibrary = (fn) => { const stops = WATCHED.map((k) => subscribe(k, fn)); return () => stops.forEach((s) => s()); };

function length(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds - m * 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// One sound plays at a time, from its tile's play button.
const usePreview = create(() => ({ playing: null }));
let previewAudio = null;
async function togglePreview(item) {
  if (usePreview.getState().playing === item.assetId) { previewAudio?.pause(); usePreview.setState({ playing: null }); return; }
  previewAudio?.pause();
  const url = await audioUrlFor(item);
  if (!url) return;
  previewAudio = new Audio(url);
  previewAudio.addEventListener('ended', () => usePreview.setState({ playing: null }));
  previewAudio.play().then(() => usePreview.setState({ playing: item.assetId })).catch(() => usePreview.setState({ playing: null }));
}

function Wave({ peaks }) {
  return <canvas className="media-wave" aria-hidden="true" ref={(el) => { if (el && peaks) requestAnimationFrame(() => drawWaveform(el, peaks)); }} />;
}

function Tile({ item, used }) {
  const thumb = useMediaThumbs((s) => s.thumbs[item.assetId]);
  const playing = usePreview((s) => s.playing === item.assetId);
  const imgRef = useRef(null);
  const thumbRef = useRef(null);
  // A clip scrubs under the pointer: its frames follow across the tile.
  const scrub = (e) => {
    if (!thumb?.frames?.length || !imgRef.current) return;
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.min(thumb.frames.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * thumb.frames.length)));
    imgRef.current.src = thumb.frames[i];
  };
  const unscrub = () => { if (imgRef.current && thumb?.url) imgRef.current.src = thumb.url; };
  const add = (e) => { e.stopPropagation(); placeMediaItem(item); };
  const canRemove = !used && !item.id.startsWith('asset:');
  const role = roleOf(item);
  useSyncExternalStore(subscribeMySounds, mySounds);
  const kept = role === 'sfx' ? keptId(item.assetId) : null;
  const keep = async (e) => {
    e.stopPropagation();
    if (kept) return dropSound(kept);
    const ok = await keepSound(item);
    window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: ok ? `"${item.name}" is in My sounds, for every project.` : `"${item.name}" could not be kept on this device.` }));
  };
  const name = `${item.kind === 'audio' ? (role === 'sfx' ? 'Sound effect' : 'Music') : KIND_NAME[item.kind]}: ${item.name}`;
  return (
    <div
      className="media-tile" data-kind={item.kind} data-asset-id={item.assetId} role="button" tabIndex={0}
      aria-label={`${name}. Drag it onto the video or the timeline, or press Enter to add it at the playhead.`}
      ref={(el) => { if (el) ensureMediaThumb(item); }}
      // A press on the play button can still become a drag (it is most of a sound's tile); + and the bin cannot.
      onPointerDown={(e) => { if (!e.target.closest('.media-add, .media-remove, .media-cut, .media-keep, .media-role')) pressMediaTile(item, e, thumbRef.current); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); placeMediaItem(item); } }}
    >
      <div className="media-thumb" ref={thumbRef} onPointerMove={item.kind === 'video' ? scrub : undefined} onPointerLeave={item.kind === 'video' ? unscrub : undefined}>
        {item.kind === 'audio'
          ? <Wave peaks={thumb?.peaks} />
          : thumb?.url
            ? <img ref={imgRef} src={thumb.url} alt="" draggable={false} />
            : <span className="media-thumb-wait"><Icon name={KIND_ICON[item.kind]} size={20} /></span>}
        <span className="media-kind" aria-hidden="true"><Icon name={KIND_ICON[item.kind]} size={12} /></span>
        {item.duration > 0 && <span className="media-length">{length(item.duration)}</span>}
        {used && <span className="media-used"><Icon name="check" size={11} />Used</span>}
        {item.kind === 'audio' && (
          <button type="button" className="media-play" aria-label={playing ? `Stop ${item.name}` : `Listen to ${item.name}`} aria-pressed={playing} onClick={(e) => { e.stopPropagation(); togglePreview(item); }}>
            <Icon name={playing ? 'pause' : 'play'} size={14} />
          </button>
        )}
        <button type="button" className="media-add" aria-label={`Add ${item.name} at the playhead`} title="Add at the playhead" onClick={add}>
          <Icon name="plus" size={14} />
        </button>
        {canCutOut(item) && (
          <button type="button" className="media-cut" aria-label={`Cut out the background of ${item.name}`} title="Cut out the background" onClick={(e) => { e.stopPropagation(); openCutout({ item }); }}
            onKeyDown={(e) => e.stopPropagation()}>
            <Icon name="cutout" size={14} />
          </button>
        )}
        {role === 'sfx' && (
          <button type="button" className={`media-keep ${canRemove ? 'is-third' : ''}`} aria-pressed={!!kept} aria-label={kept ? `Take ${item.name} out of My sounds` : `Keep ${item.name} in My sounds`}
            title={kept ? 'In My sounds. Press to take it out' : 'Keep in My sounds, for every project'} onClick={keep} onKeyDown={(e) => e.stopPropagation()}>
            <Icon name="keyword" size={13} />
          </button>
        )}
        {canRemove && (
          <button type="button" className="media-remove" aria-label={`Take ${item.name} out of Media`} title="Take out of Media" onClick={(e) => { e.stopPropagation(); removeMediaItem(item.id); }}>
            <Icon name="trash" size={12} />
          </button>
        )}
      </div>
      <span className="media-name" title={item.name}>{item.name}</span>
      {item.kind === 'audio' && (
        // Music on the Audio lane, or a sound effect on the SFX lane (V2.9.28).
        <div className="media-role" role="group" aria-label={`Use ${item.name} as`}>
          {[['music', 'Music'], ['sfx', 'SFX']].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={role === id} onClick={(e) => { e.stopPropagation(); setMediaRole(item, id); }}>{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The sound effects kept for every project (mySounds.js), under the project's own. */
function MySounds() {
  const sounds = useSyncExternalStore(subscribeMySounds, mySounds);
  const playing = usePreview((s) => s.playing);
  const [busy, setBusy] = useState(null);
  const urls = useRef(new Map());
  useEffect(() => { const made = urls.current; return () => made.forEach((u) => URL.revokeObjectURL(u)); }, []);
  const hear = (sound) => {
    if (!urls.current.has(sound.id)) urls.current.set(sound.id, URL.createObjectURL(sound.blob));
    togglePreview({ assetId: `mine:${sound.id}`, url: urls.current.get(sound.id) });
  };
  const add = async (sound) => { setBusy(sound.id); await putMySound(sound).catch(() => null); setBusy(null); };
  return (
    <section className="my-sounds" id="my-sounds" aria-label="My sounds">
      <h3>My sounds</h3>
      <p>{sounds.length ? 'Kept on this device, for every project.' : 'Sound effects you make with ElevenLabs are kept here, for every project. To keep another one, press its star.'}</p>
      {sounds.map((sound) => {
        const on = playing === `mine:${sound.id}`;
        return (
          <div className="my-sound" key={sound.id}>
            <button type="button" aria-label={on ? `Stop ${sound.name}` : `Listen to ${sound.name}`} aria-pressed={on} onClick={() => hear(sound)}><Icon name={on ? 'pause' : 'play'} size={13} /></button>
            <span title={sound.name}>{sound.name}</span>
            <button type="button" aria-label={`Take ${sound.name} out of My sounds`} title="Take out of My sounds" onClick={() => dropSound(sound.id)}><Icon name="trash" size={13} /></button>
            <button type="button" className="is-add" disabled={busy === sound.id} aria-label={`Add ${sound.name} at the playhead`} title="Add at the playhead" onClick={() => add(sound)}><Icon name={busy === sound.id ? 'loading' : 'plus'} size={14} className={busy === sound.id ? 'media-spin' : ''} /></button>
          </div>
        );
      })}
    </section>
  );
}

function Pending({ ticket }) {
  return (
    <div className="media-tile is-pending" aria-label={`Bringing in ${ticket.name}`}>
      <div className="media-thumb"><span className="media-thumb-wait"><Icon name="loading" size={20} className="media-spin" /></span></div>
      <span className="media-name">{ticket.name}</span>
    </div>
  );
}

/** Folds by itself when the canvas needs the room, and opens again when there is room (never against the person's own fold). */
function useAutoFold() {
  useEffect(() => {
    const check = () => {
      const { folded, autoFolded, setAutoFolded } = useMediaPanelStore.getState();
      if (folded) return;
      const main = document.querySelector('.bhynd-stage');
      if (!main) return;
      const cs = getComputedStyle(main);
      const availH = main.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const comp = getComposition();
      // The width the frame wants at full height (capped as fitFrame caps it).
      const need = Math.min(availH, 586) * (comp.width / comp.height);
      const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const panelNow = autoFolded ? MEDIA_RAIL_WIDTH : MEDIA_PANEL_WIDTH;
      const openW = main.clientWidth - padX + panelNow - MEDIA_PANEL_WIDTH;
      // A little room either way, so it does not flicker at the edge.
      if (!autoFolded && openW < need - 8) setAutoFolded(true);
      else if (autoFolded && openW >= need + 8) setAutoFolded(false);
    };
    const main = document.querySelector('.bhynd-stage');
    const observer = main ? new ResizeObserver(check) : null;
    if (main) observer.observe(main);
    const stopComposition = subscribe('composition', check);
    const stopPanel = useMediaPanelStore.subscribe(check);
    check();
    return () => { observer?.disconnect(); stopComposition(); stopPanel(); };
  }, []);
}

export function MediaPanel({ style }) {
  // Re-read whenever the list, or what the project uses, changes.
  const items = useSyncExternalStore(subscribeLibrary, getMediaItems);
  const used = useSyncExternalStore(subscribeLibrary, usedAssetIds);
  const pending = useMediaImports((s) => s.pending);
  const { side, folded, autoFolded, filter, swapSide, setFolded, setFilter } = useMediaPanelStore();
  // Files from the computer can be dropped onto it, the video or the timeline while it is there.
  useEffect(() => listenForFileDrops(), []);
  useAutoFold();
  const rail = folded || autoFolded;
  const counts = { all: items.length, image: 0, video: 0, music: 0, sfx: 0 };
  items.forEach((i) => { counts[filterOf(i)] += 1; });
  // A filter remembered from before Music and SFX were apart shows everything.
  const activeFilter = FILTERS.some((f) => f.id === filter) ? filter : 'all';
  const shown = activeFilter === 'all' ? items : items.filter((i) => filterOf(i) === activeFilter);

  if (rail) {
    return (
      <aside id="media-panel" className="media-panel is-rail" data-side={side} style={{ ...style, width: MEDIA_RAIL_WIDTH }} aria-label="Media">
        <button type="button" className="media-rail-btn" id="media-unfold" onClick={() => setFolded(false)} aria-label="Open Media" title={autoFolded ? 'Open Media (it folded to give the video room)' : 'Open Media'}>
          <Icon name="media" size={18} />
          {items.length > 0 && <span className="media-rail-count">{items.length}</span>}
        </button>
        <button type="button" className="media-rail-btn" onClick={promptForMedia} aria-label="Import pictures, clips or sounds" title="Import">
          <Icon name="upload" size={18} />
        </button>
      </aside>
    );
  }

  return (
    <aside id="media-panel" className="media-panel" data-side={side} style={{ ...style, width: MEDIA_PANEL_WIDTH }} aria-label="Media">
      <div className="media-head">
        <span className="media-title"><Icon name="media" size={16} />Media</span>
        <div className="media-head-actions">
          <button type="button" className="media-icon-btn" id="media-swap" onClick={swapSide} aria-label={side === 'left' ? 'Move Media to the right of the video' : 'Move Media to the left of the video'} title="Swap sides">
            <Icon name="swap" size={15} />
          </button>
          <button type="button" className="media-icon-btn" id="media-fold" onClick={() => setFolded(true)} aria-label="Fold Media away" title="Fold away">
            <Icon name={side === 'left' ? 'panel-close' : 'panel-open'} size={15} />
          </button>
        </div>
      </div>
      <button type="button" className="media-import" id="media-import" onClick={promptForMedia}>
        <Icon name="upload" size={15} />Import
      </button>
      <div className="media-filters" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="media-filter" id={`media-filter-${f.id}`} aria-pressed={activeFilter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}<span className="media-filter-count">{counts[f.id]}</span>
          </button>
        ))}
      </div>
      <div className="media-scroll">
        {shown.length === 0 && pending.length === 0 ? (
          <button type="button" className="media-empty" onClick={promptForMedia}>
            <Icon name="upload" size={22} />
            <span className="media-empty-title">{activeFilter === 'all' ? 'Bring in your media' : activeFilter === 'sfx' ? 'No sound effects yet' : `No ${FILTERS.find((f) => f.id === activeFilter).label.toLowerCase()} yet`}</span>
            <span className="media-empty-hint">Drop files here, or choose them. Pictures (GIF and HEIC too), video clips, music and sound effects.</span>
          </button>
        ) : (
          <div className="media-grid">
            {pending.map((t) => <Pending key={t.id} ticket={t} />)}
            {shown.map((item) => <Tile key={item.id} item={item} used={used.has(item.assetId)} />)}
          </div>
        )}
        {activeFilter === 'sfx' && <MySounds />}
      </div>
      <p className="media-hint">Drag onto the video or the timeline, or tap + to add at the playhead.</p>
    </aside>
  );
}
