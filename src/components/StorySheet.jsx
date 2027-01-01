/**
 * MAKE A STORY (V2.9.91, src/js/components/story.js): paste a script, choose
 * who reads it and which pictures belong to it; check the scenes; done. Two
 * steps and one main button each. The same frame as the app's other dialogs.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Icon } from './Icon.jsx';
import { DIALOG_PRIMARY, DIALOG_SECONDARY } from './ui/dialogButtons.js';
import { INPUT, TEXTAREA, SELECT, HINT, GROUP_LABEL, SMALL_BTN, Choice } from './LayerInspectorControls.jsx';
import { Connect, VoiceSettings } from './ElevenLabsCard.jsx';
import { MotionPicturesPicker, getPictures, subscribeMedia } from './motionStudio/MotionPicturePicker.jsx';
import { subscribe, appState } from '../js/state.js';
import { useStory, closeStory, editScene, planTheStory, buildTheStory, voicesInMedia, SHAPES, ELEVEN } from '../js/components/story.js';
import { getMediaItems, importMediaFiles } from '../js/components/mediaLibrary.js';
import { AUDIO_ACCEPT } from '../js/components/audioImport.js';
import { useElevenLabsStore } from '../store/elevenLabsStore.js';
import { STORY_STYLES, kindsOf, MAX_SCRIPT, scriptWords } from '../../shared/story.js';
import { scriptCheck, sayTime } from '../../shared/scriptCheck.js';
import { MAX_STOPS } from '../../shared/motionStudio/flightScenes.js';
import { IMAGE_ACCEPT } from '../../shared/imageFormats.js';
import { photosToFly } from '../js/components/flyPhotos.js';
import { ROOMS } from '../../shared/motionStudio/spaceScenes.js';
import { COLLAGE_COLOURS, ARRIVALS } from '../../shared/motionStudio/collageScenes.js';

const set = (patch) => useStory.setState({ ...patch, problem: null });
const elevenId = (name) => `story-eleven-${name}`;
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const FRAME = 'bhynd-pop w-full max-h-[92dvh] overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-raised)] shadow-[var(--shadow-lg)] flex flex-col outline-none';
const TITLE = 'm-0 text-[16px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]';
const FIELD = 'flex flex-col gap-1.5';

/** The dimmed page and the box on it: Escape and a press outside close it, focus comes back after. */
function Dialog({ id, labelledBy, width, onClose, children }) {
  const boxRef = useRef(null); const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    boxRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab') { e.stopPropagation(); return; }
      const all = [...boxRef.current.querySelectorAll('button, input, select, textarea, a[href]')].filter((el) => !el.disabled && el.tabIndex >= 0 && el.offsetParent);
      const [first, last] = [all[0], all[all.length - 1]];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === boxRef.current)) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    // The editor's own shortcuts stay out of what is typed here.
    const box = boxRef.current; box.addEventListener('keydown', onKey);
    return () => { box.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);
  return (
    <div className="fixed inset-0 z-[1090] grid place-items-center bg-black/55 backdrop-blur-[2px] p-4 max-sm:p-2" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={labelledBy} id={id} ref={boxRef} tabIndex={-1} className={FRAME} style={{ maxWidth: width }}>{children}</div>
    </div>
  );
}

const Says = ({ problem }) => (problem ? <p role="alert" id="story-problem" className="m-0 text-[13px] font-semibold text-[var(--error)] flex items-start gap-1.5"><Icon name="alert" size={15} className="mt-px shrink-0" /><span>{problem}</span></p> : null);

function VoicePick() {
  const { voice, script } = useStory(); const connected = useElevenLabsStore((s) => s.connected); const fileRef = useRef(null);
  const voices = voicesInMedia();
  const bring = async (e) => {
    const [file] = e.target.files || []; e.target.value = '';
    if (!file) return;
    const [item] = await importMediaFiles([file], { details: { role: 'music' } });
    if (item?.kind === 'audio') set({ voice: item.assetId });
  };
  return (
    <div className={FIELD}>
      <label htmlFor="story-voice" className={GROUP_LABEL}>Who reads it</label>
      <div className="flex gap-2">
        <select id="story-voice" className={`${SELECT} flex-1 min-w-0`} value={voice} onChange={(e) => set({ voice: e.target.value })}>
          {voices.map((v) => <option key={v.assetId} value={v.assetId}>{v.name}</option>)}
          <option value={ELEVEN}>Make a voice with ElevenLabs</option>
          <option value="none">Nobody yet (scenes timed by reading speed)</option>
        </select>
        <input ref={fileRef} type="file" accept={AUDIO_ACCEPT} id="story-voice-file" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={bring} />
        <button type="button" id="story-voice-add" className={`${SMALL_BTN} !h-ctl px-3 shrink-0`} onClick={() => fileRef.current?.click()}>Add a recording</button>
      </div>
      {voice === ELEVEN && (
        <div className="flex flex-col gap-3 p-3 rounded-[var(--radius-sm)] border border-[var(--border-color)]">
          {connected ? <VoiceSettings id={elevenId} text={script} /> : <Connect id={elevenId} />}
        </div>
      )}
    </div>
  );
}

