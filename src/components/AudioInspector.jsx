/**
 * Audio Inspector — the panel behind the bottom toolbar's "Audio" tool.
 *
 * The timeline lanes are for DIRECT MANIPULATION (place, drag, trim, delete);
 * this panel is for everything that needs a value rather than a gesture —
 * volume, fades, which sound, which sounds a kind of moment maps to, and the
 * Auto Sound Effects switch. Selecting a clip on the timeline highlights it
 * here and vice versa, because both surfaces read the same
 * `selectedAudioClipId`; they are two views of one state, not two features.
 *
 * Written as an ordinary React component reading useAudioStore directly
 * (unlike SidebarInspector.jsx, which wraps pre-existing imperative DOM
 * wiring): there is no legacy implementation here to preserve, and every
 * control is a plain value edit with no drag loop or canvas measurement
 * involved — exactly the case where controlled React state is the simpler
 * choice rather than the riskier one.
 */
import { useEffect, useRef, useState } from 'react';
import { useAudioStore } from '../store/audioStore.js';
import { useEditorStore } from '../store/editorStore.js';
import * as audio from '../js/components/audioTimeline.js';
import { previewSound, previewAudioTrack } from '../js/components/audioEngine.js';
import { promptForAudioFile } from '../js/components/audioImport.js';
import { listSoundSections, getSoundDefinition, isUserSoundId, userSoundId } from '../../shared/soundRegistry.js';
import {
  listSoundProfiles,
  SEMANTIC_EVENT_TYPES,
  SEMANTIC_EVENT_LABELS,
  findMomentForSoundKey,
  resolveSoundMapping
} from '../../shared/soundProfiles.js';
import { getAudioTrackDuration } from '../../shared/audioTimeline.js';
import { ToggleSwitch } from './ToggleSwitch.jsx';
import { RhythmCard } from './RhythmCard.jsx';
import { BeatToolsCard } from './BeatToolsCard.jsx';
import { seekSource } from '../js/timelineClock.js';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { startRecording, useRecordStore } from '../js/components/recordVoice.js';
import { isVoiceTrack, setAutoDuck } from '../js/components/autoDuck.js';
import { hasVolumeKeyframes, volumeAt } from '../../shared/audioKeyframes.js';
import { Icon } from './Icon.jsx';
import * as videoSound from '../js/components/videoSound.js';
import { VIDEO_SOUND_MAX_FADE } from '../../shared/videoSound.js';
import { GestureSlider, PRIMARY_BTN, SECONDARY_BTN, ICON_BTN, SELECT_INLINE, Choice } from './LayerInspectorControls.jsx';
import { useWorkspaceStore } from '../store/workspaceStore.js';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs.jsx';
import { SOUND_SOURCES, soundSourceOf, kindWording } from '../../shared/soundSource.js';
import { useSoundPicking, retrySoundPicks } from '../js/components/autoFreeSounds.js';
import { useSoundSourceDefault } from '../store/soundSourceDefaultStore.js';
import { freeSoundsInMedia, freeSoundName, putFreeSoundOn } from '../js/components/freeSounds.js';
import { baseSoundOf } from '../js/components/autoSoundSource.js';
import { ToneCard } from './ToneCard.jsx';
import { DreamFlashbackCard } from './DreamFlashbackCard.jsx';
import { ElevenLabsCard } from './ElevenLabsCard.jsx';
import { VoiceCard, VoiceLooks } from './VoiceCard.jsx';
import { trackVoiceStatus } from '../js/components/voice.js';
import { useVoiceStore } from '../store/voiceStore.js';

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/**
 * THE SELECTED PART of the video's sound (V2.9.25, its lane under the video
 * strip): its own level (keyframed with ◆ like any audio clip), fades, and
 * whether it is heard at all. Silencing never moves the voice.
 */
function VideoSoundPart({ partId }) {
  // Re-read on every change of the parts (the store re-renders this card).
  useAudioStore((st) => st.videoSoundClips);
  const time = usePlayheadTime(!partId);
  const part = (partId && videoSound.getVideoSoundClip(partId)) || videoSound.getVideoSoundClipAt(time);
  if (!part) return null;
  const pick = () => { if (part.id !== partId) videoSound.selectVideoSound(part.id); };
  const write = (fields, opts) => videoSound.updateVideoSoundClip(part.id, fields, opts);
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--border-color)] pt-3" id="video-sound-part" onPointerDownCapture={pick}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-[var(--text-primary)]">This part · {clock(part.start)}–{clock(part.end)}</span>
        <button
          type="button" id="video-sound-part-mute" aria-pressed={part.muted}
          className={`${SECONDARY_BTN} px-3`}
          onClick={() => videoSound.toggleVideoSoundMuted(part.id)}
        >{part.muted ? 'Bring sound back' : 'Silence this part'}</button>
      </div>
      {!part.muted && (
        <>
          <div className="flex items-center gap-2" id="video-sound-part-volume">
            <VolumeSlider clip={part} start={part.start} get={videoSound.getVideoSoundClip} update={videoSound.updateVideoSoundClip} />
          </div>
          <GestureSlider id="video-sound-fade-in" label="Fade in" value={part.fadeIn} min={0} max={VIDEO_SOUND_MAX_FADE} step={0.1}
            format={(v) => `${v.toFixed(1)}s`} write={(fadeIn, o) => write({ fadeIn }, o)} />
          <GestureSlider id="video-sound-fade-out" label="Fade out" value={part.fadeOut} min={0} max={VIDEO_SOUND_MAX_FADE} step={0.1}
            format={(v) => `${v.toFixed(1)}s`} write={(fadeOut, o) => write({ fadeOut }, o)} />
          <ToneCard clip={part} start={part.start} update={videoSound.updateVideoSoundClip} idPrefix="video-sound" />
        </>
      )}
      <p className={HINT}>S splits this part at the playhead. The timeline's Keyframe button keyframes its level. Shift+Delete cuts this stretch out, picture and voice.</p>
    </div>
  );
}

