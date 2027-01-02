/**
 * MOTION STUDIO, ON ITS OWN PAGE (V2.9.33) — one motion, with room to work:
 *
 *   header   Back to editor, the motion's name, Undo / Redo, Play, the theme;
 *   left     Parts / Ask AI / Code (the motion's own code);
 *   centre   the video itself, the motion on it, its handles (the editor's
 *            own stage: what you see is what is exported);
 *   right    the picked part's settings and its code, the motion's timing;
 *   bottom   the motion's own timeline (./MotionTimeline.jsx), resizable.
 *
 * On a phone it stacks: the video, then tabs (Moments, Parts, Settings, Keyframes,
 * Code, Ask AI).
 *
 * The page is a view of the project, not a copy: the same motion, the same
 * Undo, saved and exported as always. The layout is placed by App.jsx around
 * the editor's stage; this file holds what goes in each place.
 */
import { useSyncExternalStore } from 'react';
import { subscribe, appState, undo, redo, getHistoryState } from '../../js/state.js';
import * as motionLayers from '../../js/components/motionLayers.js';
import { closeMotionStudio } from '../../js/motionStudioRoute.js';
import { useMotionStudioView, STUDIO_TIMELINE_HEIGHT } from '../../store/motionStudioStore.js';
import { usePlayheadTime } from '../../lib/usePlayheadTime.js';
import { PartsCard, PartCard, BackgroundCard } from '../MotionParts.jsx';
import { ScriptCard, PartCodeCard } from '../MotionCode.jsx';
import { AiCard } from '../MotionAi.jsx';
import { DescribeBox } from '../MotionDescribe.jsx';
import { MotionTimingCard } from '../MotionInspector.jsx';
import { LayerOrderControls } from '../LayerControls.jsx';
import { ThemeButton } from '../Toolbar.jsx';
import { Icon } from '../Icon.jsx';
import { CARD, SECTION_TITLE, HINT, SECONDARY_BTN } from '../LayerInspectorControls.jsx';
import { SeveralCard } from './MotionSeveral.jsx';
import { PiecesCard } from './MotionPieces.jsx';
import { MotionTimeline } from './MotionTimeline.jsx';
import { MotionSpokenCard } from './MotionSpoken.jsx';
import { MotionMoments, DockSwitch, useMomentsShown } from './MotionMoments.jsx';
import { BetaBadge } from '../ui/BetaBadge.jsx';
import { useVideoPlaying, togglePlayback, useLoopMotion } from './transport.js';

// --- Following the motion ------------------------------------------------------------------

const subscribeMotion = (fn) => {
  const offs = ['motionLayers', 'selectedMotionNodeId', 'motionPickedIds', 'selectedMotionLayerId', 'motionPathDrawing'].map((k) => subscribe(k, fn));
  return () => offs.forEach((off) => off?.());
};

/** The motion the page is on (re-rendered when it, or the picked part, changes). */
export function useStudioLayer(id) {
  useSyncExternalStore(subscribeMotion, () => `${appState.selectedMotionNodeId}|${(appState.motionPickedIds || []).join()}|${JSON.stringify(appState.motionPathDrawing || null)}`);
  return useSyncExternalStore(subscribeMotion, () => (id ? motionLayers.getMotionLayer(id) || null : null));
}

const subscribeHistory = (fn) => subscribe('history', fn);
let lastHistory = getHistoryState();
const historySnapshot = () => {
  const next = getHistoryState();
  if (next.canUndo !== lastHistory.canUndo || next.canRedo !== lastHistory.canRedo) lastHistory = next;
  return lastHistory;
};

// --- Header --------------------------------------------------------------------------------

const HEAD_BTN = `h-ctl px-3 rounded-lg border-0 bg-transparent text-[var(--text-secondary)] text-[13px] font-medium
  inline-flex items-center gap-1.5 cursor-pointer transition-colors duration-[var(--dur-fast)]
  hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-default disabled:hover:bg-transparent
  focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]`;

