/**
 * MAKE IT WITH ELEVENLABS (V2.9.88): a voice, a sound effect or music from
 * plain words, on the person's own ElevenLabs account. First the key, once;
 * after that only what to make. In the Audio panel it makes all three; in the
 * sound library (`only="sfx"`) it makes the sound that panel was opened for.
 */
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useElevenLabsStore } from '../store/elevenLabsStore.js';
import { connectElevenLabs, disconnectElevenLabs, makeWithElevenLabs, placeMadeTrack, madeSoundToPlace } from '../js/components/elevenLabs.js';
import { ELEVEN_KEYS_PAGE, LIMITS, SPEED, VOICE_NOTES, MAX_SAY_AS, asSaid, keyProblem, textProblem, voiceCost, modelFor } from '../../shared/elevenLabs.js';
import { addSoundEvent, selectClip } from '../js/components/audioTimeline.js';
import { getTimelineDuration } from '../js/timelineClock.js';
import { PasswordInput } from './ui/PasswordInput.jsx';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, INPUT, TEXTAREA, SELECT, SLIDER, PRIMARY_BTN, SECONDARY_BTN, SMALL_BTN, TEXT_LINK, Choice } from './LayerInspectorControls.jsx';

const PROBLEM = 'text-[12px] text-[var(--error)] m-0 flex items-start gap-1.5';
const KINDS = [{ value: 'voice', label: 'Voice' }, { value: 'sfx', label: 'Sound' }, { value: 'music', label: 'Music' }];
const WORDS = {
  voice: { ask: 'What should it say?', example: 'In 1878, one man set up twelve cameras…', go: 'Make the voice', busy: 'Making the voice' },
  sfx: { ask: 'What should it sound like?', example: 'An old camera shutter, close up', go: 'Make the sound', busy: 'Making the sound' },
  music: { ask: 'What kind of music?', example: 'Quiet piano, curious, builds slowly', go: 'Make the music', busy: 'Making the music' }
};
const LENGTHS = {
  sfx: [['', 'Up to ElevenLabs'], [0.5, 'Half a second'], [1, '1 second'], [2, '2 seconds'], [5, '5 seconds'], [10, '10 seconds'], [20, '20 seconds'], [30, '30 seconds']],
  music: [[10, '10 seconds'], [15, '15 seconds'], [30, '30 seconds'], [45, '45 seconds'], [60, '1 minute'], [120, '2 minutes'], [180, '3 minutes']]
};
const number = (n) => Math.round(n).toLocaleString('en-US');

// One sample at a time.
let sample = null;
function hearSample(url, onEnd) {
  sample?.pause();
  sample = url ? new Audio(url) : null;
  if (!sample) return;
  sample.onended = onEnd; sample.onerror = onEnd;
  sample.play().catch(onEnd);
}

function Problem({ id, children }) {
  return <p role="alert" id={id} className={PROBLEM}><Icon name="alert" size={14} className="mt-px shrink-0" /><span>{children}</span></p>;
}

export function Connect({ id }) {
  const store = useElevenLabsStore();
  const [typed, setTyped] = useState(store.key);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const connect = async (key) => {
    const wrong = keyProblem(key);
    setProblem(wrong);
    if (wrong) return;
    setBusy(true);
    try { await connectElevenLabs(key); } catch (err) { setProblem(err.message); }
    setBusy(false);
  };
  // A key remembered on this device: straight in.
  useEffect(() => {
    if (store.key) connect(store.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <form className="flex flex-col gap-3" id={id('connect')} noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) connect(typed); }}>
      <p className={HINT}>Type words, get a voice, a sound or music. It uses your own ElevenLabs account and its credits.</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id('key')} className={GROUP_LABEL}>Your ElevenLabs key</label>
        <PasswordInput id={id('key')} thing="key" className={INPUT} value={typed} autoComplete="off" spellCheck={false} autoCapitalize="off"
          aria-invalid={problem ? 'true' : 'false'} aria-describedby={`${id('key-note')}${problem ? ` ${id('problem')}` : ''}`}
          onChange={(e) => { setTyped(e.target.value); setProblem(null); }} />
        {problem && <Problem id={id('problem')}>{problem}</Problem>}
      </div>
      <label className="flex items-center gap-2 text-[12px] text-[var(--text-primary)] cursor-pointer min-h-8">
        <input type="checkbox" id={id('remember')} checked={store.remember} onChange={(e) => store.set({ remember: e.target.checked })} />
        <span>Remember on this device</span>
      </label>
      <button type="submit" id={id('connect-go')} className={PRIMARY_BTN} disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
      <p className={HINT} id={id('key-note')}>
        Get one at <a className="underline text-[var(--text-secondary)]" href={ELEVEN_KEYS_PAGE} target="_blank" rel="noopener noreferrer">elevenlabs.io, API keys</a>. It goes only to ElevenLabs, never to BHYND.
        Do not tick Remember on a shared computer.
      </p>
    </form>
  );
}