/**
 * The library as <option>s, grouped by section and family. A flat list stopped
 * being usable at four hundred sounds; the groups are the same ones the sound
 * library panel shows, from the same registry function.
 */
function SoundOptions() {
  return listSoundSections().flatMap((section) => section.groups.map((group) => (
    <optgroup key={group.id} label={`${section.label} · ${group.label}`}>
      {group.sounds.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
    </optgroup>
  )));
}

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000';

const CARD = 'bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-md)] p-4 flex flex-col gap-3';
const SECTION_TITLE = 'text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]';
const HINT = 'text-[12px] text-[var(--text-muted)] m-0';
// --bg-input is the same colour as the card these sit on, which renders the
// track invisible — only the thumb would show. --border-color-hover keeps it
// subtle while still reading as a track.
const SLIDER = `appearance-none w-full h-1.5 rounded-[3px] bg-[var(--border-color-hover)] outline-none cursor-pointer
  [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full
  [&::-webkit-slider-thumb]:bg-[var(--accent-color)] [&::-webkit-slider-thumb]:cursor-pointer`;

function formatSeconds(t) {
  if (!Number.isFinite(t)) return '—';
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(2).padStart(5, '0');
  return `${m}:${s}`;
}

const PlayIcon = () => (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21" /></svg>
);
const TrashIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />
  </svg>
);
// "Apply to All": one source spreading out to several identical copies —
// distinct from the Trash/Play glyphs already used in these rows.
const ApplyAllIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="5" r="2.2" />
    <path d="M12 7.2V12M12 12L5 17M12 12l7 5" />
    <circle cx="5" cy="19" r="2.2" />
    <circle cx="19" cy="19" r="2.2" />
  </svg>
);

/**
 * A list row in its LANE's colour (style.css's --lane-sfx / --lane-audio), so
 * a sound effect here is the same sky blue as on the timeline and an audio
 * track the same green: a stripe down its side, a light tint, and the colour
 * as its outline when selected. Selected from the timeline, it scrolls into
 * view.
 */
// Written out in full — Tailwind only generates classes it can read whole.
const LANE_ROW = {
  sfx: {
    base: 'border-l-[var(--lane-sfx)] bg-[color-mix(in_srgb,var(--lane-sfx)_7%,var(--bg-input))]',
    selected: 'border-[var(--lane-sfx)] shadow-[0_0_0_1px_var(--lane-sfx)]'
  },
  audio: {
    base: 'border-l-[var(--lane-audio)] bg-[color-mix(in_srgb,var(--lane-audio)_7%,var(--bg-input))]',
    selected: 'border-[var(--lane-audio)] shadow-[0_0_0_1px_var(--lane-audio)]'
  }
};

function laneRowClass(lane, isSelected) {
  const c = LANE_ROW[lane];
  return `flex flex-col gap-2 p-2.5 pl-3 rounded-[var(--radius-sm)] border border-l-[3px] cursor-pointer ${c.base} ${isSelected ? c.selected : 'border-[var(--border-color)]'}`;
}

function useScrollIntoViewWhen(on) {
  const ref = useRef(null);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [on]);
  return ref;
}

/** One row of the Sound Effects list. */
/**
 * A clip's volume: label, slider, level (V2.9.0). Keyframed, it shows the
 * level AT THE PLAYHEAD and a change becomes a keyframe there
 * (audioTimeline.js). One Undo per drag: the clip as it was when the drag
 * began is put back before the result is recorded (the live writes keep no
 * history, so recording the last of them made Undo do nothing).
 */
function VolumeSlider({ clip, get, update, start = clip.startTime }) {
  const keyed = hasVolumeKeyframes(clip);
  const time = usePlayheadTime(keyed);
  const shown = keyed ? volumeAt(clip, time - start) : clip.volume;
  const startRef = useRef(null);
  const commit = () => {
    const start = startRef.current;
    startRef.current = null;
    const final = start && get(clip.id);
    if (!final) return;
    update(clip.id, start, { recordHistory: false });
    update(clip.id, final, { recordHistory: true });
  };
  return (
    <>
      <span className="text-[11px] font-semibold text-[var(--text-muted)] w-12 shrink-0">Volume</span>
      <input
        type="range" min="0" max="200" step="1" className={SLIDER} aria-label="Volume"
        value={Math.round(shown * 100)}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={() => { startRef.current = JSON.parse(JSON.stringify(get(clip.id))); }}
        onPointerUp={commit}
        onPointerCancel={commit}
        onChange={(e) => update(clip.id, { volume: Number(e.target.value) / 100 }, { recordHistory: !startRef.current })}
      />
      <span className="text-[11px] font-semibold text-[var(--text-secondary)] w-9 text-right shrink-0" title={keyed ? 'Keyframed: the level at the playhead' : undefined}>
        {keyed && <span className="text-[var(--accent-color)] inline-flex"><Icon name="keyframe" size={12} /></span>}{Math.round(shown * 100)}%
      </span>
    </>
  );
}

