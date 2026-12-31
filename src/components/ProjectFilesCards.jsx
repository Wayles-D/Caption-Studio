/**
 * WHAT YOU CAN TAKE OUT OF A PROJECT besides the video, and what you can put in
 * (V2.9.139): another video, the picture for its cover, and its subtitle file.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, PRIMARY_BTN, SECONDARY_BTN, SMALL_BTN, ICON_BTN } from './LayerInspectorControls.jsx';
import { appState } from '../js/state.js';
import { getSegments, getTimelineDuration, getTimelineTime, isUncut } from '../js/timelineClock.js';
import { exportPayload } from '../js/backgroundRender.js';
import { ensureServerHasProjectFiles } from '../js/projectPersistence.js';
import { fetchJson } from '../js/utils/apiRequest.js';
import { canShareFile, giveFile, nameLike } from '../js/utils/saveFile.js';
import { useWorkspaceStore } from '../store/workspaceStore.js';
import { spellings, useSpellingStore, dismissSpelling, fixEverywhere, rememberSpelling } from '../js/components/spellings.js';
import { subtitleCues, toPlainText, toSrt, toVtt, wordsOnTimeline } from '../../shared/subtitles.js';
import { isWordHidden } from '../../shared/captionTransform.js';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const toast = (message) => window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: message }));

export function AddVideoCard() {
  return (
    <section className={CARD} id="add-video-card">
      <span className={SECTION_TITLE}>Add another video</span>
      <p className={HINT}>It goes after this one, as a piece you can drag, trim or delete. Your captions and edits stay.</p>
      <button type="button" id="add-video" className={`${SECONDARY_BTN} w-full inline-flex items-center justify-center gap-2`} onClick={() => window.dispatchEvent(new CustomEvent('bhynd:add-video'))}>
        <Icon name="plus" size={15} />Add a video
      </button>
    </section>
  );
}

export function CoverCard({ demo }) {
  const [state, setState] = useState({ status: 'idle' }); // idle | working | ready | error
  const alive = useRef(true); const url = useRef(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (url.current) URL.revokeObjectURL(url.current); }; }, []);
  const make = async () => {
    const name = nameLike(appState.uploadedFile?.name, ' cover.jpg');
    // The frame on screen when the button is pressed; the last one at the very end.
    const at = Math.max(0, Math.min(getTimelineTime(), getTimelineDuration() - 0.05));
    document.getElementById('preview-video')?.pause();
    setState({ status: 'working' });
    try {
      await ensureServerHasProjectFiles(API);
      const body = await exportPayload(useWorkspaceStore.getState().exportSize, { apiBase: API });
      const made = await fetchJson(`${API}/api/upload/cover`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, at }) });
      const res = await fetch(`${API}${made.url}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('The picture could not be fetched. Please try again.');
      const blob = new Blob([await res.blob()], { type: 'image/jpeg' });
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = URL.createObjectURL(blob);
      // A phone's share sheet opens from a tap only: the button asks for one.
      if (!canShareFile(blob, name)) await giveFile(blob, name);
      if (alive.current) setState({ status: 'ready', blob, name, tap: canShareFile(blob, name) });
    } catch (err) {
      console.error('[Cover]', err);
      if (alive.current) setState({ status: 'error', message: err.status === 409 ? 'Your video is being exported. Try again when it has finished.' : err instanceof TypeError ? "We couldn't reach the server. Check your connection, then try again." : 'The picture could not be made. Please try again.' });
    }
  };
  const working = state.status === 'working';
  return (
    <section className={CARD} id="cover-card">
      <span className={SECTION_TITLE}>Cover picture</span>
      <p className={HINT}>{demo ? 'Open a video of your own to save a cover from it.' : 'Stop on the moment you want, then save it. You get the picture exactly as your finished video shows it, words and all.'}</p>
      {state.status === 'ready' && (
        <div className="flex items-center gap-3">
          <img src={url.current} alt="Your cover picture" id="cover-picture" className="h-20 w-auto max-w-[45%] rounded-md border border-[var(--border-color)] object-contain" />
          {state.tap
            ? <button type="button" id="cover-share" className={`${PRIMARY_BTN} flex-1`} onClick={() => giveFile(state.blob, state.name)}>Save to Photos</button>
            : <span className="text-[12px] text-[var(--text-secondary)]" role="status">Saved in your Downloads.</span>}
        </div>
      )}
      {working && <p className="m-0 text-[12px] text-[var(--text-secondary)]" role="status">Drawing it the way your export does. The first one can take as long as an export.</p>}
      {state.status === 'error' && <p role="alert" id="cover-error" className="m-0 text-[12px] text-[var(--error)]">{state.message}</p>}
      <button type="button" id="cover-save" disabled={working || demo} className={`${SECONDARY_BTN} w-full inline-flex items-center justify-center gap-2`} onClick={make}>
        <Icon name={working ? 'loading' : 'picture'} size={15} className={working ? 'animate-spin' : ''} />{working ? 'Making your picture…' : state.status === 'ready' ? 'Save this moment instead' : 'Save this moment as a picture'}
      </button>
    </section>
  );
}

const FILES = [['srt', 'SRT', 'application/x-subrip', toSrt], ['vtt', 'VTT', 'text/vtt', toVtt]];
export function SubtitleFileCard() {
  const save = (ext) => {
    const shown = (appState.words || []).filter((w, i) => !isWordHidden({ captionTransforms: appState.captionTransforms }, i));
    const words = wordsOnTimeline(shown, isUncut() ? null : getSegments());
    if (!words.length) { toast('There is nothing said in what is left of the video.'); return; }
    const file = FILES.find((f) => f[0] === ext);
    const text = file ? file[3](subtitleCues(words, getTimelineDuration() || Infinity)) : toPlainText(words);
    giveFile(new Blob([text], { type: `${file ? file[2] : 'text/plain'};charset=utf-8` }), nameLike(appState.uploadedFile?.name, `.${ext}`))
      .then((how) => { if (how === 'saved') toast(file ? 'Subtitle file saved. Upload it with your video.' : 'Your words are saved as a text file.'); });
  };
  return (
    <section className={CARD} id="subtitle-file-card">
      <span className={SECTION_TITLE}>Subtitle file</span>
      <p className={HINT}>For YouTube, LinkedIn or Facebook, so people can switch captions on. SRT works on all of them.</p>
      <div className="flex gap-2">
        {FILES.map(([ext, label]) => <button key={ext} type="button" id={`subtitles-${ext}`} className={`${SMALL_BTN} flex-1`} onClick={() => save(ext)}>{label}</button>)}
        <button type="button" id="subtitles-txt" className={`${SMALL_BTN} flex-1`} onClick={() => save('txt')}>Plain text</button>
      </div>
    </section>
  );
}

/** After a word is corrected: the same everywhere, and from now on. */
export function SpellingOffer() {
  const offer = useSpellingStore((s) => s.offer);
  if (!offer) return null;
  const { from, to, others } = offer;
  const go = async () => {
    const n = fixEverywhere(offer); dismissSpelling();
    const kept = await rememberSpelling(offer);
    toast(`${n ? `Changed in ${n} more place${n === 1 ? '' : 's'}. ` : ''}${kept ? `"${to}" will be spelled that way in your next videos too.` : 'It could not be remembered on this device.'}`);
  };
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--accent-color)] bg-[var(--accent-wash-bg)] p-3 flex flex-col gap-2.5" id="spelling-offer" role="status">
      <span className="text-[13px] leading-snug text-[var(--text-primary)]">
        {others ? <>“{from}” is in {others} more place{others === 1 ? '' : 's'}. Make {others === 1 ? 'it' : 'them all'} “{to}”?</> : <>Always write “{to}” when it hears “{from}”?</>}
      </span>
      <div className="flex flex-wrap gap-2">
        <button type="button" id="spelling-fix" className={`${PRIMARY_BTN} !h-ctl px-4`} onMouseDown={(e) => e.preventDefault()} onClick={go}>{others ? 'Fix all and remember' : 'Remember it'}</button>
        <button type="button" id="spelling-no" className={`${SMALL_BTN} !h-ctl px-3`} onMouseDown={(e) => e.preventDefault()} onClick={dismissSpelling}>{others ? 'Just this one' : 'No'}</button>
      </div>
    </div>
  );
}

/** The words remembered, to look at or let go. */
export function SpellingList() {
  const list = useSyncExternalStore(spellings.subscribe, spellings.list);
  if (!list.length) return null;
  return (
    <details className={`${CARD} !block`} id="spelling-list">
      <summary className={`${SECTION_TITLE} cursor-pointer`}>Words it remembers ({list.length})</summary>
      <ul className="m-0 mt-3 p-0 list-none flex flex-col gap-1.5">
        {list.map((r) => (
          <li key={r.id} className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
            <span className="min-w-0 flex-1 truncate"><span className="text-[var(--text-muted)]">{r.from}</span> → <b>{r.to}</b></span>
            <button type="button" className={ICON_BTN} aria-label={`Forget ${r.to}`} onClick={() => spellings.remove(r.id)}><Icon name="trash" size={14} /></button>
          </li>
        ))}
      </ul>
    </details>
  );
}
