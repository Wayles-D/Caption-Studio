/**
 * MOTION (V2.6.0) — the text motion style for every caption: words that pop,
 * rise, come into focus, punch or light up AS THEY ARE SAID, timed by the
 * transcript (shared/motion/textMotion.js). No keyframes, no lining motion up
 * with the voice by hand.
 *
 * Every card PLAYS its style on a sample caption in the project's own look
 * (MotionThumb.jsx), as CapCut shows its animations — so what you pick is
 * what you saw. Each style is also a radio (name "text-motion"), so hovering
 * one previews it on the paused frame through the app's own hover preview
 * (src/js/hoverPreview.js);
 * choosing one applies it (one Undo) and plays the caption at the playhead
 * once, so the motion is seen on the creator's own video.
 *
 * AUTO MOTION (V2.6.5) animates every caption to fit what it says, in one
 * click (src/js/components/autoMotion.js); and with a caption selected, any
 * card can apply to THAT caption alone ("This caption"), so an automatic
 * choice can be changed caption by caption.
 */
import { CameraMoves } from './CameraMoves.jsx';
import { useState, useSyncExternalStore } from 'react';
import { useEditorStore } from '../store/editorStore.js';
import { appState, updateState, subscribe } from '../js/state.js';
import { getSourceTime, getTimelineTime, seekTimeline, timelineSpanAt } from '../js/timelineClock.js';
import { TEXT_MOTION_STYLES, TEXT_MOTION_EXITS, TEXT_MOTION_LOOPS } from '../../shared/motion/textMotion.js';
import { KEYWORD_MARKS, KEYWORD_MARK_COLOURS, KEYWORD_MARK_THICKNESSES } from '../../shared/motion/keywordMarks.js';
import { LINE_STYLES, LINE_STYLE_LABELS } from '../../shared/annotationStrokes.js';
import { AUTO_MOTION_ENERGIES } from '../../shared/motion/autoMotion.js';
import { FOCUS_FLASH_MODES } from '../../shared/motion/focusFlash.js';
import { KEYWORD_ICON_PLACES } from '../../shared/motion/keywordIcons.js';
import { RADIO_GRID, RADIO_TAB, RADIO_TAB_INPUT, RADIO_TAB_SPAN } from './SidebarInspector.jsx';
import { applyAutoMotion, clearAutoMotion, captionsWithOwnMotion, setCaptionMotion, captionMotion, motionSoundCount, setWordMotion, wordMotion } from '../js/components/autoMotion.js';
import { getSelectedWordStyleTarget, onSelectionChange } from '../js/components/canvasTransform.js';
import { MotionSounds } from './MotionSounds.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, PRIMARY_BTN, SECONDARY_BTN, TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF } from './LayerInspectorControls.jsx';
import { MotionThumb } from './MotionThumb.jsx';