/** What placed an automatic effect that is not from what is said (V2.9.58). */
const AUTO_SOURCE_LABELS = { motion: 'Sounds with motion', list: 'List cards', 'cut-flash': 'Subject flash' };

function SoundEventRow({ event, isSelected, isPicked, onTogglePicked, onApplyVolume, pickedCount }) {
  const definition = getSoundDefinition(event.soundId);
  // The moment this clip came from, for the provenance line below. Looked up
  // by eventKey rather than copied onto the clip: the analysis is the durable
  // record (see audioStore.js) and `reason`/`intensity` are things it said,
  // not properties of the audio. A clip whose moment has since been
  // re-analysed away simply shows less.
  const moment = useAudioStore((s) =>
    (event.source === 'ai' && event.eventKey
      ? findMomentForSoundKey(s.semanticEvents, event.eventKey)
      : null) || null
  );
  const rowRef = useScrollIntoViewWhen(isSelected);
  const soundSource = useAudioStore((s) => soundSourceOf(s.soundSource));
  const fromFreeLibrary = isUserSoundId(event.soundId) && soundSource !== 'bhynd';
  // The free sounds already in Media (V2.9.58): any effect can switch to one.
  const library = useEditorStore((s) => s.mediaLibrary);
  const freeSounds = freeSoundsInMedia(library);
  const freeItem = (soundId) => freeSounds.find((i) => userSoundId(i.assetId) === soundId);
  const isFree = !!freeItem(event.soundId);
  // What "Try a free one" searches for: what the moment asked for, else the
  // BHYND sound this effect is (or stands in for), else its own name.
  const base = baseSoundOf(event);
  const freeQuery = (event.source === 'ai' && moment?.soundWanted) || (base ? kindWording(getSoundDefinition(base)) : '') || definition.label;
  const standsIn = event.basedOn && event.soundId !== event.basedOn && !event.userModified;
  const findFree = (e) => {
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('bhynd:find-free-sound', { detail: { clipId: event.id, query: freeQuery } }));
  };
  const chooseSound = (soundId) => {
    const item = freeItem(soundId);
    if (!item) return audio.setSoundEventSound(event.id, soundId);
    putFreeSoundOn(event.id, item).catch((err) => window.dispatchEvent(new CustomEvent('bhynd:toast', { detail: err.message })));
  };
  return (
    <div
      ref={rowRef}
      data-sfx-row={event.id}
      className={`${laneRowClass('sfx', isSelected)} ${event.enabled ? '' : 'opacity-50'}`}
      onClick={() => audio.selectClip(event.id)}
    >
      <div className="flex items-center gap-2">
        {/* Picks this effect out for a bulk change. Separate from SELECTION,
            which is "the clip I am looking at" and is shared with the
            timeline — one is a cursor, the other is a basket, and conflating
            them would mean scrubbing to a clip silently changed what a bulk
            apply would hit. */}
        <input
          type="checkbox"
          className="shrink-0 w-3.5 h-3.5 accent-[var(--lane-sfx)] cursor-pointer"
          checked={isPicked}
          data-sfx-pick={event.id}
          title="Include this effect when applying a change to several"
          onClick={(e) => e.stopPropagation()}
          onChange={() => onTogglePicked(event.id)}
        />
        <button
          type="button" className={ICON_BTN} title={`Preview ${definition.label}`}
          onClick={(e) => { e.stopPropagation(); previewSound(event.soundId, event.volume); }}
        ><PlayIcon /></button>

        {/* Changing which sound an effect plays — one of the user-control
            requirements an automatically-placed effect must not remove. On a
            line of its own (V2.9.28): beside the time, switch and bin it was
            squeezed to ~38px, too narrow to read any name. */}
        <select
          className={`${SELECT_INLINE} flex-1 min-w-0`}
          aria-label="Sound"
          value={event.soundId}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => chooseSound(e.target.value)}
        >
          {/* One of your own sounds (V2.9.28): listed first, by its own name. */}
          {isUserSoundId(event.soundId) && !isFree && <option value={event.soundId}>{getSoundDefinition(event.soundId).label} (yours)</option>}
          {/* The free sounds in Media (V2.9.58), before BHYND's. */}
          {freeSounds.length > 0 && (
            <optgroup label="Free sounds">
              {freeSounds.map((i) => <option key={i.assetId} value={userSoundId(i.assetId)}>{freeSoundName(i)}</option>)}
            </optgroup>
          )}
          <SoundOptions />
        </select>
      </div>

      <div className="flex items-center gap-2">
        <span className="text-[11px] font-semibold text-[var(--text-muted)] shrink-0">Starts at</span>
        <input
          type="number" step="0.01" min="0"
          className={`${SELECT_INLINE} w-[72px] text-right`}
          value={event.startTime.toFixed(2)}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            const value = parseFloat(e.target.value);
            if (Number.isFinite(value)) audio.moveSoundEvent(event.id, value);
          }}
          title="Start time (seconds)"
        />
        <span className="flex-1" />

        <ToggleSwitch
          id={`sfx-enabled-${event.id}`}
          defaultChecked={event.enabled}
          title={event.enabled ? 'Disable this effect' : 'Enable this effect'}
          onChange={(e) => audio.setSoundEventEnabled(event.id, e.target.checked)}
        />

        <button
          type="button" className={ICON_BTN} title="Delete this effect"
          onClick={(e) => { e.stopPropagation(); audio.removeSoundEvent(event.id); }}
        ><TrashIcon /></button>
      </div>

      <div className="flex items-center gap-2">
        <VolumeSlider clip={event} get={audio.getSoundEvent} update={audio.updateSoundEvent} />
        {/* Applies THIS volume to the ticked effects, or to every other one
            when nothing is ticked. Same button, same gesture — the tick boxes
            only narrow it, so the original one-press "apply to all" is
            unchanged for anyone not using them. */}
        <button
          type="button" className={ICON_BTN} data-sfx-apply={event.id}
          title={pickedCount > 0
            ? `Apply this volume to the ${pickedCount} selected effect${pickedCount === 1 ? '' : 's'}`
            : 'Apply this volume to all Sound Effects'}
          onClick={(e) => { e.stopPropagation(); onApplyVolume(event.id); }}
        ><ApplyAllIcon /></button>
      </div>

      {isSelected && <ToneCard clip={event} start={event.startTime} update={audio.updateSoundEvent} idPrefix="sfx" />}

      {/* Provenance, shown only when there is something to say: which spoken
          moment this effect came from. An automatically-placed effect the user
          has edited still shows it — it is information about where the effect
          came from, not a claim about who owns it now. */}
      {event.source === 'ai' && event.eventType && (
        <span className="text-[11px] text-[var(--text-muted)]">
          Auto · {SEMANTIC_EVENT_LABELS[event.eventType] || event.eventType}
          {moment?.reason ? ` · ${moment.reason.replace(/_/g, ' ')}` : ''}
          {Number.isFinite(moment?.intensity) ? ` · ${Math.round(moment.intensity * 100)}%` : ''}
        </span>
      )}
      {/* What the analysis wanted to hear here (V2.9.56), and the free library
          searched for it — the way out when nothing in BHYND is that sound. */}
      {event.source === 'ai' && !event.userModified && moment?.soundWanted && (
        <span className="text-[11px] text-[var(--text-muted)]">
          {fromFreeLibrary ? `A free recording, chosen for “${moment.soundWanted}”. `
            : moment.nothingFits && soundSource === 'bhynd' ? `BHYND has nothing like “${moment.soundWanted}”. ` : `Chosen for “${moment.soundWanted}”. `}
          <button
            type="button" data-sfx-find-free={event.id}
            className="p-0 border-0 bg-transparent text-[11px] font-semibold text-[var(--accent-color)] underline cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              window.dispatchEvent(new CustomEvent('bhynd:find-free-sound', { detail: { clipId: event.id, query: moment.soundWanted } }));
            }}
          >{fromFreeLibrary ? 'Try another free one' : moment.nothingFits && soundSource === 'bhynd' ? 'Find a free one' : 'Try a free one'}</button>
        </span>
      )}
      {/* Every other effect (V2.9.58): where it came from, and the same way to
          a free recording, whatever placed it. */}
      {!(event.source === 'ai' && !event.userModified && moment?.soundWanted) && (
        <span className="text-[12px] text-[var(--text-muted)]" data-sfx-origin={event.id}>
          {AUTO_SOURCE_LABELS[event.source] ? `Auto · ${AUTO_SOURCE_LABELS[event.source]}. ` : ''}
          {standsIn && base ? `A free recording, in place of BHYND's “${getSoundDefinition(base).label}”. ` : ''}
          <button
            type="button" data-sfx-find-free={event.id}
            className="p-0 border-0 bg-transparent text-[12px] font-semibold text-[var(--accent-color)] underline cursor-pointer"
            onClick={findFree}
          >{isFree || standsIn ? 'Try another free one' : 'Try a free one'}</button>
        </span>
      )}
    </div>
  );
}

