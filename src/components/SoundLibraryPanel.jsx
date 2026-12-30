/**
 * The sound-effect library — the panel behind the SFX lane's "+".
 *
 * It replaced a small popover anchored to that button. The popover was fine
 * for eleven sounds and stopped being fine at thirty-eight: it had nowhere to
 * put categories, no room to scroll, and it had to be `position: fixed` on
 * <body> to escape the timeline's own scroll container (see the note that
 * used to live on positionSoundPicker). A panel has room for all of that and
 * sits in a part of the window that was otherwise empty.
 *
 * Grouping comes from shared/soundRegistry.js's listSoundSections rather
 * than from anything here, so adding an asset to the registry adds it to this
 * panel — in the right section and group — with no change to this file.
 *
 * At four hundred sounds a scroll is no longer a way to find one, so there is
 * a search: it matches a sound's name, id, tags and description, which is
 * what lets "underline" find the pencil, pen and marker underlines at once.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { countSyllables } from '../../shared/syllables.js';
import { listSoundSections } from '../../shared/soundRegistry.js';
import { previewSound } from '../js/components/audioEngine.js';
import * as audioTimeline from '../js/components/audioTimeline.js';
import * as textElements from '../js/components/textElements.js';
import { takeFreeSound } from '../js/components/freeSounds.js';
import { FreeSounds } from './FreeSounds.jsx';
import { ElevenLabsCard } from './ElevenLabsCard.jsx';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs.jsx';
import { Icon } from './Icon.jsx';

const CARD = 'bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-md)]';
const SECTION_LABEL = 'text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-secondary)] px-1 pt-5 pb-0.5 border-b border-[var(--border-color)]';
const GROUP_LABEL = 'text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-muted)] px-1 pt-3 pb-1';
const WORD_BADGE = 'shrink-0 text-[11px] uppercase tracking-[0.06em] text-[var(--text-muted)] border border-[var(--border-color)] rounded px-1';

/** Every search word must appear somewhere in the sound's name, id, tags or description. */
function matches(sound, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [sound.label, sound.id, sound.use, ...(sound.tags || [])].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}
const ROW = `w-full flex items-center gap-2 px-2 py-1.5 rounded-[var(--radius-sm)] border border-transparent
  text-left cursor-pointer transition-colors duration-150
  hover:border-[var(--accent-color)] hover:bg-[var(--bg-hover)]`;

const STEP_BTN = `h-6 w-6 rounded-[3px] border border-[var(--border-color)] bg-transparent text-[var(--text-secondary)]
  text-[12px] leading-none cursor-pointer hover:border-[var(--accent-color)] hover:text-[var(--accent-color)]`;