export function VoiceSettings({ id, text }) {
  const { voices, models, voiceId, modelId, speed, steady, credits, sayAs, set } = useElevenLabsStore();
  const [hearing, setHearing] = useState(false);
  useEffect(() => () => hearSample(null), []);
  const voice = voices.find((v) => v.id === voiceId);
  const model = models.find((m) => m.id === modelId);
  const reads = modelFor(text, model, models);
  const cost = voiceCost(asSaid(text, sayAs).text, reads);
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id('voice')} className={GROUP_LABEL}>Voice</label>
        <div className="flex gap-2">
          <select id={id('voice')} className={`${SELECT} flex-1 min-w-0`} value={voiceId} onChange={(e) => { hearSample(null); setHearing(false); set({ voiceId: e.target.value }); }}>
            {voices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.about ? ` (${v.about})` : ''}</option>)}
          </select>
          {voice?.sample && (
            <button type="button" id={id('hear')} className={`${SMALL_BTN} !h-ctl px-3 shrink-0`} aria-label={hearing ? 'Stop the sample' : `Hear ${voice.name}`}
              onClick={() => { if (hearing) { hearSample(null); setHearing(false); } else { setHearing(true); hearSample(voice.sample, () => setHearing(false)); } }}>
              {hearing ? 'Stop' : 'Hear'}
            </button>
          )}
        </div>
        <p className={HINT}>Hearing a sample is free. Voices you add on ElevenLabs show up here.</p>
      </div>
      {models.length > 1 && (
        <label className="flex flex-col gap-1.5">
          <span className={GROUP_LABEL}>Model</span>
          <select id={id('model')} className={SELECT} value={modelId} onChange={(e) => set({ modelId: e.target.value })}>
            {models.map((m) => <option key={m.id} value={m.id}>{m.name}{m.cost != null ? `, ${m.cost} credit${m.cost === 1 ? '' : 's'} a letter` : ''}</option>)}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1.5">
        <span className="flex justify-between"><span className={GROUP_LABEL}>Speed</span><span className={GROUP_LABEL}>{speed.toFixed(2)}x</span></span>
        <input id={id('speed')} type="range" className={SLIDER} min={SPEED.min} max={SPEED.max} step="0.05" value={speed} onChange={(e) => set({ speed: Number(e.target.value) })} />
      </label>
      <label className="flex items-center gap-2 cursor-pointer">
        <input id={id('steady')} type="checkbox" className="accent-current" checked={steady} onChange={(e) => set({ steady: e.target.checked })} />
        <span className={HINT}>Steady voice: one even tone from start to end, for telling a story.</span>
      </label>
      <SayAs id={id} text={text} />
      {reads && reads !== model && <p className={HINT} id={id('switched')}>{model.name} would read your [notes] out loud, so {reads.name} reads this one.</p>}
      {cost > 0 && (
        <p className={credits && cost > credits.left ? PROBLEM : HINT} id={id('cost')}>
          About {number(cost)} credits{credits && cost > credits.left ? `, more than the ${number(credits.left)} you have left.` : reads.sure ? ', at what your account has been paying.' : ' at the listed price. It can be less.'}
        </p>
      )}
    </>
  );
}