/**
 * Where the automatic sounds come from (V2.9.57, shared/soundSource.js), and
 * how the free library's choosing is going.
 */
function SoundSourceChoice({ source }) {
  const picking = useSoundPicking();
  const hint = SOUND_SOURCES.find((s) => s.id === source)?.hint;
  const mine = source !== 'bhynd' && picking.source === source;
  // This device's choice for new projects (V2.9.58).
  const startsWith = useSoundSourceDefault((s) => soundSourceOf(s.source));
  const setStartsWith = useSoundSourceDefault((s) => s.setSource);
  const labelOf = (id) => SOUND_SOURCES.find((s) => s.id === id)?.label || id;
  return (
    <div className={CARD} id="auto-sound-source">
      <span className={SECTION_TITLE} id="auto-sound-source-label">Sounds from</span>
      <p className={HINT}>Where every sound BHYND adds for you comes from: from what is said, caption templates, edit styles, list cards and flashes. You can still change any one of them below.</p>
      <Tabs value={source} onValueChange={audio.setSoundSource}>
        <TabsList className="grid-cols-3" aria-labelledby="auto-sound-source-label">
          {SOUND_SOURCES.map((s) => <TabsTrigger key={s.id} value={s.id} id={`auto-sound-source-${s.id}`}>{s.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <span className="text-[12px] text-[var(--text-muted)]">{hint}</span>
      {startsWith === source
        ? <span className="text-[12px] text-[var(--text-muted)]" id="auto-sound-source-default">New projects start with this too.</span>
        : (
          <span className="text-[12px] text-[var(--text-muted)]" id="auto-sound-source-default">
            New projects start with {labelOf(startsWith)}.{' '}
            <button
              type="button" id="auto-sound-source-make-default" onClick={() => setStartsWith(source)}
              className="p-0 border-0 bg-transparent text-[12px] font-semibold text-[var(--accent-color)] underline cursor-pointer"
            >Use {labelOf(source)} for new projects</button>
          </span>
        )}
      {mine && picking.state === 'working' && (
        <span className="text-[12px] text-[var(--text-secondary)] flex items-center gap-1.5" role="status" id="auto-sound-source-progress">
          <Icon name="loading" size={12} className="animate-spin" />
          {picking.done > 0 ? `Getting free sounds… ${picking.done} of ${picking.total}` : 'Finding free sounds for each moment…'}
        </span>
      )}
      {mine && picking.state === 'error' && (
        <span className="text-[12px] text-[var(--text-primary)]" role="alert" id="auto-sound-source-problem">
          {picking.message}{' '}
          <button
            type="button" id="auto-sound-source-retry" onClick={retrySoundPicks}
            className="p-0 border-0 bg-transparent text-[12px] font-semibold text-[var(--accent-color)] underline cursor-pointer"
          >Try again</button>
        </span>
      )}
    </div>
  );
}

/** One row of the Audio Tracks list. */
function AudioTrackRow({ track, isSelected }) {
  const duration = getAudioTrackDuration(track);
  const voiceStatus = useVoiceStore((s) => trackVoiceStatus(s.tracks, track));
  const rowRef = useScrollIntoViewWhen(isSelected);
  return (
    <div
      ref={rowRef}
      data-audio-row={track.id}
      className={`${laneRowClass('audio', isSelected)} ${track.enabled ? '' : 'opacity-50'}`}
      onClick={() => audio.selectClip(track.id)}
    >
      <div className="flex items-center gap-2">
        <button
          type="button" className={ICON_BTN} title="Preview this track"
          onClick={(e) => { e.stopPropagation(); previewAudioTrack(track); }}
        ><PlayIcon /></button>
        <span className="flex-1 min-w-0 truncate text-[12px] font-semibold text-[var(--text-primary)]" title={track.name}>
          {track.name}
        </span>
        <ToggleSwitch
          id={`track-enabled-${track.id}`}
          defaultChecked={track.enabled}
          title={track.enabled ? 'Mute this track' : 'Unmute this track'}
          onChange={(e) => audio.setAudioTrackEnabled(track.id, e.target.checked)}
        />
        <button
          type="button" className={ICON_BTN} title="Remove this track"
          onClick={(e) => { e.stopPropagation(); audio.removeAudioTrack(track.id); }}
        ><TrashIcon /></button>
      </div>

      <div className="flex items-center gap-2">
        <VolumeSlider clip={track} get={audio.getAudioTrack} update={audio.updateAudioTrack} />
        <button
          type="button" className={ICON_BTN} title="Apply this volume to all Audio/Music tracks"
          onClick={(e) => { e.stopPropagation(); audio.applyAudioTrackVolumeToAll(track.id); }}
        ><ApplyAllIcon /></button>
      </div>

      {/* For a voice recorded on its own (V2.9.128), as for the video's. */}
      {isSelected && (
        <div className="flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">If this is a voice{voiceStatus === 'working' ? ': working on it…' : voiceStatus === 'failed' ? ': it could not be improved just now' : ''}</span>
          <VoiceLooks idPrefix="track-voice" value={track.voice} onChoose={(look) => audio.updateAudioTrack(track.id, { voice: look })}
            alone={track.voiceAlone} onAlone={(voiceAlone) => audio.updateAudioTrack(track.id, { voiceAlone })} />
        </div>
      )}
      {isSelected && <ToneCard clip={track} start={track.startTime} update={audio.updateAudioTrack} idPrefix="track" />}

      {/* Numeric trim, alongside the timeline's own drag handles. Typing an
          exact in/out point is the thing a drag genuinely cannot do. */}
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: 'Start', value: track.startTime, apply: (v) => audio.moveAudioTrack(track.id, v), title: 'Where the clip begins on the timeline' },
          { label: 'Trim in', value: track.trimStart, apply: (v) => audio.updateAudioTrack(track.id, { trimStart: v }), title: 'How far into the file playback begins' },
          {
            label: 'Trim out',
            value: track.trimEnd ?? track.sourceDuration ?? 0,
            apply: (v) => audio.updateAudioTrack(track.id, { trimEnd: v }),
            title: 'Where in the file playback stops'
          }
        ].map((field) => (
          <label key={field.label} className="flex flex-col gap-1" title={field.title}>
            <span className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--text-muted)]">{field.label}</span>
            <input
              type="number" step="0.01" min="0" className={`${SELECT_INLINE} w-full`}
              value={Number(field.value ?? 0).toFixed(2)}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const value = parseFloat(e.target.value);
                if (Number.isFinite(value)) field.apply(value);
              }}
            />
          </label>
        ))}
      </div>

      <span className="text-[11px] text-[var(--text-muted)]">
        {formatSeconds(track.startTime)} → {duration != null ? formatSeconds(track.startTime + duration) : '—'}
      </span>
    </div>
  );
}