/** What is likely to lose people, said plainly (shared/scriptCheck.js). Advice: nothing waits for it. */
function Stay({ script }) {
  const later = useDeferredValue(script); const { notes, seconds } = useMemo(() => scriptCheck(later), [later]);
  if (!notes.length) return null;
  const wrong = notes.filter((n) => !n.good).length;
  return (
    <details id="story-stay" className="rounded-[var(--radius-sm)] border border-[var(--border-color)] px-3">
      <summary className="cursor-pointer min-h-10 flex items-center justify-between gap-3 text-[13px] font-semibold text-[var(--text-primary)]">
        <span>Will people stay?</span><span className="font-normal text-[var(--text-secondary)]">{wrong ? `${wrong} ${wrong === 1 ? 'thing' : 'things'} to look at` : 'Looks good'}, about {sayTime(seconds)}</span>
      </summary>
      <ul className="list-none m-0 p-0 pb-3 flex flex-col gap-2.5">
        {notes.map((n) => (
          <li key={n.id} data-stay={n.id} data-good={n.good} className="flex items-start gap-2 text-[13px] leading-snug text-[var(--text-primary)]">
            <Icon name={n.good ? 'check' : 'alert'} size={15} className={`mt-px shrink-0 ${n.good ? 'text-[var(--text-secondary)]' : 'text-[var(--warning-color)]'}`} />
            <span className={n.good ? 'text-[var(--text-secondary)]' : ''}>{n.say}{n.quote && <span className="block mt-0.5 text-[12.5px] text-[var(--text-secondary)]">“{n.quote}”</span>}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Tell() {
  const s = useStory(); const count = scriptWords(s.script).length;
  const said = getMediaItems().find((i) => i.assetId === s.voice)?.voiceWords;
  const music = voicesInMedia().filter((v) => v.assetId !== s.voice);
  const pictures = useSyncExternalStore(subscribeMedia, getPictures);
  return (
    <>
      <label className={FIELD}>
        <span className="flex justify-between gap-3"><span className={GROUP_LABEL}>Your script</span>{count > 0 && <span className="text-[12px] text-[var(--text-secondary)]">{count} words</span>}</span>
        <textarea id="story-script" className={`${TEXTAREA} min-h-[150px]`} maxLength={MAX_SCRIPT} value={s.script} placeholder={said ? 'Leave this empty to use the words your voice already says.' : 'Paste what should be said. Every sentence becomes a scene or two.'} onChange={(e) => set({ script: e.target.value })} />
      </label>
      <Stay script={s.script} />
      <VoicePick />
      <div className={FIELD}>
        <span className={GROUP_LABEL}>Pictures</span>
        <p className={`${HINT} -mt-0.5`}>Press the ones to use. A picture goes where its file name is said, so “Eadweard Muybridge.jpg” lands on that name.</p>
        <MotionPicturesPicker id="story-pictures" max={60} value={s.pictures} keep={(p) => p.assetId !== s.logo} onChange={(ids) => set({ pictures: ids })} onFiles={(ids) => set({ pictures: [...useStory.getState().pictures, ...ids] })} />
      </div>
      <div className={FIELD}>
        <span className={GROUP_LABEL}>Style</span>
        <Choice idPrefix="story-style" label="Style" columns={2} value={s.style} options={STORY_STYLES.map(({ id, label }) => ({ value: id, label }))} onChoose={(style) => set({ style })} />
        <p className={HINT}>{s.style === 'collage' ? 'Big words, bold colour and cut-out pictures. Every scene moves a different way; places you name become a map, numbers roll.' : 'Your pictures and words stand in a real room, with a camera moving past them.'}</p>
      </div>
      {s.style === 'rooms' && <div className={FIELD}>
        <span className={GROUP_LABEL}>Room</span>
        <Choice idPrefix="story-look" label="Room" columns={2} value={s.look} options={Object.entries(ROOMS).map(([value, r]) => ({ value, label: r.label }))} onChoose={(look) => set({ look })} />
      </div>}
      <div className="grid sm:grid-cols-2 gap-3">
        <label className={FIELD}>
          <span className={GROUP_LABEL}>Last words on screen (optional)</span>
          <input id="story-ending" type="text" className={INPUT} maxLength={60} value={s.ending} placeholder="Made by…" onChange={(e) => set({ ending: e.target.value })} />
        </label>
        <label className={FIELD}>
          <span className={GROUP_LABEL}>Logo at the end (optional)</span>
          <select id="story-logo" className={SELECT} value={s.logo} onChange={(e) => set({ logo: e.target.value, pictures: s.pictures.filter((p) => p !== e.target.value) })}>
            <option value="">No logo</option>
            {pictures.map((p) => <option key={p.assetId} value={p.assetId}>{p.name}</option>)}
          </select>
        </label>
        <label className={FIELD}>
          <span className={GROUP_LABEL}>Music under it (optional)</span>
          <select id="story-music" className={SELECT} value={s.music} onChange={(e) => set({ music: e.target.value })}>
            <option value="">No music</option>
            {music.map((v) => <option key={v.assetId} value={v.assetId}>{v.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-[13px] text-[var(--text-primary)] cursor-pointer self-end min-h-10">
          <input type="checkbox" id="story-whooshes" checked={s.whooshes} onChange={(e) => set({ whooshes: e.target.checked })} />
          <span>A soft whoosh between scenes</span>
        </label>
      </div>
    </>
  );
}

function SceneRow({ scene, index }) {
  const [picking, setPicking] = useState(false); const { look, style } = useStory(); const kinds = kindsOf(style); const kind = kinds.find((k) => k.id === scene.kind) || kinds[0]; const collage = style === 'collage';
  const items = getMediaItems(); const short = kind.needs > scene.pictures.length;
  return (
    <li className="flex flex-col gap-2 p-3 rounded-[var(--radius-sm)] border border-[var(--border-color)]" data-story-scene={index}>
      <p className="m-0 text-[12.5px] leading-snug text-[var(--text-secondary)]"><span className="tabular-nums font-semibold text-[var(--text-primary)] mr-2">{clock(scene.start)}</span>{scene.said}</p>
      <div className={`grid gap-2 ${collage ? 'grid-cols-2 sm:grid-cols-[1.2fr_0.8fr_1fr]' : 'sm:grid-cols-[1.4fr_1fr_1fr]'}`}>
        <input type="text" className={`${INPUT} ${collage ? 'col-span-full' : ''}`} aria-label="Words on screen" title={kind.line || 'Words on screen'} placeholder={kind.line} maxLength={kind.id === 'travelMap' ? 200 : 80} value={scene.line} onChange={(e) => editScene(index, { line: e.target.value })} />
        <select className={SELECT} aria-label="Scene" value={scene.kind} onChange={(e) => editScene(index, { kind: e.target.value })}>{kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
        <select className={SELECT} aria-label={collage ? 'Colour' : 'Room'} value={scene.look || look} onChange={(e) => editScene(index, { look: e.target.value })}>{Object.entries(collage ? COLLAGE_COLOURS : ROOMS).map(([id, r]) => <option key={id} value={id}>{r.label}</option>)}</select>
        {collage && <select className={SELECT} aria-label="How it takes over" value={scene.arrive} disabled={index === 0} onChange={(e) => editScene(index, { arrive: e.target.value })}>{ARRIVALS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}
      </div>
      {kind.needs > 0 && (
        <div className="flex items-center justify-between gap-2">
          <span className={`text-[12px] truncate ${short ? 'text-[var(--warning-color)] font-semibold' : 'text-[var(--text-secondary)]'}`}>{short ? `Needs ${kind.needs === 1 ? 'a picture' : `${kind.needs} pictures`}` : scene.pictures.length > 1 ? `${scene.pictures.length} pictures, from ${scene.pictures[0].name}` : scene.pictures[0].name}</span>
          <button type="button" className={`${SMALL_BTN} px-3 shrink-0`} aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Done' : 'Change'}</button>
        </div>
      )}
      {picking && kind.needs > 0 && (
        <MotionPicturesPicker id={`story-scene-${index}-pictures`} value={scene.pictures.map((p) => p.assetId)}
          onChange={(ids) => editScene(index, { pictures: (kind.needs === 1 ? ids.slice(-1) : ids).map((id) => items.find((i) => i.assetId === id) || getMediaItems().find((i) => i.assetId === id)).filter(Boolean) })} />
      )}
    </li>
  );
}

/** An empty canvas is cut to the story's length; a video of your own is left as it is. */
const onEmptyCanvas = () => appState.uploadedFile?.name === 'Empty canvas.mp4';

function Sheet() {
  const { step, plan, busy, problem } = useStory(); const top = useRef(null);
  // Media coming in (a recording, pictures) is offered at once.
  useSyncExternalStore((fn) => subscribe('mediaLibrary', fn), () => appState.mediaLibrary);
  useEffect(() => { top.current?.scrollTo?.(0, 0); }, [step]);
  const check = step === 'check';
  return (
    <Dialog id="story-sheet" labelledBy="story-title" width={720} onClose={closeStory}>
      <div className="px-5 pt-5 pb-3 flex flex-col gap-1">
        <h2 id="story-title" className={TITLE}>{check ? 'Check your scenes' : 'Make a story'}</h2>
        <p className={HINT}>{check ? 'The words on screen come from your script. Change anything here, or later on the timeline.' : 'Words in, a whole video out. Then change anything you like.'}</p>
      </div>
      <div ref={top} data-step={step} className="px-5 pb-4 flex flex-col gap-4 overflow-y-auto min-h-0" inert={!!busy}>
        {check ? <ol className="list-none m-0 p-0 flex flex-col gap-2" id="story-scenes">{plan.map((scene, i) => <SceneRow key={`${scene.from}-${scene.to}`} scene={scene} index={i} />)}</ol> : <Tell />}
      </div>
      <div className="px-5 py-4 border-t border-[var(--border-color)] flex flex-col gap-3">
        <Says problem={problem} />
        <div className="flex items-center justify-end gap-2 flex-wrap">
          {busy && <span role="status" id="story-busy" className="mr-auto inline-flex items-center gap-2 text-[13px] text-[var(--text-secondary)]"><Icon name="loading" size={16} className="media-spin" />{busy}</span>}
          <button type="button" id="story-back" className={DIALOG_SECONDARY} disabled={!!busy} onClick={() => (check ? set({ step: 'tell' }) : closeStory())}>{check ? 'Back' : 'Cancel'}</button>
          {check
            ? <button type="button" id="story-build" className={DIALOG_PRIMARY} disabled={!!busy} onClick={() => buildTheStory({ trim: onEmptyCanvas() })}>Make the video</button>
            : <button type="button" id="story-plan" className={DIALOG_PRIMARY} disabled={!!busy} onClick={planTheStory}>See the scenes</button>}
        </div>
      </div>
    </Dialog>
  );
}
export function StorySheet() { return useStory((s) => s.open) ? <Sheet /> : null; }

/** Starting with no video: which shape, and whether to begin from a script. `fly`: the photos for a flying camera instead. */
export function BlankStart({ open, fly = false, onClose, onStart }) {
  const [shape, setShape] = useState(fly ? 'tall' : 'wide'); const fileRef = useRef(null); const [busy, setBusy] = useState(false); const [problem, setProblem] = useState(null);
  if (!open) return null;
  const go = async (story, photos = null) => {
    setBusy(true); setProblem(null);
    try { await onStart(SHAPES.find((s) => s.id === shape), { story, photos }); } catch (err) { setProblem(err?.message || 'That did not work. Please try again.'); }
    setBusy(false);
  };
  const close = () => { if (!busy) onClose(); };
  return (
    <Dialog id="blank-start" labelledBy="blank-title" width={460} onClose={close}>
      <div className="p-5 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="blank-title" className={TITLE}>{fly ? 'Flying camera' : 'What shape is your video?'}</h2>
          {fly && <p className="m-0 text-[13px] text-[var(--text-secondary)]">Pick a shape and up to {MAX_STOPS} photos. The camera does the rest.</p>}
        </div>
        <div role="radiogroup" aria-label="Shape" className="grid grid-cols-3 gap-2">
          {SHAPES.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={shape === s.id} id={`blank-${s.id}`} disabled={busy} onClick={() => setShape(s.id)}
              className={`flex flex-col items-center justify-end gap-2.5 h-[124px] p-3 rounded-xl border cursor-pointer bg-transparent text-[var(--text-primary)] ${shape === s.id ? 'border-[var(--accent-color)] bg-[var(--bg-hover)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}>
              <span aria-hidden="true" className="rounded-[4px] border-2 border-current" style={{ width: Math.round(s.width / 1920 * 58), height: Math.round(s.height / 1920 * 58) }} />
              <span className="text-[13px] font-semibold">{s.label} <span className="font-normal text-[var(--text-secondary)]">{s.ratio}</span></span>
            </button>
          ))}
        </div>
        <Says problem={problem} />
        <div className="flex justify-end gap-2 flex-wrap">
          {fly ? (
            <>
              <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden="true" id="fly-files" onChange={(e) => { const photos = photosToFly(e.target.files || []); e.target.value = ''; if (photos.length) go(false, photos); }} />
              <button type="button" id="fly-pick" className={`${DIALOG_PRIMARY} w-full`} disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Getting it ready…' : 'Choose photos'}</button>
            </>
          ) : (<>
          <button type="button" id="blank-empty" className={DIALOG_SECONDARY} disabled={busy} onClick={() => go(false)}>Empty canvas</button>
          <button type="button" id="blank-story" className={DIALOG_PRIMARY} disabled={busy} onClick={() => go(true)}>{busy ? 'Getting it ready…' : 'Paste a script'}</button>
          </>)}
        </div>
      </div>
    </Dialog>
  );
}