/** Names said another way than they are written. Kept on this device, for every video. */
function SayAs({ id, text }) {
  const { sayAs, set } = useElevenLabsStore();
  const [open, setOpen] = useState(false);
  const change = (i, patch) => set({ sayAs: sayAs.map((n, k) => (k === i ? { ...n, ...patch } : n)) });
  const used = sayAs.filter((n) => asSaid(text, [n]).spans.length);
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label="Names said another way">
      <div className="flex items-center justify-between gap-2">
        <span className={GROUP_LABEL}>Names</span>
        <button type="button" id={id('say-toggle')} className={TEXT_LINK} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Done' : 'Fix how a name is said'}</button>
      </div>
      {open && sayAs.map((n, i) => (
        // Rows have nothing of their own to be told apart by but their place.
        <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center" data-say-row={i}>
          <input type="text" className={INPUT} aria-label="Written" placeholder="Written: Siobhan" maxLength={40} value={n.word} onChange={(e) => change(i, { word: e.target.value })} />
          <input type="text" className={INPUT} aria-label="Said like" placeholder="Said like: shi-vawn" maxLength={60} value={n.say} onChange={(e) => change(i, { say: e.target.value })} />
          <button type="button" className={`${SMALL_BTN} !h-ctl px-3`} aria-label={`Remove ${n.word || 'this name'}`} onClick={() => set({ sayAs: sayAs.filter((_, k) => k !== i) })}>Remove</button>
        </div>
      ))}
      {open && sayAs.length < MAX_SAY_AS && <button type="button" id={id('say-add')} className={SMALL_BTN} onClick={() => set({ sayAs: [...sayAs, { word: '', say: '' }] })}>Add a name</button>}
      {open && <p className={HINT}>Spell it the way it sounds. Your captions keep the real spelling.</p>}
      {!open && used.length > 0 && <p className={HINT} id={id('say-used')}>{used.map((n) => `“${n.word}” is said “${n.say}”`).join(', ')}.</p>}
    </div>
  );
}

/** What was typed is kept while the panel closes and opens again. */
const drafts = { voice: '', sfx: '', music: '' };