/**
 * How loud the exported file plays (V2.9.73): as mixed, or levelled to the
 * loudness the social apps play at. The same remembered choice the Export
 * dialog shows (a 1080p video exports without that dialog, so it is set here).
 */
function ExportLoudnessCard() {
  const loudness = useWorkspaceStore((s) => s.exportLoudness);
  const setLoudness = useWorkspaceStore((s) => s.setExportLoudness);
  return (
    <div className={CARD} id="export-loudness-card">
      <span className={SECTION_TITLE}>Export loudness</span>
      <Choice idPrefix="export-loudness" label="Loudness" columns={2} value={loudness}
        options={[{ value: 'off', label: 'As mixed' }, { value: 'social', label: 'Social media level' }]}
        onChoose={setLoudness} />
      <p className={HINT}>
        {loudness === 'social'
          ? 'The exported file is evened out to the loudness TikTok, Instagram and YouTube play at, so it is not quieter than the next video. Your mix stays the same here.'
          : 'The exported file keeps exactly the levels you set. Pick Social media level to even it out to the loudness the apps play at.'}
      </p>
    </div>
  );
}

/** Talk over the video, from the playhead (V2.9.139, src/js/components/recordVoice.js). */
function RecordCard() {
  const busy = useRecordStore((s) => !['idle', 'done', 'error'].includes(s.status));
  return (
    <div className={CARD} id="record-voice-card">
      <span className={SECTION_TITLE}>Record your voice</span>
      <p className={HINT}>Your video plays, silent, from where the playhead is while you talk. It lands on the Audio lane in the same place.</p>
      <button type="button" id="record-voice" disabled={busy} className={`${PRIMARY_BTN} w-full inline-flex items-center justify-center gap-2`} onClick={() => startRecording()}>
        <Icon name="mic" size={16} />Record
      </button>
    </div>
  );
}