export function SoundLibraryPanel({ onClose, replaceTargetId = null, attachToTextElementId = null, placeAt = null, placeWord = null, findFree = null }) {
  const rootRef = useRef(null);
  const searchRef = useRef(null);
  const [query, setQuery] = useState(findFree || '');
  // 'bhynd': the sounds that come with the app; 'free': the open library online;
  // 'make': made from words on the person's own ElevenLabs account.
  const [source, setSource] = useState(findFree ? 'free' : 'bhynd');
  // ONE SOUND PER SYLLABLE of the word a ♪ came from (shared/syllables.js).
  // The count is read from the word's SPELLING, which English supports
  // poorly — "rhythm" counts 1, "business" counts 3 — so it is shown and can
  // be corrected before anything is placed.
  const wordText = placeWord?.text ?? placeWord?.word ?? '';
  const guessed = wordText ? countSyllables(wordText) : 0;
  const [syllables, setSyllables] = useState(guessed);
  const [perSyllable, setPerSyllable] = useState(false);
  useEffect(() => { setSyllables(guessed); setPerSyllable(false); }, [guessed, wordText]);
  const sections = useMemo(() => listSoundSections(), []);
  const visible = useMemo(() => sections
    .map((section) => ({
      ...section,
      groups: section.groups
        .map((group) => ({ ...group, sounds: group.sounds.filter((sound) => matches(sound, query)) }))
        .filter((group) => group.sounds.length > 0)
    }))
    .filter((section) => section.groups.length > 0), [sections, query]);
  // REPLACE MODE. Deliberately this same panel rather than a second surface:
  // "which sound do I want" is one question, and the answer already lives
  // here, grouped and scrollable and auditionable. A separate replace picker
  // would be the same list with a different verb, and would then have to be
  // kept in step with this one every time the library changed.
  const replacing = typeof replaceTargetId === 'string' && replaceTargetId;

  // Typing starts straight away. The panel opens because you asked for a sound,
  // and the first thing anyone does next is look one up — making them click the
  // search box first is a step with no purpose.
  //
  // The dependencies matter: pressing Replace on a DIFFERENT capsule while the
  // panel is already open does not remount it, it only changes the target, so
  // focusing on mount alone would leave focus wherever that click put it.
  useEffect(() => {
    const input = searchRef.current;
    if (!input) return;
    input.focus();
    // Select what is already typed, so a new search replaces the old one
    // instead of being appended to it.
    input.select();
  }, [replaceTargetId, attachToTextElementId, placeAt]);

  useEffect(() => {
    // Closing on an outside press is registered on POINTERDOWN, matching how
    // the popover this replaced behaved and how the rest of the app dismisses
    // transient surfaces. The SFX "+" is excluded by the panel's own opener,
    // which toggles — without that, pressing it while open would close the
    // panel here and immediately reopen it.
    const onPointerDown = (e) => {
      if (rootRef.current?.contains(e.target)) return;
      if (e.target.closest?.('#timeline-add-sfx-btn')) return;
      onClose();
    };
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  /**
   * Puts a sound where this panel was opened for. `fit` is what a found
   * recording needs (its level, its silent start skipped); BHYND's own need none.
   */
  const place = (soundId, fit = null) => {
    // Replace swaps the sound ON the existing clip rather than deleting and
    // re-adding, which is what preserves its time, level, fades and
    // provenance — and what keeps "I picked the wrong sound" from costing
    // the placement.
    if (replacing) {
      audioTimeline.setSoundEventSound(replaceTargetId, soundId);
      // A part cut out of the old recording means nothing in this one.
      if (fit) audioTimeline.updateSoundEvent(replaceTargetId, { ...fit, duration: null }, { recordHistory: false });
    }
    // From an interlude's "+ Sound at start": placed at its first frame and
    // linked, so it moves with it.
    else if (attachToTextElementId) {
      const event = textElements.addLinkedSound(attachToTextElementId, soundId);
      if (fit && event) audioTimeline.updateSoundEvent(event.id, fit, { recordHistory: false });
    }
    // One per syllable of the word the ♪ came from: a copy on each, spread
    // across the word's own time.
    else if (perSyllable && placeWord && !fit) audioTimeline.addSyllableSounds(soundId, placeWord, syllables);
    // From a transcript word's ♪: on that word's start.
    else audioTimeline.addSoundEvent(soundId, Number.isFinite(placeAt) ? placeAt : undefined, fit || {});
    onClose();
  };

  return (
    <div ref={rootRef} className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-color)] shrink-0">
        <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
          {replacing ? 'Replace Sound' : 'Sound Effects'}
        </span>
        <button
          type="button"
          id="sound-library-close"
          onClick={onClose}
          aria-label="Close sound effects"
          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="w-4.5 h-4.5">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="px-3 pt-3 shrink-0">
        <Tabs value={source} onValueChange={setSource}>
          <TabsList className="grid-cols-3" aria-label="Where to look for a sound">
            <TabsTrigger value="bhynd" id="sound-source-bhynd">BHYND sounds</TabsTrigger>
            <TabsTrigger value="free" id="sound-source-free">Free library</TabsTrigger>
            <TabsTrigger value="make" id="sound-source-make">Make one</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {source === 'make' ? <ElevenLabsCard only="sfx" onUse={place} /> : source === 'free' ? (
        <FreeSounds
          key={placeWord ? `${wordText}@${placeWord.start}` : replaceTargetId || 'any'}
          query={query} onQuery={setQuery} word={placeWord}
          onUse={async (sound) => {
            const taken = await takeFreeSound(sound);
            // Closed while the file was on its way: it is in Media, and lands nowhere.
            if (taken && rootRef.current) place(taken.soundId, { volume: taken.volume, trimStart: taken.trimStart });
          }}
        />
      ) : (<>
      {/* min-h-0 on both this and the flex parent is what actually makes the
          list scroll rather than stretch the panel past the viewport. */}
      <div className="px-3 pt-3 shrink-0">
        <input
          id="sound-library-search"
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search sounds — pop, whoosh, pencil, glitch…"
          aria-label="Search sounds"
          autoComplete="off"
          className="w-full h-8 px-2.5 text-[12px] bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-sm)]
            text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-color)]"
        />
      </div>
      <div id="sound-library-list" className="flex-1 min-h-0 overflow-y-auto px-3 pb-3">
        <p className="text-[12px] text-[var(--text-muted)] m-0 pt-3">
          {replacing
            ? 'Swaps the sound on the selected effect. Its timing, volume and fades stay as they are.'
            : <>Plays at the playhead. The <Icon name="play" size={11} className="inline-block align-[-1px]" /> Play button auditions it without adding anything.</>}
        </p>

        {placeWord && guessed > 0 && (
          <div className="flex flex-col gap-2 py-2 border-b border-[var(--border-color)]" id="sfx-syllable-mode">
            <label className="flex items-center gap-2 text-[12px] text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox" id="sfx-syllable-toggle" checked={perSyllable}
                onChange={(e) => setPerSyllable(e.target.checked)}
              />
              <span>One per syllable of “{wordText}”</span>
            </label>
            {perSyllable && (
              <div className="flex items-center gap-2">
                <button type="button" id="sfx-syllable-less" className={STEP_BTN} onClick={() => setSyllables((n) => Math.max(1, n - 1))}>−</button>
                <span className="text-[12px] font-bold text-[var(--accent-color)]" id="sfx-syllable-count">{syllables}</span>
                <button type="button" id="sfx-syllable-more" className={STEP_BTN} onClick={() => setSyllables((n) => Math.min(12, n + 1))}>+</button>
                <span className="text-[12px] text-[var(--text-muted)]">syllable{syllables === 1 ? '' : 's'} — pick a short, dry sound below</span>
              </div>
            )}
          </div>
        )}

        {visible.length === 0 && (
          <p id="sound-library-empty" className="text-[12px] text-[var(--text-muted)] m-0 pt-4">No sound matches “{query}”.</p>
        )}
        {query.trim() && visible.length < 3 && (
          <button
            type="button" id="sound-library-try-free" onClick={() => setSource('free')}
            className="mt-3 h-8 px-3 text-[12px] font-bold rounded-[var(--radius-sm)] border border-[var(--accent-color)] bg-transparent text-[var(--accent-color)] cursor-pointer"
          >Search the free library</button>
        )}

        {visible.map((section) => (
          <div key={section.id} data-sound-section={section.id}>
            <div className={SECTION_LABEL}>{section.label}</div>
            {section.groups.map((group) => (
              <div key={group.id} data-sound-group={group.id}>
                <div className={GROUP_LABEL}>{group.label}</div>
                <div className={`${CARD} p-1 flex flex-col gap-0.5`}>
                  {group.sounds.map((sound) => (
                    <div key={sound.id} className={ROW} data-sound-id={sound.id} title={sound.use || sound.label}>
                      <button
                        type="button"
                        className="shrink-0 size-ctl-sm flex items-center justify-center rounded-full border border-[var(--border-color)]
                          text-[var(--text-secondary)] bg-transparent cursor-pointer
                          hover:border-[var(--accent-color)] hover:text-[var(--accent-color)]"
                        aria-label={`Preview ${sound.label}`}
                        data-sound-preview={sound.id}
                        onClick={(e) => {
                          // The row itself adds the sound, so an audition must not
                          // also place one.
                          e.stopPropagation();
                          previewSound(sound.id, sound.defaultVolume);
                        }}
                      >
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><polygon points="5,3 19,12 5,21" /></svg>
                      </button>
                      <button
                        type="button"
                        data-sound-add={sound.id}
                        className="flex-1 min-w-0 text-left bg-transparent border-0 cursor-pointer p-0
                          text-[12px] text-[var(--text-primary)] truncate"
                        onClick={() => place(sound.id)}
                      >
                        {sound.label}
                      </button>
                      {/* Dry and tail-free: safe on consecutive words (see shared/soundPack.js). */}
                      {sound.usage === 'word' && (
                        <span className={WORD_BADGE} title="Short and dry — works repeated on consecutive words">word</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      </>)}

      {/* The other two leave its place to what they show; the × closes them. */}
      {source === 'bhynd' && (
      <div className="px-4 py-3 border-t border-[var(--border-color)] shrink-0">
        <button
          type="button"
          id="sound-library-cancel"
          onClick={onClose}
          className="w-full h-9 bg-transparent border border-[var(--border-color)] text-[var(--text-secondary)]
            font-bold text-xs rounded-[var(--radius-sm)] cursor-pointer transition-colors duration-150
            hover:border-[var(--accent-color)] hover:text-[var(--accent-color)]"
        >
          Cancel
        </button>
      </div>
      )}
    </div>
  );
}