function Make({ id, only, onUse }) {
  const store = useElevenLabsStore();
  const [picked, setPicked] = useState(only || 'voice');
  const [texts, setTexts] = useState(() => ({ ...drafts }));
  const [seconds, setSeconds] = useState({ sfx: '', music: 30 });
  const [singing, setSinging] = useState(false);
  const [job, setJob] = useState(null); // { kind, started }
  const [, tick] = useState(0);
  const [problem, setProblem] = useState(null);
  const [done, setDone] = useState(null);
  const controller = useRef(null);
  const boxRef = useRef(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!job) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [job]);

  const kind = job?.kind || picked;
  const text = texts[kind];
  const chosen = store.models.find((m) => m.id === store.modelId);
  const model = modelFor(text, chosen, store.models);
  const limit = kind === 'voice' && model ? model.limit : LIMITS[kind].chars;
  const write = (value) => { drafts[kind] = value; setTexts({ ...drafts }); setProblem(null); };

  /** Puts "[whispers]" where the writing stopped. */
  const addNote = (note) => {
    const box = boxRef.current;
    const at = box?.selectionStart ?? text.length;
    const before = text.slice(0, at); const after = text.slice(box?.selectionEnd ?? at);
    const start = `${before}${before && !/\s$/.test(before) ? ' ' : ''}[${note}] `;
    // At once, so what is typed next lands after it.
    flushSync(() => write(start + after.replace(/^ /, '')));
    box?.focus(); box?.setSelectionRange(start.length, start.length);
  };

  const voiceProblem = () => {
    if (!store.voiceId) return 'Your ElevenLabs account has no voices yet. Add one there, then connect again.';
    if (chosen && !model) return 'None of your voice models can follow notes in [brackets]: they would be read out loud. Take the notes out.';
    return null;
  };
  const go = async () => {
    const wrong = textProblem(kind, kind === 'voice' ? asSaid(text, store.sayAs).text : text, limit) || (kind === 'voice' ? voiceProblem() : null);
    setProblem(wrong); setDone(null);
    if (wrong) return;
    controller.current = new AbortController();
    setJob({ kind, started: Date.now() });
    try {
      const { item, spent } = await makeWithElevenLabs(kind, { text, voiceId: store.voiceId, modelId: model?.id, speed: store.speed, steady: store.steady, seconds: seconds[kind], singing }, { signal: controller.current.signal });
      let where;
      if (kind === 'sfx') {
        const { soundId, ...fit } = await madeSoundToPlace(item);
        // The library places it where it was opened for. Closed meanwhile: it is in Media.
        if (onUse) { if (alive.current) onUse(soundId, fit); return; }
        where = addSoundEvent(soundId, undefined, fit)?.startTime;
        selectClip(null);
      } else {
        const track = await placeMadeTrack(item, kind);
        where = track.startTime;
        const over = track.startTime + (item.duration || 0) - getTimelineDuration();
        if (over > 0.3) setProblem(`It runs ${over.toFixed(1)} seconds past the end of your video, where it is cut off.`);
      }
      const at = Number(where) || 0;
      setDone(`On your video at ${Math.floor(at / 60)}:${String(Math.floor(at % 60)).padStart(2, '0')}, and in Media.${spent ? ` It used about ${number(spent)} credits.` : ''}`);
    } catch (err) {
      if (err.aborted) setDone('Stopped. ElevenLabs may still have used the credits.');
      else setProblem(err.message);
    } finally {
      setJob(null);
    }
  };

  return (
    <form className="flex flex-col gap-3" id={id('make')} noValidate onSubmit={(e) => { e.preventDefault(); if (!job) go(); }}>
      {!only && <Choice idPrefix={id('kind')} label="What to make" columns={3} value={kind} options={KINDS} onChoose={(k) => { if (!job) { setPicked(k); setProblem(null); setDone(null); } }} />}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id('text')} className={GROUP_LABEL}>{WORDS[kind].ask}</label>
        <textarea ref={boxRef} id={id('text')} className={`${TEXTAREA} font-sans`} rows={kind === 'voice' ? 4 : 2} value={text} placeholder={WORDS[kind].example} disabled={!!job}
          aria-invalid={problem ? 'true' : 'false'} aria-describedby={problem ? id('problem') : undefined}
          onChange={(e) => write(e.target.value)} />
        {kind === 'voice' && (
          <>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tell the voice how to say it" id={id('notes')}>
              {VOICE_NOTES.map((note) => (
                <button key={note} type="button" data-voice-note={note} disabled={!!job} className={`${SMALL_BTN} px-2.5`} onClick={() => addNote(note)}>{note}</button>
              ))}
            </div>
            <p className={HINT}>Tap one to tell the voice how to say what comes next, or write your own in [brackets]. One or two words work best.</p>
          </>
        )}
      </div>
      {kind === 'voice' ? <VoiceSettings id={id} text={text} /> : (
        <label className="flex flex-col gap-1.5">
          <span className={GROUP_LABEL}>Length</span>
          <select id={id('seconds')} className={SELECT} value={seconds[kind]} onChange={(e) => setSeconds({ ...seconds, [kind]: e.target.value === '' ? '' : Number(e.target.value) })}>
            {LENGTHS[kind].map(([value, label]) => <option key={label} value={value}>{label}</option>)}
          </select>
        </label>
      )}
      {kind === 'music' && (
        <label className="flex items-center gap-2 text-[12px] text-[var(--text-primary)] cursor-pointer min-h-8">
          <input type="checkbox" id={id('singing')} checked={singing} onChange={(e) => setSinging(e.target.checked)} />
          <span>It may have singing</span>
        </label>
      )}
      {problem && <Problem id={id('problem')}>{problem}</Problem>}
      {/* Keyed apart: as one element, the press on Stop would also submit the form, and pay for another. */}
      {job
        ? <button key="stop" type="button" id={id('stop')} className={SECONDARY_BTN} onClick={() => controller.current?.abort()}>Stop</button>
        : <button key="go" type="submit" id={id('go')} className={PRIMARY_BTN}>{WORDS[kind].go}</button>}
      <p role="status" className={HINT} id={id('status')}>
        {job ? `${WORDS[kind].busy}… ${Math.floor((Date.now() - job.started) / 1000)} s` : done || (only ? 'It goes where you opened this panel for.' : 'It goes in at the playhead.')}
      </p>
      <div className="flex items-center justify-between gap-2">
        <span className={HINT} id={id('credits')}>{store.credits ? `${number(store.credits.left)} credits left` : 'Connected'}</span>
        <button type="button" id={id('disconnect')} className={TEXT_LINK} disabled={!!job} onClick={disconnectElevenLabs}>Disconnect</button>
      </div>
      {store.credits?.free && <p className={HINT}>You are on ElevenLabs’ free plan. Check its rules before you use this in paid work.</p>}
    </form>
  );
}

export function ElevenLabsCard({ only = null, onUse = null }) {
  const connected = useElevenLabsStore((s) => s.connected);
  const id = (x) => `eleven-${only ? 'lib-' : ''}${x}`;
  const inside = connected ? <Make id={id} only={only} onUse={onUse} /> : <Connect id={id} />;
  if (only) return <div className="flex-1 min-h-0 overflow-y-auto p-3">{inside}</div>;
  return (
    <div className={CARD} id="eleven-card">
      <span className={SECTION_TITLE}>Make it with ElevenLabs</span>
      {inside}
    </div>
  );
}