/** Plays a caption once, then stops: the one given, else the one at the playhead (or the next). */
function replayCaption(eventId = null) {
  const video = document.getElementById('preview-video');
  const phrases = appState.phrases || [];
  if (!video || !phrases.length) return;
  const now = getSourceTime();
  const phrase = (eventId && phrases.find((p) => p.captionEventId === eventId))
    || phrases.find((p) => now >= p.start && now <= p.end) || phrases.find((p) => p.start > now) || phrases[0];
  const span = timelineSpanAt(phrase.start, phrase.end);
  if (!span) return;
  seekTimeline(Math.max(0, span.start - 0.05));
  video.play().catch(() => {});
  const stopAt = span.end + 0.2;
  const watch = () => {
    if (video.paused) return;
    if (getTimelineTime() >= stopAt) { video.pause(); return; }
    requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

// The gallery's groups: how words arrive (word by word, or letter by
// letter — one choice between them), how they leave as each caption ends,
// and how they move while on screen. Each group is one setting; any entrance
// combines with any exit and any loop.
const GROUPS = [
  { key: 'word', title: 'Word by word', field: 'textMotion', name: 'text-motion', items: TEXT_MOTION_STYLES.filter((s) => s.group === 'word'), thumb: (id) => ({ styleId: id }) },
  { key: 'letter', title: 'Letter by letter', field: 'textMotion', name: 'text-motion', items: TEXT_MOTION_STYLES.filter((s) => s.group === 'letter'), thumb: (id) => ({ styleId: id }) },
  { key: 'exit', title: 'Exit', field: 'textMotionExit', name: 'text-motion-exit', items: TEXT_MOTION_EXITS, thumb: (id) => ({ exitId: id }) },
  { key: 'loop', title: 'While on screen', field: 'textMotionLoop', name: 'text-motion-loop', items: TEXT_MOTION_LOOPS, thumb: (id) => ({ loopId: id }) },
  { key: 'mark', title: 'Keyword marks', field: 'keywordMark', name: 'keyword-mark', items: KEYWORD_MARKS, thumb: (id) => ({ markId: id }) }
];

const COLOUR_NAMES = { '#FFD43B': 'Yellow', '#FF4D4F': 'Red', '#FFFFFF': 'White', '#4DA3FF': 'Blue', '#3DDC84': 'Green' };

/**
 * KEYWORD ICONS (V2.8.5): an icon pops in on each keyword, chosen from what
 * the word means — a word's own icon is picked in its Word panel. Hover
 * previews on the video, like every option here.
 */
function KeywordIconsOptions() {
  const on = useEditorStore((s) => s.keywordIcons) === 'on';
  const place = useEditorStore((s) => s.keywordIconPlace) || 'beside';
  const radios = (name, value, options, field) => (
    <div className={RADIO_GRID} role="radiogroup" aria-label={name}>
      {options.map(([id, label]) => (
        <label key={id} className={RADIO_TAB}>
          <input type="radio" name={name} value={id} className={RADIO_TAB_INPUT} checked={value === id} onChange={() => { updateState({ [field]: id }); if (id !== 'off') replayCaption(); }} />
          <span className={RADIO_TAB_SPAN}>{label}</span>
        </label>
      ))}
    </div>
  );
  return (
    <div className="flex flex-col gap-2" data-motion-group="icons" id="keyword-icons">
      <span className={GROUP_LABEL}>Keyword icons</span>
      {radios('keyword-icons', on ? 'on' : 'off', [['off', 'Off'], ['on', 'On']], 'keywordIcons')}
      {on && radios('keyword-icon-place', place, KEYWORD_ICON_PLACES.map((p) => [p.id, p.label]), 'keywordIconPlace')}
      <p className={HINT}>A small icon pops in as each keyword is said, picked from what it means — money, time, growth… Words with no clear icon get none. Choose a word's own icon in its Word panel.</p>
    </div>
  );
}

/** A row of toggle buttons for one mark setting. */
function MarkToggle({ id, label, options, value, field }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className={GROUP_LABEL}>{label}</span>
      <div className="flex gap-2" role="group" aria-label={label} id={id}>
        {options.map((o) => (
          <button
            key={o.id} type="button" data-mark-option={o.id} aria-pressed={value === o.id}
            className={`${TOGGLE_BTN_BASE} ${value === o.id ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
            onClick={() => updateState({ [field]: o.id })}
          >{o.label}</button>
        ))}
      </div>
    </div>
  );
}

/** How the marks look: their colour, a straight or hand-drawn line, and how thick (V2.6.6). */
function MarkOptions({ colour }) {
  const style = useEditorStore((s) => s.keywordMarkStyle) || 'straight';
  const thickness = useEditorStore((s) => s.keywordMarkThickness) || 'medium';
  return (
    <div className="flex flex-col gap-3" id="keyword-mark-options">
      <MarkColours value={colour} />
      <MarkToggle id="keyword-mark-style" label="Line" field="keywordMarkStyle" value={style} options={LINE_STYLES.map((id) => ({ id, label: LINE_STYLE_LABELS[id] }))} />
      <MarkToggle id="keyword-mark-thickness" label="Thickness" field="keywordMarkThickness" value={thickness} options={KEYWORD_MARK_THICKNESSES} />
    </div>
  );
}

/** The mark's colour: a few strong marker colours that read over footage. */
function MarkColours({ value }) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Mark colour" id="keyword-mark-colours">
      {KEYWORD_MARK_COLOURS.map((hex) => {
        const on = hex === value;
        return (
          <button
            key={hex} type="button" data-mark-colour={hex}
            aria-label={COLOUR_NAMES[hex] || hex} aria-pressed={on} title={COLOUR_NAMES[hex] || hex}
            onClick={() => updateState({ keywordMarkColor: hex })}
            className={`size-ctl-sm rounded-full border-2 cursor-pointer p-0 transition-transform duration-150 hover:scale-[1.08]
              ${on ? 'border-[var(--accent-color)] scale-[1.08]' : 'border-[var(--border-color)]'}`}
            style={{ background: hex }}
          />
        );
      })}
    </div>
  );
}

/** One choice: its live sample, name and what it does — a radio, so it previews on hover too. */
function StyleCard({ item, name, thumb, on, onChoose }) {
  return (
    <label
      data-motion-style={item.id}
      className={`flex flex-col gap-1 p-2.5 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
        bg-[var(--bg-input)] focus-within:outline-2 focus-within:outline-[var(--accent-color)]
        ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
    >
      <input
        type="radio" name={name} value={item.id} className="sr-only"
        checked={on} onChange={() => onChoose(item.id)} onClick={() => on && onChoose(item.id)}
      />
      <MotionThumb {...thumb} />
      <span className={`text-[13px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{item.label}</span>
      <span className="text-[11px] leading-snug text-[var(--text-muted)]">{item.description}</span>
    </label>
  );
}

/** The caption word selected on the video (a word of a free text is not a caption word), or null. */
function selectedCaptionWord() {
  const target = getSelectedWordStyleTarget();
  return target && !target.textElementId ? target : null;
}

/** Re-renders when the caption or word selection, any caption's or word's own settings, or the motion sounds change. */
function useCaptionSelection() {
  return useSyncExternalStore(
    (onChange) => {
      const stops = ['selectedCaptionEventId', 'captionTransforms', 'soundEvents'].map((key) => subscribe(key, onChange));
      const stopWord = onSelectionChange(onChange);
      return () => { stops.forEach((stop) => stop()); stopWord?.(); };
    },
    () => {
      const id = appState.selectedCaptionEventId || '';
      const own = id ? appState.captionTransforms?.[`event:${id}`] || null : null;
      const word = selectedCaptionWord();
      return `${id}|${word?.wordIndex ?? ''}|${captionsWithOwnMotion()}|${motionSoundCount()}|${JSON.stringify(own)}|${JSON.stringify(word ? wordMotion(word.wordIndex) : null)}`;
    }
  );
}

/** The caption a transcript word belongs to (for replaying it). */
const captionOfWord = (wordIndex) => (appState.phrases || []).find((p) => (p.words || []).some((w) => w.wordIndex === wordIndex))?.captionEventId || null;

/** "As caption" for one group while a word is the scope: the word follows its caption. */
function AsCaption({ id, on, onChoose }) {
  return (
    <button
      type="button" id={id} aria-pressed={on}
      className={`${TOGGLE_BTN_BASE} ${on ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
      onClick={onChoose}
    >As caption</button>
  );
}

/** AUTO MOTION: every caption animated to fit what it says, in one click. */
function AutoMotion({ ownCount }) {
  const energy = useEditorStore((s) => s.autoMotionEnergy) || 'balanced';
  return (
    <div className="flex flex-col gap-2 p-3 rounded-[var(--radius-sm)] border border-[var(--border-color)] bg-[var(--bg-input)]" id="auto-motion">
      <span className={GROUP_LABEL}>Auto motion</span>
      <p className={HINT}>Animates every caption to fit what it says: the opening line grabs, keywords get a mark and a stronger move, questions and numbers their own. Change any caption afterwards.</p>
      <div className="flex gap-2" role="group" aria-label="Energy">
        {AUTO_MOTION_ENERGIES.map((e) => (
          <button
            key={e.id} type="button" data-auto-energy={e.id} aria-pressed={energy === e.id}
            className={`${TOGGLE_BTN_BASE} ${energy === e.id ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
            onClick={() => updateState({ autoMotionEnergy: e.id }, { recordHistory: false })}
          >{e.label}</button>
        ))}
      </div>
      <button type="button" id="auto-motion-apply" className={PRIMARY_BTN} onClick={() => { if (applyAutoMotion(energy)) replayCaption(); }}>
        {ownCount ? 'Animate every caption again' : 'Animate every caption'}
      </button>
      <MotionSounds />
      {ownCount > 0 && (
        <div className="flex items-center justify-between gap-2">
          <span className={HINT} id="auto-motion-count">{ownCount === 1 ? '1 caption has motion of its own.' : `${ownCount} captions have motion of their own.`}</span>
          <button type="button" id="auto-motion-clear" className={`${SECONDARY_BTN} px-3`} onClick={clearAutoMotion}>Clear</button>
        </div>
      )}
    </div>
  );
}

export function MotionPanel() {
  useCaptionSelection();
  const word = selectedCaptionWord();
  const wordIndex = word?.wordIndex ?? null;
  const selectedId = appState.selectedCaptionEventId || (wordIndex != null ? captionOfWord(wordIndex) : null);
  // With a word selected, cards apply to that word alone (V2.9.18); with a
  // caption, to it alone — unless a wider scope is chosen. The choice is
  // remembered for that selection only.
  const selectionKey = wordIndex != null ? `w${wordIndex}` : selectedId;
  const [scopeFor, setScopeFor] = useState({ id: null, scope: 'this' });
  const defaultScope = wordIndex != null ? 'word' : 'this';
  const scope = selectionKey ? (scopeFor.id === selectionKey ? scopeFor.scope : defaultScope) : 'all';
  const ownWord = scope === 'word' ? wordMotion(wordIndex) : null;
  const ownCount = captionsWithOwnMotion();
  const global = {
    textMotion: useEditorStore((s) => s.textMotion) || 'none',
    textMotionExit: useEditorStore((s) => s.textMotionExit) || 'none',
    textMotionLoop: useEditorStore((s) => s.textMotionLoop) || 'none',
    keywordMark: useEditorStore((s) => s.keywordMark) || 'none',
    focusFlash: useEditorStore((s) => s.focusFlash) || 'none'
  };
  // A word shows its own choices; where it has none, nothing is picked (it follows its caption).
  const chosen = scope === 'word'
    ? Object.fromEntries(Object.entries(ownWord).map(([f, v]) => [f, v ?? '']))
    : scope === 'this' ? captionMotion(selectedId) : global;
  const markColour = useEditorStore((s) => s.keywordMarkColor) || KEYWORD_MARK_COLOURS[0];
  const captionMode = useEditorStore((s) => s.captionMode);
  const iconsOn = useEditorStore((s) => s.keywordIcons) === 'on';
  const anything = iconsOn || Object.values(chosen).some((id) => id && id !== 'none');

  const choose = (field, id) => {
    if (scope === 'word') {
      if (id !== ownWord[field]) setWordMotion(wordIndex, field, id);
      if (id && id !== 'none') replayCaption(selectedId);
      return;
    }
    if (scope === 'this') {
      if (id !== chosen[field]) setCaptionMotion(selectedId, field, id);
      if (id !== 'none') replayCaption(selectedId);
      return;
    }
    if (id !== global[field]) updateState({ [field]: id });
    if (id !== 'none') replayCaption();
  };

  return (
    <div className={CARD} id="motion-panel">
      <span className={SECTION_TITLE}>Text motion</span>
      <p className={HINT}>Words move as they are said, timed by your transcript. Each card plays in your caption look; pick how words arrive, leave and move, and a mark that draws itself on your keywords.</p>
      <AutoMotion ownCount={ownCount} />
      {selectionKey && (
        <div className="flex gap-2" role="group" aria-label="Apply to" id="motion-scope">
          {[...(wordIndex != null ? [['word', 'This word']] : []), ...(selectedId ? [['this', 'This caption']] : []), ['all', 'All captions']].map(([value, label]) => (
            <button
              key={value} type="button" data-motion-scope={value} aria-pressed={scope === value}
              className={`${TOGGLE_BTN_BASE} ${scope === value ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
              onClick={() => setScopeFor({ id: selectionKey, scope: value })}
            >{label}</button>
          ))}
        </div>
      )}
      {scope === 'word' && (
        <p className={HINT} id="motion-word-hint">
          For “{word.text}” only — any word, keyword or not. As caption keeps what its caption does; None switches it off for this word.
        </p>
      )}
      {scope === 'all' && ownCount > 0 && (
        <p className={HINT}>Captions with motion of their own keep it; Clear above to use one choice everywhere.</p>
      )}
      {GROUPS.map((group) => (
        <div key={group.key} className="flex flex-col gap-2" data-motion-group={group.key}>
          <span className={GROUP_LABEL}>{scope === 'word' && group.key === 'mark' ? 'Mark' : group.title}</span>
          {/* The entrance's two groups share one setting: one As caption, on the first. */}
          {scope === 'word' && group.key !== 'letter' && (
            <div className="flex">
              <AsCaption id={`motion-word-inherit-${group.field}`} on={ownWord[group.field] == null} onChoose={() => setWordMotion(wordIndex, group.field, null)} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={`Text motion, ${group.title.toLowerCase()}`}>
            {group.items.map((item) => (
              <StyleCard
                key={item.id} item={item}
                // One caption's choice has no hover preview (hover previews the
                // project-wide setting), so its radios take their own name.
                name={scope === 'word' ? `${group.name}-word` : scope === 'this' ? `${group.name}-caption` : group.name}
                thumb={group.thumb(item.id)}
                on={item.id === chosen[group.field]} onChoose={(id) => choose(group.field, id)}
              />
            ))}
          </div>
          {group.key === 'mark' && chosen.keywordMark && chosen.keywordMark !== 'none' && <MarkOptions colour={markColour} />}
        </div>
      ))}
      {/* KEYWORD FOCUS (V2.8.3): the VIDEO for a beat on each keyword. Hover
          a choice to see it on the video (project-wide, like the others). */}
      <div className="flex flex-col gap-2" data-motion-group="focus" id="focus-flash">
        <span className={GROUP_LABEL}>{scope === 'word' ? 'Focus' : 'Keyword focus'}</span>
        <div className={RADIO_GRID} role="radiogroup" aria-label="Keyword focus">
          {[...(scope === 'word' ? [{ id: '', label: 'As caption', description: 'What its caption does.' }] : []), ...FOCUS_FLASH_MODES].map((m) => (
            <label key={m.id || 'inherit'} className={RADIO_TAB} title={m.description}>
              <input
                type="radio" name={scope === 'word' ? 'focus-flash-word' : scope === 'this' ? 'focus-flash-caption' : 'focus-flash'} value={m.id} className={RADIO_TAB_INPUT}
                checked={chosen.focusFlash === m.id} onChange={() => choose('focusFlash', m.id || null)}
              />
              <span className={RADIO_TAB_SPAN}>{m.label}</span>
            </label>
          ))}
        </div>
        <p className={HINT}>
          {scope === 'word'
            ? 'The video, not the caption, goes black and white, darker or blurred for a beat as this word is said.'
            : 'The video, not the caption, goes black and white, darker or blurred for a beat as each keyword is said — at most every 1.5 seconds.'}
        </p>
      </div>
      {/* The camera is the whole video's, not one word's or caption's. */}
      {scope === 'all' && <CameraMoves />}
      <KeywordIconsOptions />
      <button type="button" id="motion-replay" className={SECONDARY_BTN} onClick={() => replayCaption(scope === 'this' ? selectedId : null)} disabled={!anything}>
        Replay caption
      </button>
      {captionMode === 'rolling-stack' && (
        <p className={HINT}>Rolling Stack captions keep their own movement; a whole-caption text motion applies to Sentence and Word captions. A word's own motion, mark and focus flash work in Rolling Stack too.</p>
      )}
    </div>
  );
}
