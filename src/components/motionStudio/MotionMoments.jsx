/**
 * MOMENTS (V2.9.135): the motion as pages. Each card is how everything looks
 * at one time; change things on the video while a card is picked and the
 * movement to it is made. No keyframes to know about: they are there
 * underneath, in the Timeline view next door.
 *
 * Rules: shared/motionStudio/moments.js; acts: src/js/components/motionMoments.js.
 */
import { useEffect, useRef } from 'react';
import { appState } from '../../js/state.js';
import * as motionLayers from '../../js/components/motionLayers.js';
import * as moments from '../../js/components/motionMoments.js';
import { liveSolids } from '../../js/components/solidSource.js';
import { getImagePicture } from '../../js/components/imageLayers.js';
import { drawMotionLayer, prepareMotionLayer, motionPictureId } from '../../../shared/motionLayer.js';
import { MOMENT_EASES, MOMENT_EDGES, MAX_MOMENTS, stays, momentAt, movers, presence, edgeOf } from '../../../shared/motionStudio/moments.js';
import { findNode } from '../../../shared/motionStudio/edit.js';
import { usePlayheadTime } from '../../lib/usePlayheadTime.js';
import { useMotionStudioStore } from '../../store/motionStudioStore.js';
import { seekTimeline } from '../../js/timelineClock.js';
import { useVideoPlaying } from './transport.js';
import { AddPartMenu } from '../MotionParts.jsx';
import { Icon } from '../Icon.jsx';
import { SECTION_TITLE, HINT, SECONDARY_BTN, PRIMARY_BTN, SMALL_BTN, GROUP_LABEL, SELECT, Toggle, GestureSlider } from '../LayerInspectorControls.jsx';

const secs = (v) => `${(Math.round(v * 10) / 10).toFixed(1)} s`;

/** Whether the dock shows the moments: what was last chosen for this motion, else them when it has any. */
export function useMomentsShown(layer) {
  const dock = useMotionStudioStore((s) => s.dock);
  return dock?.id === layer.id ? dock.view === 'moments' : !!layer.scene?.moments;
}