/** Music under talk (V2.9.139, shared/ducking.js): one switch, and how much. */
function DuckCard({ hasMusic, hasTalk }) {
  const amount = useAudioStore((s) => s.autoDuck);
  return (
    <div className={CARD} id="auto-duck-card">
      <div className="flex items-center justify-between">
        <span className={SECTION_TITLE}>Lower the music when someone talks</span>
        <ToggleSwitch id="auto-duck" defaultChecked={!!amount} title="Lower the music when someone talks" onChange={(e) => setAutoDuck(e.target.checked ? 'normal' : null)} />
      </div>
      {amount && (
        <Choice idPrefix="auto-duck" label="How much" columns={3} value={amount} onChoose={setAutoDuck}
          options={[{ value: 'little', label: 'A little' }, { value: 'normal', label: 'Normal' }, { value: 'lots', label: 'A lot' }]} />
      )}
      <p className={HINT}>
        {!amount ? 'The music stays at the level you set.'
          : !hasMusic ? 'Add music and it drops under the talking by itself, then comes back up.'
            : !hasTalk ? 'It listens for the words in your captions, or a voice on the Audio lane. Make your captions and the music will follow them.'
              : 'It drops under every word and comes back up in the pauses. Cut or move anything and it follows.'}
      </p>
    </div>
  );
}

