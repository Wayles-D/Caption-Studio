/**
 * THE MOTION'S OWN TIMELINE (Motion Studio page, V2.9.33) — After Effects'
 * dope sheet, made simpler:
 *
 *   - one row per part (front-most first, as stacked), its keyframes summed up
 *     on it; open a part to see a row per animated setting;
 *   - click a diamond to pick it (Shift adds), drag across empty space to pick
 *     many, drag picked diamonds to move them together (they snap to the
 *     playhead); Delete removes them, the arrow keys nudge them a frame
 *     (Shift: ten), Ctrl+C / Ctrl+V copy them to the playhead, Ctrl+A picks
 *     them all;
 *   - the curve into the picked keys: Ease in and out (F9, After Effects'
 *     Easy Ease), Linear, Hold, or any curve from the shared Easing picker;
 *   - its own ruler (drag it to scrub), zoom (Ctrl + wheel, or the slider),
 *     Fit, and a transport that can loop just the motion.
 *
 * The diamonds' shape tells their curve: a diamond is eased, a square holds,
 * a slim diamond is linear. Every change goes through the pure functions of
 * shared/motionStudio/edit.js: one Undo per change, one per drag.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { captureDocument, commitAsOneUndo, appState } from '../../js/state.js';
import * as motionLayers from '../../js/components/motionLayers.js';
import { seekTimeline } from '../../js/timelineClock.js';
import {
  animatedProps, findNode, shiftKeys, shiftedPicks, deleteKeys, setKeysEasing, copyKeys, pasteKeys, KEY_TOLERANCE
} from '../../../shared/motionStudio/edit.js';
import { DEFAULT_KEY_EASING } from '../../../shared/motionStudio/props.js';
import { easingLabel } from '../../../shared/motion/easing.js';
import { usePlayheadTime } from '../../lib/usePlayheadTime.js';
import { useMotionStudioStore, useMotionStudioView, STUDIO_ZOOM } from '../../store/motionStudioStore.js';
import { rowsFrontFirst, partIcon, KIND_LABELS, propLabel } from '../MotionParts.jsx';
import { EasingPicker } from '../EasingPicker.jsx';
import { Icon } from '../Icon.jsx';
import { MotionGraph } from './MotionGraph.jsx';
import { useVideoPlaying, togglePlayback, stepFrames, FRAME } from './transport.js';

const LABEL_WIDE = 220;
const LABEL_COMPACT = 124;
const RULER_H = 28;
const ROW_H = 30;
const SNAP_PX = 6;
// Room before 0 s, so a key at the very start is whole and easy to grab.
const PAD = 16;
const HOLD = 'steps(1)';
const EASE_BOTH = 'ease-in-out';

const same = (a, b) => Math.abs(a - b) < KEY_TOLERANCE;
const samePick = (a, b) => a.id === b.id && a.root === b.root && same(a.t, b.t);
const fmt = (t) => `${t.toFixed(2)} s`;

/** A sensible ruler step for the zoom: labels at least ~70 px apart. */
function rulerStep(zoom) {
  return [0.1, 0.25, 0.5, 1, 2, 5, 10].find((s) => s * zoom >= 70) || 10;
}

