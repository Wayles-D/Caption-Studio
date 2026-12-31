/**
 * CLEAN UP (V2.9.137) — the Pauses tool's first card: the long pauses and the
 * things said twice, found from the captions' words the moment there are any
 * (shared/cleanUp.js; no model), each ticked or not, and one button that takes
 * them out so the video still looks like one take (cleanUpVideo.js).
 *
 * The person decides: nothing is cut until the button. A cut that would be
 * seen says so; one that saves little and would be seen starts unticked.
 *
 * CleanUpHint is the same finding as one line in the Captions tools.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { appState, subscribe, updateState, captureDocument } from '../js/state.js';
import { useSilenceStore } from '../store/silenceStore.js';
import { findCleanUps, planJoins } from '../../shared/cleanUp.js';
import { JOIN_SHOWS } from '../../shared/smoothJoin.js';
import { sourceSpanToTimeline } from '../../shared/timelineMap.js';
import { getSegments, getSourceDuration, seekSource, seekTimeline } from '../js/timelineClock.js';
import { matchCuts, applyJoins } from '../js/components/cleanUpVideo.js';
import { SilencePanel } from './SilencePanel.jsx';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, PRIMARY_BTN, SECONDARY_BTN, TEXT_LINK } from './LayerInspectorControls.jsx';

/** A cut that would be seen is offered ticked only when it saves this much. */
const WORTH_SEEING = 1.5;
const EMPTY = Object.freeze({});
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const REPEAT_LABEL = { restart: 'Said twice', retake: 'Said again', unfinished: 'Unfinished start', hanging: 'Left hanging', filler: 'Filler' };
const count = (items) => {
  const pauses = items.filter((i) => i.type === 'pause').length;
  const repeats = items.length - pauses;
  return [pauses && plural(pauses, 'pause'), repeats && plural(repeats, 'repeat')].filter(Boolean).join(' and ');
};