/** Moments | Timeline: the two ways to look at the same motion. */
export function DockSwitch({ layer }) {
  const on = useMomentsShown(layer);
  const pick = (view) => useMotionStudioStore.setState({ dock: { id: layer.id, view } });
  return (
    <div role="group" aria-label="How to animate" className="inline-flex p-0.5 mr-1 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-color)] shrink-0">
      {[['moments', 'Moments', 'Show how it looks, one moment after another'], ['keys', 'Timeline', 'Every keyframe of every part']].map(([id, label, title]) => {
        const mine = on === (id === 'moments');
        return (
          <button key={id} type="button" id={`motion-dock-${id}`} aria-pressed={mine} title={title} onClick={() => pick(id)}
            className={`h-7 px-2.5 rounded-md border-0 text-[12px] font-semibold cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]
              ${mine ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]' : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>{label}</button>
        );
      })}
    </div>
  );
}

const canvasFor = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const solids = liveSolids(() => {});

/** One moment, drawn by what draws the video. */
function MomentPicture({ layer, at, height }) {
  const ref = useRef(null);
  const { width: sw, height: sh } = layer.scene; const width = Math.min(150, Math.round((height * sw) / sh)); const tall = Math.round((width * sh) / sw);
  // Drawn on a real canvas a moment after the last change, and again when its letters or pictures are in.
  useEffect(() => {
    let live = true; const timers = [];
    const draw = () => {
      const canvas = ref.current; if (!live || !canvas) return;
      const k = Math.min(2, window.devicePixelRatio || 1); canvas.width = Math.round(width * k); canvas.height = Math.round(tall * k);
      const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, canvas.width, canvas.height);
      const video = document.getElementById('preview-video');
      drawMotionLayer(ctx, { ...layer, start: 0, end: Math.max(at + 1, layer.end - layer.start), enabled: true }, {
        canvasWidth: canvas.width, canvasHeight: canvas.height, time: at + 0.001, glyphs: motionLayers.motionGlyphs, createCanvas: canvasFor, solid: solids,
        media: (source) => {
          const id = motionPictureId(source); const img = id ? getImagePicture(id) : null;
          if (img) return { image: img, width: img.naturalWidth, height: img.naturalHeight };
          return source === 'video' && video?.readyState >= 2 && video.videoWidth ? { image: video, width: video.videoWidth, height: video.videoHeight } : null;
        }
      });
    };
    timers.push(setTimeout(draw, 70), setTimeout(draw, 700));
    prepareMotionLayer(layer, motionLayers.motionGlyphs)?.then?.(draw);
    return () => { live = false; timers.forEach(clearTimeout); };
  }, [layer, at, width, tall]);
  return <canvas ref={ref} aria-hidden="true" style={{ width, height: tall }} className="block rounded-[5px] bg-[linear-gradient(135deg,#1b1d24,#3a3f4b)]" />;
}

/** What can be set about the moment that is picked. */
function MomentSettings({ layer, i, wide = false }) {
  const list = layer.scene.moments; const m = list[i]; const length = layer.end - layer.start; const words = i ? moments.wordsFor(layer, i) : [];
  const nodeId = appState.selectedMotionNodeId; const node = nodeId && findNode(layer.scene, nodeId); const there = node ? presence(layer.scene, nodeId) : [];
  const comes = node && edgeOf(layer.scene, nodeId, i, 'in'); const goes = node && edgeOf(layer.scene, nodeId, i, 'out'); const count = movers(layer.scene, i).length;
  return (
    <div className={wide ? 'grid grid-cols-1 xl:grid-cols-2 gap-x-6 gap-y-3 items-start' : 'flex flex-col gap-3'} id="moment-settings">
      <div className="flex flex-col gap-3 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className={SECTION_TITLE}>Moment {i + 1}</span>
        <span className="flex gap-1.5">
          {i < list.length - 1 && list.length < MAX_MOMENTS && <button type="button" id="moment-add-after" className={`${SMALL_BTN} px-2.5 inline-flex items-center justify-center`} onClick={() => moments.nextMoment(layer.id, i)}>Add one after</button>}
          {list.length > 1 && <button type="button" id="moment-delete" className={`${SMALL_BTN} px-2.5 inline-flex items-center justify-center`} aria-label={`Delete moment ${i + 1}`} title="Delete this moment" onClick={() => moments.dropMoment(layer.id, i)}><Icon name="trash" size={13} /></button>}
        </span>
      </div>
      {i === 0 && <p className={HINT}>How it starts.</p>}
      {i > 0 && (
        <>
          <p className={HINT} id="moment-count">{count ? `${count === 1 ? '1 thing changes' : `${count} things change`} on the way here.` : 'Nothing has changed yet. Move, resize, recolour, add or delete something on the video.'}</p>
          <div className="flex items-center gap-2">
            <label htmlFor="moment-ease" className={`${GROUP_LABEL} w-[96px] shrink-0`}>How it moves</label>
            <select id="moment-ease" className={`${SELECT} flex-1`} value={MOMENT_EASES.find((e) => e.ease === (m.ease || 'cubic-in-out'))?.id || 'own'} onChange={(e) => moments.timeMoment(layer.id, i, { ease: MOMENT_EASES.find((o) => o.id === e.target.value).ease })}>
              {MOMENT_EASES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
          </div>
          <GestureSlider id="moment-move" label="Moves for" value={m.move} min={0.1} max={3} step={0.1} format={secs} write={(v, { recordHistory }) => moments.timeMoment(layer.id, i, { move: v }, recordHistory)} />
          {words.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="moment-word" className={`${GROUP_LABEL} w-[96px] shrink-0`}>On the word</label>
              <select id="moment-word" className={`${SELECT} flex-1`} value="" onChange={(e) => { const w = words[Number(e.target.value)]; if (w) moments.landOn(layer.id, i, w); }}>
                <option value="">{m.said ? `"${m.said}"` : 'Pick a word'}</option>
                {words.map((w, k) => <option key={k} value={k}>{w.w} ({secs(w.t)})</option>)}
              </select>
            </div>
          )}
          <Toggle id="moment-apart" label="One after another" on={!!m.apart} onChange={(on) => moments.timeMoment(layer.id, i, { apart: on })} />
        </>
      )}
      {list.length > 1 && <GestureSlider id="moment-stay" label="Stays for" value={stays(list, i, length)} min={0} max={5} step={0.1} format={secs} write={(v, { recordHistory }) => moments.timeMoment(layer.id, i, { stay: v }, recordHistory)} />}
      </div>
      {node && node.kind !== 'camera' && list.length > 1 && (
        <div className={`flex flex-col gap-2 min-w-0 ${wide ? 'max-xl:pt-3 max-xl:border-t' : 'pt-3 border-t'} border-[var(--border-color)]`} id="moment-part">
          <span className={`${GROUP_LABEL} truncate`}>{node.name || 'The picked part'}</span>
          <Toggle id="moment-present" label="In this moment" on={!!there[i]} onChange={(on) => moments.putIn(layer.id, nodeId, i, on)} />
          {[['in', comes, 'Comes in'], ['out', goes, 'Goes out']].filter(([, v]) => v).map(([which, v, label]) => (
            <div key={which} className="flex items-center gap-2">
              <label htmlFor={`moment-${which}`} className={`${GROUP_LABEL} w-[96px] shrink-0`}>{label}</label>
              <select id={`moment-${which}`} className={`${SELECT} flex-1`} value={v} onChange={(e) => moments.comeFrom(layer.id, nodeId, i, which, e.target.value)}>
                {MOMENT_EDGES.map((e) => <option key={e.id} value={e.id}>{which === 'out' ? e.label.replace('From below', 'Down').replace('From above', 'Up').replace('From the', 'To the').replace('Grow', 'Shrink') : e.label}</option>)}
              </select>
            </div>
          ))}
          <button type="button" id="moment-delete-part" className={`${SMALL_BTN} px-2.5 inline-flex items-center justify-center`} onClick={() => moments.deleteEverywhere(layer.id, nodeId)}>Delete it from every moment</button>
        </div>
      )}
    </div>
  );
}

/** The dock (desktop) or the tab (phone): the cards, and what the picked one does. */
export function MotionMoments({ layer, compact = false, lead = null }) {
  const playhead = usePlayheadTime(true); const playing = useVideoPlaying(); const strip = useRef(null);
  const list = layer.scene?.moments; const i = list ? momentAt(list, Math.max(0, playhead - layer.start)) : 0;
  // Paused on the way from one to the next, it goes on to the next: what is changed is always a moment.
  useEffect(() => {
    if (!list) return undefined;
    const settle = (e) => { if (e.target?.id === 'preview-video') setTimeout(() => { if (document.getElementById('preview-video')?.paused) moments.settleOnMoment(layer.id); }, 60); };
    document.addEventListener('pause', settle, true);
    return () => document.removeEventListener('pause', settle, true);
  }, [layer.id, !!list]);
  // The picked card is kept in sight.
  useEffect(() => {
    const box = strip.current; if (!box) return;
    if (i === list.length - 1) box.scrollLeft = box.scrollWidth; else box.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [i, list?.length]);
  const play = () => { const v = document.getElementById('preview-video'); if (!v) return; if (!v.paused) { v.pause(); return; } seekTimeline(layer.start); v.play().catch(() => {}); };

  if (!list) {
    return (
      <div id="motion-moments" className="flex flex-col h-full min-h-0">
        <div className="flex items-center px-2 py-1.5 border-b border-[var(--border-color)] shrink-0">{lead}</div>
        <div className="p-4 flex flex-col items-start gap-3 max-w-[560px]">
          <span className={SECTION_TITLE}>Animate by showing, not by keyframes</span>
          <p className={HINT}>Place things how they start. Press Next moment, then move, resize or recolour them. The movement in between is made for you.</p>
          <button type="button" id="moments-start" className={`${PRIMARY_BTN} px-4`} onClick={() => moments.beginMoments(layer.id)}>Use moments</button>
        </div>
      </div>
    );
  }
  const empty = !layer.scene.nodes.length; const pictureH = compact ? 84 : 104; const roving = (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d || !list[i + d]) return;
    e.preventDefault(); e.stopPropagation(); moments.goToMoment(layer.id, i + d); requestAnimationFrame(() => document.getElementById(`moment-${i + d + 1}`)?.focus());
  };
  return (
    <div id="motion-moments" className="flex flex-col h-full min-h-0">
      <div className="flex items-center gap-2 px-2 py-1.5 border-b border-[var(--border-color)] shrink-0">
        {lead}
        <button type="button" id="moments-play" className={`${SMALL_BTN} px-3 inline-flex items-center gap-1.5`} disabled={list.length < 2} onClick={play}><Icon name={playing ? 'pause' : 'play'} size={13} /> {playing ? 'Pause' : 'Play from the start'}</button>
        <span className="flex-1" />
        {compact && <AddPartMenu layer={layer} parentId={null} id="moments-add-part" />}
      </div>
      <div className={compact ? 'flex-1 min-h-0 overflow-y-auto' : 'flex-1 min-h-0 flex'}>
        <div className="flex-1 min-w-0 flex flex-col">
          <div ref={strip} role="radiogroup" aria-label="Moments" onKeyDown={roving} className="flex items-start gap-1 px-3 pt-3 pb-2 overflow-x-auto">
            {list.map((m, q) => (
              <div key={m.id} className="flex items-center gap-1 shrink-0">
                {q > 0 && <span aria-hidden="true" className="w-9 text-center text-[11px] tabular-nums text-[var(--text-secondary)] leading-tight" style={{ marginBottom: 22 }}>{secs(m.move)}<br />→</span>}
                <button type="button" role="radio" aria-checked={q === i} tabIndex={q === i ? 0 : -1} id={`moment-${q + 1}`} aria-label={`Moment ${q + 1}, at ${secs(m.at)}`} onClick={() => moments.goToMoment(layer.id, q)}
                  className={`flex flex-col items-center gap-1 p-1 rounded-[8px] border-2 bg-transparent cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent-color)] ${q === i ? 'border-[var(--accent-color)]' : 'border-transparent hover:border-[var(--border-color-hover)]'}`}>
                  <MomentPicture layer={layer} at={m.at} height={pictureH} />
                  <span className="text-[11.5px] font-semibold text-[var(--text-primary)] max-w-[110px] truncate">{q + 1}{m.said ? <span className="font-medium text-[var(--text-secondary)]"> "{m.said}"</span> : null}</span>
                </button>
              </div>
            ))}
            {list.length < MAX_MOMENTS && (
              <button type="button" id="moment-next" disabled={empty} onClick={() => moments.nextMoment(layer.id, list.length - 1)}
                className="shrink-0 ml-3 mt-1 px-3 w-[104px] flex flex-col items-center justify-center gap-1.5 rounded-[8px] border-2 border-dashed border-[var(--border-color-hover)] bg-transparent text-[12px] font-semibold text-[var(--text-primary)] cursor-pointer hover:border-[var(--accent-color)] disabled:opacity-45 disabled:cursor-default disabled:hover:border-[var(--border-color-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
                style={{ height: pictureH + 4 }}><Icon name="plus" size={18} /> Next moment</button>
            )}
          </div>
          <p className={`${HINT} px-4 pb-2`} id="moments-help">
            {empty ? 'Start by adding something: words, a circle, a picture. Place it how it should look at the start.'
              : list.length === 1 ? 'This is how it starts. When it looks right, press Next moment.'
                : i === 0 ? 'You are on the start. A change here stays until a moment that says otherwise.' : `You are on moment ${i + 1}. Change anything on the video and it moves there. Delete makes it leave here.`}
          </p>
        </div>
        <div className={compact ? 'px-4 pt-2 pb-5 border-t border-[var(--border-color)]' : 'w-[320px] xl:w-[600px] shrink-0 overflow-y-auto border-l border-[var(--border-color)] p-4'}>
          {empty ? <p className={HINT}>Each moment has its own timing, set here.</p> : <MomentSettings key={`${layer.id}-${i}`} layer={layer} i={i} wide={!compact} />}
        </div>
      </div>
    </div>
  );
}

/** The gallery's way in. */
export function MakeMoments({ onMake }) {
  return (
    <button type="button" id="motion-make-moments" onClick={onMake} className={`${SECONDARY_BTN} h-auto py-3 px-3.5 flex items-center gap-3 text-left`}>
      <span aria-hidden="true" className="grid place-items-center w-9 h-9 shrink-0 rounded-lg bg-[var(--bg-input)] text-[var(--text-primary)]"><Icon name="frames" size={18} /></span>
      <span className="min-w-0"><span className="block text-[13px] font-semibold text-[var(--text-primary)]">Make your own with moments</span>
        <span className="block text-[12px] font-normal text-[var(--text-secondary)]">Show how it starts and how it looks next. The movement is made for you.</span></span>
    </button>
  );
}