/** The shape of a key's diamond, from the curve into it. */
function keyShape(e) {
  if (e === HOLD || /^steps\(/.test(e || '')) return 'hold';
  if (e === 'linear') return 'linear';
  return 'eased';
}

function KeyGlyph({ shape, picked }) {
  const fill = picked ? 'var(--accent-color)' : 'var(--bg-card)';
  const stroke = picked ? 'var(--accent-color)' : 'var(--text-primary)';
  if (shape === 'hold') return <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1" fill={fill} stroke={stroke} strokeWidth="1.6" /></svg>;
  if (shape === 'linear') return <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0.8 9 6 6 11.2 3 6Z" fill={fill} stroke={stroke} strokeWidth="1.6" /></svg>;
  return <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0.8 11.2 6 6 11.2 0.8 6Z" fill={fill} stroke={stroke} strokeWidth="1.6" /></svg>;
}

const TOOL_BTN = `inline-flex items-center justify-center gap-1.5 h-ctl-sm min-w-ctl-sm px-2.5 rounded-[var(--radius-sm)] border-0 bg-transparent
  text-[var(--text-secondary)] text-[12px] font-medium cursor-pointer hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]
  disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent
  focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]`;

/** The rows the timeline shows, top to bottom, with each diamond's place. */
function buildRows(scene, expanded) {
  const rows = [];
  rowsFrontFirst(scene).forEach(({ node, depth }) => {
    const props = animatedProps(node);
    const times = [];
    props.forEach(({ keys }) => keys.forEach((k) => { if (!times.some((t) => same(t, k.t))) times.push(k.t); }));
    times.sort((a, b) => a - b);
    const open = expanded(node.id) && props.length > 0;
    rows.push({ kind: 'part', node, depth, props, times, open });
    if (open) props.forEach(({ root, keys }) => rows.push({ kind: 'prop', node, depth, root, keys }));
  });
  return rows;
}

/** Every key a row's diamond at time t stands for. */
function keysOf(row, t) {
  if (row.kind === 'prop') return [{ id: row.node.id, root: row.root, t }];
  return row.props.filter((p) => p.keys.some((k) => same(k.t, t))).map((p) => ({ id: row.node.id, root: p.root, t: p.keys.find((k) => same(k.t, t)).t }));
}

export function MotionTimeline({ layer, compact = false, lead = null }) {
  const LABEL_W = compact ? LABEL_COMPACT : LABEL_WIDE;
  const scene = layer.scene;
  const length = Math.max(0.1, layer.end - layer.start);
  const playhead = usePlayheadTime(true);
  const t = Math.max(0, Math.min(length, playhead - layer.start));
  const zoom = useMotionStudioView((s) => s.zoom);
  const setZoom = useMotionStudioView((s) => s.setZoom);
  const loop = useMotionStudioView((s) => s.loop);
  const setLoop = useMotionStudioView((s) => s.setLoop);
  const curves = useMotionStudioView((s) => s.curves);
  const setCurves = useMotionStudioView((s) => s.setCurves);
  const keyClip = useMotionStudioStore((s) => s.keyClip);
  const playing = useVideoPlaying();
  const [picks, setPicks] = useState([]);
  const [openParts, setOpenParts] = useState({});
  const [marquee, setMarquee] = useState(null);
  const scrollRef = useRef(null);
  const selectedNodeId = appState.selectedMotionNodeId;

  const expanded = useCallback((id) => openParts[id] ?? id === selectedNodeId, [openParts, selectedNodeId]);
  const rows = useMemo(() => (scene ? buildRows(scene, expanded) : []), [scene, expanded]);
  // Picks of keys that no longer exist (Undo, a part deleted) fall away.
  const livePicks = useMemo(() => picks.filter((p) => {
    const node = scene && findNode(scene, p.id);
    return node && animatedProps(node).some((pr) => pr.root === p.root && pr.keys.some((k) => same(k.t, p.t)));
  }), [picks, scene]);
  const isPicked = (p) => livePicks.some((q) => samePick(p, q));
  const trackW = Math.max(200, PAD + length * zoom);
  const edit = (fn, o) => motionLayers.editMotionScene(layer.id, fn, o);

  // Fit the motion to the width when the page opens on it.
  const fit = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setZoom((el.clientWidth - LABEL_W - PAD - 32) / length);
  }, [length, setZoom, LABEL_W]);
  useLayoutEffect(() => { fit(); }, [layer.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ctrl + wheel zooms around the pointer: a wheel listener that can stop the
  // page zooming has to be added by hand (React's is passive).
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const z = useMotionStudioView.getState().zoom;
      const rect = el.getBoundingClientRect();
      const atTime = (e.clientX - rect.left - LABEL_W - PAD + el.scrollLeft) / z;
      const next = Math.max(STUDIO_ZOOM.min, Math.min(STUDIO_ZOOM.max, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      useMotionStudioView.getState().setZoom(next);
      requestAnimationFrame(() => { el.scrollLeft = Math.max(0, PAD + atTime * next - (e.clientX - rect.left - LABEL_W)); });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [LABEL_W, curves]);

  const seekScene = (st) => seekTimeline(layer.start + Math.max(0, Math.min(length, st)));
  const timeAtClientX = (clientX) => {
    const el = scrollRef.current;
    const rect = el.getBoundingClientRect();
    return (clientX - rect.left - LABEL_W - PAD + el.scrollLeft) / zoom;
  };

  // --- The ruler: press and drag to scrub ---------------------------------------------------
  const scrub = (e) => {
    e.preventDefault();
    const go = (ev) => seekScene(Math.round(timeAtClientX(ev.clientX) / FRAME) * FRAME);
    go(e);
    const up = () => { window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', go);
    window.addEventListener('pointerup', up);
  };

  // --- Diamonds: pick, and drag what is picked ----------------------------------------------
  const pressKey = (e, row, keyT) => {
    e.preventDefault();
    e.stopPropagation();
    scrollRef.current?.focus({ preventScroll: true });
    const mine = keysOf(row, keyT);
    const already = mine.every(isPicked);
    if (e.shiftKey) {
      setPicks(already ? livePicks.filter((p) => !mine.some((m) => samePick(m, p))) : [...livePicks, ...mine.filter((m) => !isPicked(m))]);
      return;
    }
    const moving = already ? livePicks : mine;
    if (!already) setPicks(mine);
    if (row.node.id !== appState.selectedMotionNodeId) motionLayers.selectMotionNode(row.node.id);
    const startX = e.clientX;
    const baseScene = layer.scene;
    const captured = captureDocument();
    let delta = 0; let moved = false;
    const move = (ev) => {
      let d = (ev.clientX - startX) / zoom;
      if (!moved && Math.abs(ev.clientX - startX) < 3) return;
      moved = true;
      // Snap the pressed key to the playhead, else to a hundredth of a second.
      const landed = keyT + d;
      if (Math.abs(landed - t) * zoom < SNAP_PX) d = t - keyT;
      else d = Math.round(landed * 100) / 100 - keyT;
      if (Math.abs(d - delta) < 1e-4) return;
      delta = d;
      edit(() => shiftKeys(baseScene, moving, delta, length), { recordHistory: false });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved && delta) {
        commitAsOneUndo(captured);
        setPicks(shiftedPicks(moving, delta, length));
      } else if (!moved) seekScene(keyT);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // --- Empty space: drag a box to pick, a click lets go and moves the playhead ---------------
  const pressTracks = (e) => {
    if (e.button !== 0) return;
    const el = scrollRef.current;
    const rect = el.getBoundingClientRect();
    const toContent = (ev) => ({ x: ev.clientX - rect.left + el.scrollLeft, y: ev.clientY - rect.top + el.scrollTop });
    const a = toContent(e);
    if (a.x < LABEL_W || a.y < RULER_H) return;
    e.preventDefault();
    el.focus({ preventScroll: true });
    const base = e.shiftKey ? livePicks : [];
    let box = null;
    const move = (ev) => {
      const b = toContent(ev);
      if (!box && Math.hypot(b.x - a.x, b.y - a.y) < 4) return;
      box = { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
      setMarquee(box);
      const inside = [];
      rows.forEach((row, i) => {
        const cy = RULER_H + i * ROW_H + ROW_H / 2;
        if (cy < box.y0 || cy > box.y1) return;
        const times = row.kind === 'part' ? row.times : row.keys.map((k) => k.t);
        times.forEach((kt) => {
          const cx = LABEL_W + PAD + kt * zoom;
          if (cx >= box.x0 && cx <= box.x1) keysOf(row, kt).forEach((p) => { if (!inside.some((q) => samePick(p, q))) inside.push(p); });
        });
      });
      setPicks([...base, ...inside.filter((p) => !base.some((q) => samePick(p, q)))]);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!box) {
        if (!ev.shiftKey) setPicks([]);
        seekScene(Math.round(((a.x - LABEL_W - PAD) / zoom) / FRAME) * FRAME);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // --- What can be done to the picked keys --------------------------------------------------
  const removePicked = () => { if (!livePicks.length) return; edit((s) => deleteKeys(s, livePicks)); setPicks([]); };
  const easePicked = (spec) => { if (livePicks.length) edit((s) => setKeysEasing(s, livePicks, spec)); };
  const nudgePicked = (frames) => {
    if (!livePicks.length) return;
    const d = frames * FRAME;
    edit((s) => shiftKeys(s, livePicks, d, length));
    setPicks(shiftedPicks(livePicks, d, length));
  };
  const copyPicked = () => {
    const clip = copyKeys(scene, livePicks);
    if (clip) useMotionStudioStore.setState({ keyClip: clip });
    return !!clip;
  };
  const pasteHere = () => {
    if (!keyClip) return false;
    let pasted = [];
    edit((s) => { const r = pasteKeys(s, keyClip, t, { onto: appState.selectedMotionNodeId, length }); pasted = r.picks; return r.scene; });
    setPicks(pasted);
    return true;
  };
  const pickAll = () => setPicks(rows.filter((r) => r.kind === 'part').flatMap((r) => r.times.flatMap((kt) => keysOf(r, kt))));

  const onKeyDown = (e) => {
    if (e.target.closest('input, textarea, select, [role="dialog"]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const take = () => { e.preventDefault(); e.stopPropagation(); };
    if ((e.key === 'Delete' || e.key === 'Backspace') && livePicks.length) { take(); removePicked(); return; }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !mod && !e.altKey && livePicks.length) { take(); nudgePicked((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1)); return; }
    if (e.key === 'F9' && livePicks.length) { take(); easePicked(EASE_BOTH); return; }
    if (e.key === 'Escape' && livePicks.length) { take(); setPicks([]); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'a') { take(); pickAll(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'c' && livePicks.length) { take(); copyPicked(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'v' && keyClip) { take(); pasteHere(); }
  };

  const toggleOpen = (id) => setOpenParts((o) => ({ ...o, [id]: !expanded(id) }));
  const step = rulerStep(zoom);
  const ticks = [];
  for (let s = 0; s <= length + 1e-6; s += step) ticks.push(Math.round(s * 1000) / 1000);
  const first = livePicks[0];
  const firstEase = first ? (animatedProps(findNode(scene, first.id)).find((p) => p.root === first.root)?.keys.find((k) => same(k.t, first.t))?.e || DEFAULT_KEY_EASING) : DEFAULT_KEY_EASING;

  return (
    <div className="flex flex-col min-h-0 h-full" id="motion-timeline" onKeyDown={onKeyDown}>
      {/* The transport, the picked keys' tools and the zoom. */}
      <div className="flex items-center gap-1 flex-wrap px-2 py-1.5 border-b border-[var(--border-color)] shrink-0" role="toolbar" aria-label="Motion timeline">
        {lead}
        <button type="button" className={TOOL_BTN} id="motion-tl-start" aria-label="Go to the start of the motion" title="Go to the start of the motion" onClick={() => seekScene(0)}><Icon name="to-start" size={15} /></button>
        <button type="button" className={TOOL_BTN} id="motion-tl-back" aria-label="Back one frame" title="Back one frame" onClick={() => stepFrames(-1)}><Icon name="chevron-left" size={16} /></button>
        <button type="button" className={TOOL_BTN} id="motion-tl-play" aria-label={playing ? 'Pause' : 'Play the motion'} title={playing ? 'Pause (Space)' : 'Play the motion (Space)'}
          onClick={() => togglePlayback(layer, loop)}><Icon name={playing ? 'pause' : 'play'} size={15} /></button>
        <button type="button" className={TOOL_BTN} id="motion-tl-forward" aria-label="Forward one frame" title="Forward one frame" onClick={() => stepFrames(1)}><Icon name="chevron-right" size={16} /></button>
        <span className="tabular-nums text-[12px] text-[var(--text-primary)] px-2 min-w-[112px]" id="motion-tl-time" aria-live="off">
          {fmt(t)} <span className="text-[var(--text-secondary)]">/ {fmt(length)}</span>
        </span>
        <button type="button" className={`${TOOL_BTN} ${loop ? 'text-[var(--accent-color)]' : ''}`} id="motion-tl-loop" aria-pressed={loop}
          title={loop ? 'Playing loops the motion. Click to play on through the video' : 'Loop the motion while it plays'}
          onClick={() => setLoop(!loop)}><Icon name="loop" size={15} /><span className="max-sm:hidden">Loop</span></button>
        <button type="button" className={`${TOOL_BTN} ${curves ? 'text-[var(--accent-color)]' : ''}`} id="motion-tl-curves" aria-pressed={curves}
          title={curves ? 'Back to the rows of keyframes' : 'See one setting as a curve and shape its speed by hand'}
          onClick={() => setCurves(!curves)}><Icon name="graph" size={15} /><span>Curves</span></button>

        <span className="w-px h-5 bg-[var(--border-color)] mx-1" aria-hidden="true" />

        {livePicks.length > 0 ? (
          <div className="flex items-center gap-1 flex-wrap" id="motion-key-selected">
            <span className="text-[12px] font-medium text-[var(--text-primary)] px-1">
              {livePicks.length === 1 ? `${propLabel(first.root)} at ${fmt(first.t)}` : `${livePicks.length} keyframes`}
            </span>
            <button type="button" className={TOOL_BTN} id="motion-key-ease" title="Ease in and out (F9)" onClick={() => easePicked(EASE_BOTH)}>Ease</button>
            <button type="button" className={TOOL_BTN} id="motion-key-linear" title="An even speed into these keyframes" onClick={() => easePicked('linear')}>Linear</button>
            <button type="button" className={TOOL_BTN} id="motion-key-hold" title="Hold the value until these keyframes, then jump" onClick={() => easePicked(HOLD)}>Hold</button>
            <div className="w-[170px]">
              <EasingPicker id="motion-key-easing" label={`Curve: ${easingLabel(firstEase)}`} value={firstEase} onChange={(spec) => easePicked(spec)} />
            </div>
            <button type="button" className={TOOL_BTN} id="motion-key-copy" aria-label="Copy keyframes" title="Copy (Ctrl+C)" onClick={copyPicked}><Icon name="copy" size={14} /></button>
            <button type="button" className={`${TOOL_BTN} hover:text-[var(--error)]`} id="motion-key-delete" aria-label="Delete keyframes" title="Delete (Delete key)" onClick={removePicked}><Icon name="trash" size={14} /></button>
          </div>
        ) : (
          !compact && !curves && <span className="text-[12px] text-[var(--text-secondary)] px-1 max-md:hidden">Click a diamond to pick it, drag across empty space to pick many.</span>
        )}
        <button type="button" className={TOOL_BTN} id="motion-key-paste" disabled={!keyClip} aria-label="Paste keyframes at the playhead" title="Paste at the playhead (Ctrl+V)" onClick={pasteHere}><Icon name="paste-edits" size={14} /></button>

        <span className="flex-1" />
        {!curves && <>
        <button type="button" className={TOOL_BTN} aria-label="Zoom out" title="Zoom out (Ctrl + wheel)" onClick={() => setZoom(zoom / 1.3)}><Icon name="zoom-out" size={15} /></button>
        <input type="range" id="motion-tl-zoom" aria-label="Timeline zoom" min={STUDIO_ZOOM.min} max={STUDIO_ZOOM.max} value={zoom}
          onChange={(e) => setZoom(Number(e.target.value))}
          className="w-24 max-sm:hidden accent-[var(--accent-color)] cursor-pointer" />
        <button type="button" className={TOOL_BTN} aria-label="Zoom in" title="Zoom in (Ctrl + wheel)" onClick={() => setZoom(zoom * 1.3)}><Icon name="zoom-in" size={15} /></button>
        <button type="button" className={TOOL_BTN} id="motion-tl-fit" title="Fit the whole motion" onClick={fit}>Fit</button>
        </>}
      </div>

      {curves ? <MotionGraph layer={layer} compact={compact} t={t} length={length} picks={livePicks} setPicks={setPicks} seekScene={seekScene} /> : (
      /* Labels on the left (they stay put as it scrolls across), tracks on the right. */
      <div
        ref={scrollRef} tabIndex={0} aria-label="Keyframes of every part. Use the arrow keys to move picked keyframes, Delete to remove them."
        className="relative flex-1 min-h-0 overflow-auto outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--accent-color)] select-none"
        onPointerDown={pressTracks}
      >
        <div className="relative" style={{ width: LABEL_W + trackW + 24, height: RULER_H + Math.max(1, rows.length) * ROW_H + 8 }}>
          {/* Ruler */}
          <div className="sticky top-0 z-20 flex" style={{ height: RULER_H }}>
            <div className="sticky left-0 z-10 shrink-0 bg-[var(--bg-sidebar)] border-b border-r border-[var(--border-color)] flex items-center px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-secondary)]" style={{ width: LABEL_W }}>
              Parts
            </div>
            <div className="relative bg-[var(--bg-sidebar)] border-b border-[var(--border-color)] cursor-ew-resize" style={{ width: trackW + 24 }}
              onPointerDown={(e) => { e.stopPropagation(); scrub(e); }} id="motion-tl-ruler" aria-hidden="true">
              {ticks.map((s) => (
                <span key={s} className="absolute bottom-0 h-full border-l border-[var(--border-color)] pl-1 text-[10.5px] leading-[26px] tabular-nums text-[var(--text-secondary)]" style={{ left: PAD + s * zoom }}>
                  {step < 1 ? s.toFixed(step < 0.5 ? 2 : 1) : s}s
                </span>
              ))}
              <span className="absolute top-0 bottom-0 bg-[var(--bg-hover)]" style={{ left: PAD + length * zoom, right: 0 }} />
            </div>
          </div>

          {/* Rows */}
          {!rows.length && (
            <p className="absolute text-[12px] text-[var(--text-secondary)] m-0" style={{ left: 12, top: RULER_H + 10 }}>
              {scene?.nodes?.length ? 'Nothing is animated yet. Press a diamond next to a setting of a part to start.' : 'Add a part to start.'}
            </p>
          )}
          {rows.map((row, i) => {
            const top = RULER_H + i * ROW_H;
            const isPart = row.kind === 'part';
            const nodeSelected = row.node.id === selectedNodeId;
            const name = row.node.name || KIND_LABELS[row.node.kind];
            return (
              <div key={isPart ? row.node.id : `${row.node.id}|${row.root}`} className="absolute left-0 flex" style={{ top, height: ROW_H, width: LABEL_W + trackW + 24 }}
                data-tl-row={isPart ? row.node.id : `${row.node.id}|${row.root}`}>
                <div
                  className={`sticky left-0 z-[35] shrink-0 flex items-center gap-1.5 pr-2 border-r border-b border-[var(--border-color)] text-[12.5px]
                    ${isPart && nodeSelected ? 'bg-[var(--bg-input)] text-[var(--text-primary)]' : 'bg-[var(--bg-sidebar)]'}
                    ${isPart ? 'font-medium text-[var(--text-primary)] cursor-pointer' : 'text-[var(--text-secondary)]'}`}
                  style={{ width: LABEL_W, paddingLeft: 6 + row.depth * 12 + (isPart ? 0 : 22) }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => motionLayers.selectMotionNode(row.node.id)}
                >
                  {isPart && (
                    <button type="button" className="inline-flex items-center justify-center size-ctl-xs rounded border-0 bg-transparent text-[var(--text-secondary)] cursor-pointer hover:bg-[var(--bg-hover)] disabled:opacity-0"
                      disabled={!row.props.length} aria-expanded={row.open} aria-label={`${row.open ? 'Hide' : 'Show'} the settings of ${name}`}
                      onClick={(e) => { e.stopPropagation(); toggleOpen(row.node.id); }}>
                      <Icon name={row.open ? 'chevron-down' : 'chevron-right'} size={14} />
                    </button>
                  )}
                  {isPart && <span className="text-[var(--text-secondary)] shrink-0"><Icon name={partIcon(row.node)} size={13} /></span>}
                  <span className="truncate" title={isPart ? name : propLabel(row.root)}>{isPart ? name : propLabel(row.root)}</span>
                </div>
                <div className={`relative border-b border-[var(--border-color)] ${isPart ? '' : 'bg-[color-mix(in_srgb,var(--bg-input)_45%,transparent)]'}`} style={{ width: trackW + 24 }}
                  {...(isPart ? {} : { 'data-key-track': row.root })}>
                  {/* A part's span: from its first key to its last. */}
                  {isPart && row.times.length > 1 && (
                    <span aria-hidden="true" className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[var(--border-color-hover)]"
                      style={{ left: PAD + row.times[0] * zoom, width: (row.times[row.times.length - 1] - row.times[0]) * zoom }} />
                  )}
                  {(isPart ? row.times.map((kt) => ({ t: kt, e: null })) : row.keys).map((k) => {
                    const mine = keysOf(row, k.t);
                    const on = mine.length > 0 && mine.every(isPicked);
                    const label = isPart ? `${name}: keyframes at ${fmt(k.t)}` : `${propLabel(row.root)} keyframe at ${fmt(k.t)}, ${easingLabel(k.e || DEFAULT_KEY_EASING)}`;
                    return (
                      <button
                        key={k.t} type="button" tabIndex={-1} data-key-at={k.t.toFixed(2)} aria-label={label} title={label} aria-pressed={on}
                        className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 inline-flex items-center justify-center border-0 bg-transparent p-0 cursor-grab active:cursor-grabbing"
                        style={{ left: PAD + k.t * zoom }}
                        onPointerDown={(e) => pressKey(e, row, k.t)}
                      >
                        <KeyGlyph shape={isPart ? 'eased' : keyShape(k.e || DEFAULT_KEY_EASING)} picked={on} />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* The playhead and the box being dragged. */}
          <span aria-hidden="true" className="absolute top-0 z-30 w-px bg-[var(--accent-color)] pointer-events-none" style={{ left: LABEL_W + PAD + t * zoom, height: RULER_H + Math.max(1, rows.length) * ROW_H + 8 }}>
            <span className="absolute -top-px -left-[5px] w-[11px] h-[9px] bg-[var(--accent-color)] [clip-path:polygon(0_0,100%_0,50%_100%)]" />
          </span>
          {marquee && (
            <span aria-hidden="true" className="absolute z-40 border border-[var(--accent-color)] bg-[color-mix(in_srgb,var(--accent-color)_14%,transparent)] pointer-events-none"
              style={{ left: marquee.x0, top: marquee.y0, width: marquee.x1 - marquee.x0, height: marquee.y1 - marquee.y0 }} />
          )}
        </div>
      </div>
      )}
    </div>
  );
}