export function AudioInspector({ onNotify }) {
  const soundEvents = useAudioStore((s) => s.soundEvents);
  const audioTracks = useAudioStore((s) => s.audioTracks);
  const autoSoundEffects = useAudioStore((s) => s.autoSoundEffects);
  const sfxSensitivity = useAudioStore((s) => s.sfxSensitivity);
  const soundProfileId = useAudioStore((s) => s.soundProfileId);
  const soundSource = useAudioStore((s) => soundSourceOf(s.soundSource));
  const soundEventMapping = useAudioStore((s) => s.soundEventMapping);
  const semanticEvents = useAudioStore((s) => s.semanticEvents);
  const visualSuggestions = useAudioStore((s) => s.visualSuggestions);
  const selectedId = useAudioStore((s) => s.selectedAudioClipId);
  const videoVolume = useAudioStore((s) => s.videoVolume);
  const videoMuted = useAudioStore((s) => s.videoMuted);
  const selectedVideoSoundId = useAudioStore((s) => s.selectedVideoSoundId);
  const words = useEditorStore((s) => s.words);

  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // Which effects a bulk change should reach. Component state, not appState:
  // a basket is a thing you are doing right now, not part of the project, so
  // it must not land in undo history or the export payload.
  const [pickedIds, setPickedIds] = useState(() => new Set());
  const togglePicked = (id) => setPickedIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  // Ticked effects narrow the copy; nothing ticked keeps the original
  // "apply to every other effect" behaviour. The source is never included in
  // its own target list — it already has the value.
  const applyVolumeFrom = (sourceId) => {
    const targets = pickedIds.size > 0 ? [...pickedIds].filter((id) => id !== sourceId) : null;
    audio.applySoundEventVolumeToAll(sourceId, targets);
  };
  const mapping = resolveSoundMapping(soundProfileId, soundEventMapping);

  /**
   * Re-runs the transcript analysis on demand — the same single pass the
   * upload pipeline runs, so a project whose analysis never ran (or failed)
   * can get automatic effects without re-uploading the video.
   */
  const analyzeTranscript = async () => {
    if (!words?.length) {
      onNotify?.('Upload a video first — the analysis reads the transcript.');
      return;
    }
    setIsAnalyzing(true);
    try {
      const response = await fetch(`${API_BASE_URL}/api/upload/analyze-content`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ words })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data?.message || `HTTP ${response.status}`);

      // A failed analysis must not be applied: an empty event list would be
      // read as "this video has no moments" and would clear the automatic
      // effects the LAST successful analysis placed.
      if (data.analysisError) {
        onNotify?.(data.analysisError.message);
        return;
      }
      const placed = audio.applySemanticEvents(data.contentEvents || []);
      const found = data.contentEvents?.length || 0;
      onNotify?.(!found
        ? 'No sound-worthy moments found in this transcript.'
        : autoSoundEffects && soundSource === 'free'
          ? `Found ${found} moment${found === 1 ? '' : 's'}. Finding free sounds for them…`
          : `Found ${found} moment${found === 1 ? '' : 's'} — placed ${placed.length} sound effect${placed.length === 1 ? '' : 's'}.`);
    } catch (err) {
      console.error('[AudioInspector] Content analysis failed:', err);
      onNotify?.(`Transcript analysis failed: ${err.message}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* The video's own voice made better, and a separate mic recording (V2.9.128). */}
      <VoiceCard onNotify={onNotify} />
      <RecordCard />
      <DuckCard hasMusic={audioTracks.some((t) => !isVoiceTrack(t))} hasTalk={!!words?.length || audioTracks.some(isVoiceTrack)} />
      {/* A voice, a sound or music from plain words (V2.9.88). */}
      <ElevenLabsCard />
      {/* The rhythm the beats on the timeline come from (V1.6). */}
      <RhythmCard />
      {/* One-click edits on those beats (V2.9.67). */}
      <BeatToolsCard />
      {/* --- The video's own soundtrack ---
          First, because it is the level every other clip is balanced against.
          Same 0-200% control as a sound effect or an imported track, so
          "volume" means one thing everywhere in the editor. */}
      <div className={CARD}>
        <div className="flex items-center justify-between">
          <span className={SECTION_TITLE}>Video sound</span>
          <ToggleSwitch
            id="video-audio-muted"
            defaultChecked={!videoMuted}
            title={videoMuted ? 'Unmute the video' : 'Mute the video'}
            onChange={(e) => audio.setVideoMuted(!e.target.checked)}
          />
        </div>
        <p className={HINT}>Your video's own sound, on its own lane under the video. Its volume is the part under the playhead (or the part you picked on the lane) — keyframe it and every change becomes a keyframe where the playhead is.</p>
        {/* ONE volume (V2.9.24): the part's, keyframeable. The old whole-video
            level only shows where a project already changed it, so it can be put back. */}
        {Math.abs(videoVolume - 1) > 1e-3 && (
          <div className="flex items-center gap-2" id="video-volume-legacy">
            <span className="text-[11px] font-semibold text-[var(--text-muted)] w-12 shrink-0">Whole</span>
            <input
              type="range" min="0" max="200" step="1" className={SLIDER}
              disabled={videoMuted} aria-label="Whole video level"
              value={Math.round(videoVolume * 100)}
              onChange={(e) => audio.setVideoVolume(Number(e.target.value) / 100, { recordHistory: false })}
              onPointerUp={(e) => audio.setVideoVolume(Number(e.target.value) / 100)}
            />
            <span className="text-[11px] font-semibold text-[var(--text-secondary)] w-9 text-right shrink-0">{Math.round(videoVolume * 100)}%</span>
          </div>
        )}
        <VideoSoundPart partId={selectedVideoSoundId} />
      </div>

      <ExportLoudnessCard />

      {/* Picture and sound together (V2.9.61). */}
      <DreamFlashbackCard idPrefix="audio" onNotify={onNotify} />

      {/* --- Where every automatic sound comes from (V2.9.58: its own card,
          as it reaches templates, lists and flashes too) --- */}
      <SoundSourceChoice source={soundSource} />

      {/* --- Automatic sound effects --- */}
      <div className={CARD}>
        <div className="flex items-center justify-between">
          <span className={SECTION_TITLE}>Auto Sound Effects</span>
          <ToggleSwitch
            id="auto-sound-effects"
            defaultChecked={autoSoundEffects}
            title="Place sound effects automatically from the transcript"
            onChange={(e) => audio.setAutoSoundEffects(e.target.checked)}
          />
        </div>
        <p className={HINT}>
          Reads the transcript — never the video — for moments worth marking: list items,
          reveals, hooks, payoffs. It places an effect at only the strongest of them.
          Turning this off keeps the analysis; it only stops effects being placed for you.
        </p>

        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">Sound profile</span>
          <select className={`${SELECT_INLINE} w-full`} value={soundProfileId} onChange={(e) => audio.setSoundProfile(e.target.value)}>
            {listSoundProfiles().map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>


        {/* How much emphasis. This moves a confidence THRESHOLD, not a count —
            which is why even "More" stays sparse, and why the slider can
            re-judge the whole video from the stored analysis with no second
            model call. List beats are unaffected by it on purpose: they are
            structure, and a list with half its items marked is worse than
            either extreme. */}
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            How much emphasis
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[var(--text-muted)] shrink-0">Rare</span>
            <input
              id="sfx-sensitivity"
              type="range" min="0" max="100" step="5" className={SLIDER}
              value={Math.round(sfxSensitivity * 100)}
              onChange={(e) => audio.setSfxSensitivity(Number(e.target.value) / 100, { recordHistory: false })}
              onPointerUp={(e) => audio.setSfxSensitivity(Number(e.target.value) / 100)}
            />
            <span className="text-[11px] text-[var(--text-muted)] shrink-0">More</span>
          </div>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={PRIMARY_BTN} disabled={isAnalyzing} onClick={analyzeTranscript}>
            {isAnalyzing ? 'Analyzing…' : 'Analyze transcript'}
          </button>
          <button
            type="button" className={SECONDARY_BTN}
            disabled={!semanticEvents.length}
            onClick={() => {
              const placed = audio.regenerateAutoSoundEffects();
              onNotify?.(`Re-placed ${placed.length} automatic effect${placed.length === 1 ? '' : 's'}.`);
            }}
          >
            Re-apply
          </button>
        </div>

        {semanticEvents.length > 0 && (
          <span className="text-[11px] text-[var(--text-muted)]">
            {semanticEvents.length} moment{semanticEvents.length === 1 ? '' : 's'} identified in the transcript.
          </span>
        )}
      </div>

      {/* --- Which sound each kind of moment means --- */}
      <div className={CARD}>
        <span className={SECTION_TITLE}>Sound for each moment</span>
        <p className={HINT}>
          On <b>Auto</b>, the analysis picks a sound for each moment and falls back to the
          profile. Choosing one here pins it — every moment of that kind sounds the same,
          whatever the analysis suggested. Either way it re-places the effects immediately.
        </p>
        <div className="flex flex-col gap-1.5">
          {SEMANTIC_EVENT_TYPES.map((type) => {
            // Pinned is the ABSENCE or presence of the user's own entry, not
            // whatever sound is currently resolved — an unpinned type showing
            // "Pop" because the profile says so must not look like a choice
            // the user made, now that the difference decides whether the
            // analysis's own pick is allowed to win.
            const pinned = Object.prototype.hasOwnProperty.call(soundEventMapping || {}, type);
            return (
              <div key={type} className="flex items-center gap-2">
                <span className="flex-1 min-w-0 truncate text-[12px] text-[var(--text-primary)]">
                  {SEMANTIC_EVENT_LABELS[type]}
                </span>
                <select
                  className={`${SELECT_INLINE} w-[120px]`}
                  data-event-type={type}
                  value={pinned ? (mapping[type] ?? '') : '__auto'}
                  onChange={(e) => {
                    const value = e.target.value;
                    if (value === '__auto') audio.clearEventTypeSound(type);
                    else audio.setEventTypeSound(type, value || null);
                  }}
                >
                  <option value="__auto">Auto{mapping[type] ? ` · ${getSoundDefinition(mapping[type]).label}` : ''}</option>
                  <option value="">No sound</option>
                  <SoundOptions />
                </select>
              </div>
            );
          })}
        </div>
      </div>

      {/* --- Sound effects --- */}
      <div className={CARD}>
        <div className="flex items-center justify-between">
          <span className={`${SECTION_TITLE} flex items-center gap-2`}><i className="w-2 h-2 rounded-full bg-[var(--lane-sfx)]" aria-hidden="true" />Sound Effects</span>
          <span className="text-[12px] font-semibold text-[var(--lane-sfx)]">{soundEvents.length}</span>
        </div>
        {soundEvents.length === 0
          ? <p className={HINT}>None yet. Use the <strong>+</strong> on the timeline’s SFX strip to place one at the playhead.</p>
          : (
            <div className="flex flex-col gap-2">
              {pickedIds.size > 0 && (
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] px-0.5">
                  <span>{pickedIds.size} selected — a volume change applies to these</span>
                  <button
                    type="button" id="sfx-pick-clear"
                    className="bg-transparent border-0 p-0 text-[var(--accent-color)] font-semibold cursor-pointer underline"
                    onClick={() => setPickedIds(new Set())}
                  >Clear</button>
                </div>
              )}
              {soundEvents.map((event) => (
                <SoundEventRow
                  key={event.id}
                  event={event}
                  isSelected={event.id === selectedId}
                  isPicked={pickedIds.has(event.id)}
                  pickedCount={pickedIds.size}
                  onTogglePicked={togglePicked}
                  onApplyVolume={applyVolumeFrom}
                />
              ))}
            </div>
          )}
      </div>

      {/* --- Audio tracks --- */}
      <div className={CARD}>
        <div className="flex items-center justify-between">
          <span className={`${SECTION_TITLE} flex items-center gap-2`}><i className="w-2 h-2 rounded-full bg-[var(--lane-audio)]" aria-hidden="true" />Audio Tracks</span>
          <span className="text-[12px] font-semibold text-[var(--lane-audio)]">{audioTracks.length}</span>
        </div>
        {audioTracks.length === 0 && (
          <p className={HINT}>Background music, ambience or a voiceover. Import a file to lay one under the video.</p>
        )}
        {audioTracks.length > 0 && (
          <div className="flex flex-col gap-2">
            {audioTracks.map((track) => (
              <AudioTrackRow key={track.id} track={track} isSelected={track.id === selectedId} />
            ))}
          </div>
        )}
        <button
          type="button" className={SECONDARY_BTN}
          onClick={() => promptForAudioFile(
            (track) => onNotify?.(`Added "${track.name}" to the timeline.`),
            (err) => onNotify?.(`Audio import failed: ${err.message}`)
          )}
        >
          Import audio file
        </button>
      </div>

      {/* --- Visual slots --- */}
      {visualSuggestions.length > 0 && (
        <div className={CARD}>
          <span className={SECTION_TITLE}>Suggested visual moments</span>
          <p className={HINT}>
            Points in the speech where an image would land well. Nothing is placed for you —
            these are slots for you to fill.
          </p>
          <div className="flex flex-col gap-1.5">
            {visualSuggestions.map((suggestion, i) => (
              <div key={`${suggestion.type}-${suggestion.timestamp}-${i}`} className="flex items-center gap-2 text-[12px]">
                <button
                  type="button"
                  className="text-[var(--accent-color)] font-semibold bg-transparent border-0 cursor-pointer p-0"
                  title="Jump to this moment"
                  onClick={() => {
                    const video = document.getElementById('preview-video');
                    // A suggestion is timed by the speech (source time).
                    if (video) seekSource(suggestion.timestamp);
                  }}
                >
                  {formatSeconds(suggestion.timestamp)}
                </button>
                <span className="flex-1 min-w-0 truncate text-[var(--text-secondary)]">
                  {SEMANTIC_EVENT_LABELS[suggestion.type] || suggestion.type}
                  {suggestion.index ? ` ${suggestion.index}` : ''}
                  {suggestion.word ? ` — “${suggestion.word}”` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