export function MotionStudioHeader({ layer }) {
  const { canUndo, canRedo } = useSyncExternalStore(subscribeHistory, historySnapshot);
  const playing = useVideoPlaying();
  const loop = useMotionStudioView((s) => s.loop);
  return (
    <>
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button type="button" id="motion-studio-back" className={HEAD_BTN} onClick={closeMotionStudio} title="Back to the editor (Esc)">
          <Icon name="back" size={16} /><span className="max-sm:hidden">Back to editor</span>
          <span className="sm:hidden sr-only">Back to editor</span>
        </button>
        <span className="h-5 w-px bg-[var(--border-color)] shrink-0" aria-hidden="true" />
        <span className="inline-flex items-center gap-2 min-w-0">
          <span className="grid place-items-center w-7 h-7 rounded-lg bg-[var(--accent-gradient)] text-[var(--text-on-accent)] shrink-0" aria-hidden="true"><Icon name="studio" size={15} /></span>
          <h1 className="m-0 text-[14px] font-semibold tracking-[-0.01em] text-[var(--text-primary)] whitespace-nowrap max-sm:sr-only">Motion Studio <span className="sr-only">(beta)</span></h1>
          <BetaBadge />
          <span className="text-[13px] text-[var(--text-secondary)] truncate" id="motion-studio-name">{layer.name}</span>
        </span>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button type="button" id="motion-studio-undo" className={HEAD_BTN} disabled={!canUndo} onClick={undo} aria-label="Undo" title="Undo (Ctrl+Z)"><Icon name="undo" size={16} /></button>
        <button type="button" id="motion-studio-redo" className={HEAD_BTN} disabled={!canRedo} onClick={redo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Icon name="redo" size={16} /></button>
        <span className="h-5 w-px bg-[var(--border-color)] mx-1" aria-hidden="true" />
        <ThemeButton id="motion-studio-theme" />
        <button type="button" id="motion-studio-play"
          className="h-ctl-lg px-5 rounded-lg border-0 bg-[var(--accent-gradient)] text-[var(--text-on-accent)] text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer shadow-[var(--shadow-glow)] hover:bg-[var(--accent-hover)] active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-color)]"
          onClick={() => togglePlayback(layer, loop)} aria-label={playing ? 'Pause' : 'Play the motion'}>
          <Icon name={playing ? 'pause' : 'play'} size={14} /><span className="max-md:hidden">{playing ? 'Pause' : 'Play'}</span>
        </button>
      </div>
    </>
  );
}

// --- The columns ---------------------------------------------------------------------------

const LEFT_TABS = [
  { id: 'parts', label: 'Parts', icon: 'layers' },
  { id: 'ai', label: 'Ask AI', icon: 'sparkles' },
  { id: 'code', label: 'Code', icon: 'code' }
];

/** A row of tabs: the page's one tab style (left column, phone). */
function StudioTabs({ tabs, value, onChange, idPrefix }) {
  const move = (e, i) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = tabs[(i + d + tabs.length) % tabs.length];
    onChange(next.id);
    document.getElementById(`${idPrefix}-${next.id}`)?.focus();
  };
  return (
    <div role="tablist" className="flex gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-color)]">
      {tabs.map((tab, i) => {
        const on = tab.id === value;
        return (
          <button key={tab.id} type="button" role="tab" id={`${idPrefix}-${tab.id}`} aria-selected={on} tabIndex={on ? 0 : -1}
            onClick={() => onChange(tab.id)} onKeyDown={(e) => move(e, i)}
            className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 h-8 px-2 max-[430px]:px-0.5 rounded-md border-0 text-[12px] font-semibold cursor-pointer transition-colors
              ${on ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]' : 'bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}
              focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]`}>
            <span className="max-[430px]:hidden inline-flex"><Icon name={tab.icon} size={14} /></span><span className="truncate">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * A ready-made motion not (yet) in parts: for a moment while its letters load
 * on the way in, or after Undo took it back to the ready-made version. Its
 * quick settings are in the editor's sidebar; here, one press opens its parts.
 */
function ReadyMadeNote({ layer }) {
  return (
    <div className={CARD} id="motion-studio-opening">
      <span className={SECTION_TITLE}>A ready-made motion</span>
      <p className={HINT}>Open it as its parts and every piece is yours to change, move and animate.</p>
      <button type="button" id="motion-studio-unlock" className={`${SECONDARY_BTN} px-4 inline-flex items-center justify-center gap-1.5`}
        onClick={() => motionLayers.unlockMotionParts(layer.id)}>
        <Icon name="layers" size={14} /> Edit its parts
      </button>
    </div>
  );
}

/** What the left column shows for a tab. */
export function StudioLeftBody({ layer, tab }) {
  if (!layer.scene) return <ReadyMadeNote layer={layer} />;
  if (tab === 'ai') return <>{layer.plan && <DescribeBox key={`describe-${layer.id}`} layer={layer} />}<AiCard key={`ai-${layer.id}`} layer={layer} /></>;
  if (tab === 'code') return <ScriptCard key={`script-${layer.id}`} layer={layer} />;
  return <><MotionSpokenCard layer={layer} /><PartsCard layer={layer} /><PiecesCard layer={layer} /></>;
}

export function StudioLeftColumn({ layer }) {
  const tab = useMotionStudioView((s) => s.leftTab);
  const setLeftTab = useMotionStudioView((s) => s.setLeftTab);
  return (
    <div className="flex flex-col min-h-0 h-full">
      <div className="p-3 border-b border-[var(--border-color)] shrink-0">
        <StudioTabs tabs={LEFT_TABS} value={tab} onChange={setLeftTab} idPrefix="motion-studio-tab" />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3" role="tabpanel" aria-labelledby={`motion-studio-tab-${tab}`}>
        <StudioLeftBody layer={layer} tab={tab} />
      </div>
    </div>
  );
}

/** The right column: the picked part, then the motion as a whole. */
export function StudioSettings({ layer }) {
  const playhead = usePlayheadTime(!!layer.scene);
  const picked = layer.scene && appState.selectedMotionNodeId && motionLayers.getMotionLayer(layer.id) ? appState.selectedMotionNodeId : null;
  const several = layer.scene ? motionLayers.pickedMotionNodes(layer) : [];
  if (several.length > 1) {
    return <div className="flex flex-col gap-3"><SeveralCard layer={layer} ids={several} playhead={playhead} /></div>;
  }
  return (
    <div className="flex flex-col gap-3">
      {layer.scene && !picked && (
        <div className={CARD}>
          <span className={SECTION_TITLE}>No part picked</span>
          <p className={HINT}>Pick a part in the list, on the video or on the timeline to change it here.</p>
        </div>
      )}
      {layer.scene && <PartCard layer={layer} playhead={playhead} />}
      {layer.scene && <PartCodeCard key={`code-${layer.id}-${picked}`} layer={layer} playhead={playhead} />}
      <BackgroundCard layer={layer} />
      <MotionTimingCard layer={layer} />
      <LayerOrderControls id={layer.id} idPrefix="motion" />
    </div>
  );
}

// --- The timeline dock ---------------------------------------------------------------------

/** The bottom of the page: the timeline, its height dragged from its top edge. */
export function StudioTimelineDock({ layer }) {
  const height = useMotionStudioView((s) => s.timelineHeight);
  const setHeight = useMotionStudioView((s) => s.setTimelineHeight);
  const loop = useMotionStudioView((s) => s.loop);
  useLoopMotion(layer, loop);
  const pages = useMomentsShown(layer);
  const grab = (e) => {
    e.preventDefault();
    const startY = e.clientY; const startH = height;
    const move = (ev) => setHeight(startH + (startY - ev.clientY));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <section id="motion-studio-timeline" aria-label="Motion timeline"
      className="relative shrink-0 flex flex-col bg-[var(--bg-sidebar)] border-t border-[var(--border-color)]" style={{ height }}>
      <div role="separator" aria-orientation="horizontal" aria-label="Resize the timeline" tabIndex={0}
        aria-valuenow={height} aria-valuemin={STUDIO_TIMELINE_HEIGHT.min} aria-valuemax={STUDIO_TIMELINE_HEIGHT.max}
        className="absolute -top-1.5 left-0 right-0 h-3 z-50 cursor-ns-resize group focus-visible:outline-none"
        onPointerDown={grab}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setHeight(height + 20); }
          if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); setHeight(height - 20); }
        }}>
        <span className="block mx-auto mt-[5px] w-10 h-[3px] rounded-full bg-[var(--border-color-hover)] group-hover:bg-[var(--accent-color)] group-focus-visible:bg-[var(--accent-color)]" />
      </div>
      {layer.scene ? (pages ? <MotionMoments layer={layer} lead={<DockSwitch layer={layer} />} /> : <MotionTimeline layer={layer} lead={<DockSwitch layer={layer} />} />) : (
        <p className={`${HINT} p-4`}>Press Edit its parts to animate each piece on this timeline.</p>
      )}
    </section>
  );
}

// --- Phone ---------------------------------------------------------------------------------

const PHONE_TABS = [
  { id: 'moments', label: 'Moments', icon: 'frames' },
  { id: 'parts', label: 'Parts', icon: 'layers' },
  { id: 'settings', label: 'Settings', icon: 'sliders' },
  { id: 'keyframes', label: 'Keys', icon: 'keyframe' },
  { id: 'code', label: 'Code', icon: 'code' },
  { id: 'ai', label: 'AI', icon: 'sparkles' }
];

/** Phone and tablet: the video above, these tabs below it. */
export function StudioPhonePanel({ layer }) {
  const tab = useMotionStudioView((s) => s.tab);
  const setTab = useMotionStudioView((s) => s.setTab);
  const loop = useMotionStudioView((s) => s.loop);
  useLoopMotion(layer, loop);
  return (
    <section id="motion-studio-phone" aria-label="Motion Studio" className="shrink-0 h-[52dvh] flex flex-col bg-[var(--bg-sidebar)] border-t border-[var(--border-color)]">
      <div className="p-2 border-b border-[var(--border-color)] shrink-0">
        <StudioTabs tabs={PHONE_TABS} value={tab} onChange={setTab} idPrefix="motion-studio-phone-tab" />
      </div>
      {tab === 'moments' ? (
        <div className="flex-1 min-h-0" role="tabpanel">{layer.scene ? <MotionMoments layer={layer} compact /> : <ReadyMadeNote layer={layer} />}</div>
      ) : tab === 'keyframes' ? (
        <div className="flex-1 min-h-0" role="tabpanel">
          {layer.scene ? <MotionTimeline layer={layer} compact /> : <ReadyMadeNote layer={layer} />}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3" role="tabpanel">
          {tab === 'settings' ? <StudioSettings layer={layer} /> : <StudioLeftBody layer={layer} tab={tab} />}
        </div>
      )}
    </section>
  );
}