/** What can still go: found in the words, less what is already cut. */
function useCleanUps() {
  const key = useSyncExternalStore(
    (onChange) => { const stops = ['words', 'baseName', 'videoEdits', 'isLoaded'].map((k) => subscribe(k, onChange)); return () => stops.forEach((s) => s()); },
    () => `${appState.baseName}|${(appState.words || []).length}|${JSON.stringify(appState.videoEdits || null)}|${getSourceDuration() || 0}`
  );
  const { words } = appState;
  return useMemo(() => {
    const duration = getSourceDuration();
    if (!appState.baseName || appState.baseName === 'demo' || !words?.length || !(duration > 0)) return [];
    const segments = getSegments();
    return findCleanUps(words, duration).filter((it) => {
      const left = sourceSpanToTimeline(segments, it.start, it.end).reduce((s, p) => s + (p.end - p.start), 0);
      return left > it.end - it.start - 0.15; // cut into already: done
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, words]);
}

const openPauses = () => window.dispatchEvent(new CustomEvent('bhynd:open-tool', { detail: 'silence' }));
const dismissed = new Set(); // projects whose hint was closed, this session

/** One line in the Captions tools once there are captions: what was found, and the way to it. */
export function CleanUpHint({ framed = false }) {
  const all = useCleanUps();
  const decisions = useSilenceStore((s) => s.reviews[appState.baseName]?.decisions) || EMPTY;
  const items = all.filter((it) => decisions[it.id]?.ticked !== false); // kept on purpose: not asked about again
  const [, redraw] = useState(0);
  const baseName = appState.baseName;
  if (!items.length || dismissed.has(baseName)) return null;
  if (!items.some((i) => i.type === 'repeat') && items.reduce((s, i) => s + i.length, 0) < 2) return null;
  const card = (
    <div className="flex items-center gap-2 px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-color)] bg-[var(--bg-card)]" id="clean-up-hint" role="status">
      <span className="flex-1 text-[12px] text-[var(--text-secondary)]">{count(items)} found</span>
      <button type="button" className={TEXT_LINK} onClick={openPauses}>Clean up</button>
      <button type="button" className="size-ctl-sm inline-flex items-center justify-center border-0 bg-transparent text-[var(--text-muted)] cursor-pointer" aria-label="Hide this" onClick={() => { dismissed.add(baseName); redraw((n) => n + 1); }}><Icon name="close" /></button>
    </div>
  );
  return framed ? <div className="px-4 pt-4">{card}</div> : card;
}

export function CleanUpPanel({ onNotify }) {
  const items = useCleanUps();
  const baseName = appState.baseName;
  const { words } = appState;
  const hasWords = !!words?.length;
  const decisions = useSilenceStore((s) => s.reviews[baseName]?.decisions) || EMPTY;
  const { decide, loadEnergy } = useSilenceStore.getState();
  const [energy, setEnergy] = useState(null);
  const [match, setMatch] = useState(null); // { for, shows: Map(item id → shows), matched }
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null); // the document as it was
  const previewRef = useRef(null);
  const [bySound, setBySound] = useState(false);
  previewRef.current = preview;
  const found = preview?.items || items;

  useEffect(() => {
    let gone = false;
    setEnergy(null); setMatch(null);
    if (baseName && baseName !== 'demo') loadEnergy(baseName).then((e) => { if (!gone) setEnergy(e || { db: [] }); });
    return () => { gone = true; };
  }, [baseName, loadEnergy]);

  // Which cuts would be seen: asked once, with everything chosen.
  const ids = items.map((i) => i.id).join();
  useEffect(() => {
    if (!energy || !items.length || preview) return undefined;
    let gone = false;
    const all = planJoins(words, items, new Set(items.map((i) => i.id)), { duration: getSourceDuration(), energy });
    matchCuts(baseName, all).then(({ joins, matched }) => {
      if (gone) return;
      const shows = new Map();
      joins.forEach((j) => { if (j.shows > JOIN_SHOWS) j.items.forEach((id) => shows.set(id, j.cut[1] - j.cut[0])); });
      setMatch({ shows, matched });
    });
    return () => { gone = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [energy, ids, baseName]);

  const seen = (it) => match?.shows.get(it.id);
  const isOn = (it) => decisions[it.id]?.ticked ?? !(it.type === 'pause' && seen(it) < WORTH_SEEING);
  const chosen = found.filter(isOn);
  const saves = chosen.reduce((s, i) => s + i.length, 0);

  const planned = async () => {
    const joins = planJoins(words, items, new Set(chosen.map((i) => i.id)), { duration: getSourceDuration(), energy });
    return matchCuts(baseName, joins);
  };
  const stopPreview = () => {
    const was = previewRef.current;
    if (!was) return;
    document.getElementById('preview-video')?.pause();
    updateState({ ...was.values }, { recordHistory: false });
    previewRef.current = null;
    setPreview(null);
  };
  useEffect(() => () => { if (previewRef.current) stopPreview(); }, []);

  const startPreview = async () => {
    setBusy(true);
    const { joins } = await planned();
    setBusy(false);
    if (appState.baseName !== baseName) return;
    const { values } = captureDocument();
    if (!applyJoins(joins, { preview: true })) return;
    setPreview({ values, items });
    seekTimeline(0);
    document.getElementById('preview-video')?.play().catch(() => {});
  };
  const apply = async () => {
    stopPreview();
    setBusy(true);
    const { joins, matched } = await planned();
    setBusy(false);
    if (appState.baseName !== baseName || !applyJoins(joins)) return;
    onNotify?.(matched ? `Took out ${count(chosen)}. Undo brings them back.` : `Took out ${count(chosen)}. The cuts could not be smoothed right now, so check them.`);
  };
  const listen = (it) => {
    if (preview) return;
    seekSource(Math.max(0, it.start - 1));
    document.getElementById('preview-video')?.play().catch(() => {});
  };

  // No words yet: pauses from the sound alone, straight away.
  if (!hasWords || baseName === 'demo') {
    return (
      <>
        {baseName && baseName !== 'demo' && <p className={HINT} id="clean-up-needs-words">Make your captions first and the things you said twice are found too.</p>}
        <SilencePanel onNotify={onNotify} />
      </>
    );
  }

  return (
    <>
      <div className={CARD} id="clean-up">
        <span className={SECTION_TITLE}>Clean up the talking</span>
        {!found.length ? (
          <p className={HINT} id="clean-up-none">No long pauses or repeats left.</p>
        ) : (
          <>
            <p className={HINT}>Untick anything you want to keep. The cuts are blended, so it still looks like one take.</p>
            <p className="text-[12px] font-semibold text-[var(--text-secondary)] m-0" id="clean-up-summary" aria-live="polite">
              {count(found)} found · {chosen.length} ticked · about {saves.toFixed(1)}s shorter
            </p>
            <ul className="list-none m-0 p-0 flex flex-col gap-1.5 max-h-[340px] overflow-y-auto" id="clean-up-list">
              {found.map((it) => {
                const on = isOn(it);
                const label = it.type === 'pause' ? 'Pause' : REPEAT_LABEL[it.kind];
                return (
                  <li key={it.id} data-clean-up={it.type} className={`flex items-start gap-2 px-2.5 py-2 rounded-[var(--radius-sm)] border bg-[var(--bg-input)] ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)]'}`}>
                    <label className="flex items-start gap-2 flex-1 min-w-0 cursor-pointer">
                      <input type="checkbox" className="w-4 h-4 mt-px accent-[var(--accent-color)] cursor-pointer shrink-0" checked={on} disabled={!!preview || busy} onChange={(e) => decide(baseName, it.id, { ticked: e.target.checked })} />
                      <span className="flex flex-col gap-0.5 min-w-0">
                        <span className="text-[12px] font-semibold text-[var(--text-primary)]">{label} <span className="font-normal text-[var(--text-muted)] tabular-nums">{clock(it.start)} · {it.length.toFixed(1)}s</span></span>
                        {it.text && <span className="text-[12px] text-[var(--text-secondary)] break-words">“{it.text}”</span>}
                        {seen(it) !== undefined && <span className="text-[11px] text-[var(--text-muted)]">You moved a lot here, so this cut may be seen.</span>}
                      </span>
                    </label>
                    <button type="button" className={`${TEXT_LINK} shrink-0`} disabled={!!preview} onClick={() => listen(it)} aria-label={`Play the ${label.toLowerCase()} at ${clock(it.start)}`}>Play</button>
                  </li>
                );
              })}
            </ul>
            <div className="flex gap-2">
              <button type="button" id="clean-up-preview" className={`${SECONDARY_BTN} flex-1`} disabled={busy || (!preview && !chosen.length)} onClick={() => (preview ? stopPreview() : startPreview())}>{preview ? 'Stop preview' : 'Preview'}</button>
              <button type="button" id="clean-up-apply" className={`${PRIMARY_BTN} flex-1 disabled:opacity-40 disabled:cursor-default`} disabled={busy || !chosen.length} onClick={apply}>{busy ? 'Matching the cuts…' : 'Clean up'}</button>
            </div>
          </>
        )}
        <button type="button" id="clean-up-by-sound" className={SECONDARY_BTN} aria-expanded={bySound} disabled={!!preview} onClick={() => setBySound(!bySound)}>{bySound ? 'Hide pauses by sound' : 'Find pauses by sound instead'}</button>
      </div>
      {bySound && <SilencePanel onNotify={onNotify} />}
    </>
  );
}
