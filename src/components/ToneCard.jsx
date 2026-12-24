/**
 * A SOUND'S TONE (V2.9.61, shared/soundTone.js): how it sounds, not how
 * loud. Shown under the volume of the selected sound effect, music or voice
 * track and of a part of the video's own sound.
 *
 * Folded, one line says what the tone is ("As recorded", "Phone call",
 * "Changed"). Open: four starting points that only set the controls, the four
 * controls, and "As recorded" to take every change away. Once the tone is
 * keyframed (the timeline's Keyframe button on a toned sound), a change here
 * becomes a keyframe at the playhead, like the volume.
 *
 * Designed in the app's own look; there was no wireframe.
 */
import { useState } from 'react';
import {
  TONE_FIELDS, TONE_PRESETS, toneAt, normalizeTone, isNeutralTone, presetOf, hasToneKeyframes, clipHasTone, withoutTone
} from '../../shared/soundTone.js';
import { usePlayheadTime } from '../lib/usePlayheadTime.js';
import { GestureSlider, HINT, choiceChip, SECONDARY_BTN } from './LayerInspectorControls.jsx';
import { Icon } from './Icon.jsx';

const LABELS = { muffle: 'Muffle', thin: 'Thin', bass: 'Bass', treble: 'Treble' };
const RANGES = { muffle: [0, 100], thin: [0, 100], bass: [-100, 100], treble: [-100, 100] };
// The secondary button at the compact height.
const SMALL_BTN = SECONDARY_BTN.replace('h-ctl-lg', 'h-ctl-sm').replace('text-[13px]', 'text-[12px]');
const signed = (v) => (v > 0 ? `+${Math.round(v)}` : `${Math.round(v)}`);
const FORMAT = { muffle: (v) => `${Math.round(v)}`, thin: (v) => `${Math.round(v)}`, bass: signed, treble: signed };

/**
 * @param {object} props
 * @param {object} props.clip - the sound (its `tone` and `keyframes`).
 * @param {number} props.start - its start on the timeline (keyframes count from it).
 * @param {(id: string, patch: object, options?: object) => void} props.update
 * @param {string} props.idPrefix - unique per kind of sound, for the controls' ids.
 */
export function ToneCard({ clip, start, update, idPrefix }) {
  const [open, setOpen] = useState(false);
  const keyed = hasToneKeyframes(clip);
  const time = usePlayheadTime(keyed);
  const tone = keyed ? toneAt(clip, time - start) : normalizeTone(clip.tone);
  const changedAnywhere = clipHasTone(clip);
  const preset = presetOf(tone);
  const summary = keyed ? 'Changes over time' : preset ? preset.label : isNeutralTone(tone) ? 'As recorded' : 'Changed';
  const write = (next, options) => update(clip.id, { tone: normalizeTone(next) }, options);
  const asRecorded = () => {
    const plain = withoutTone(clip);
    update(clip.id, { tone: undefined, keyframes: plain.keyframes }, { recordHistory: true });
  };

  return (
    <div
      className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-[var(--border-color)] p-2.5"
      id={`${idPrefix}-tone`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-semibold text-[var(--text-primary)]">Tone</span>
        <span className="flex-1 min-w-0 truncate text-[12px] text-[var(--text-secondary)] inline-flex items-center gap-1" id={`${idPrefix}-tone-summary`}>
          {keyed && <span className="text-[var(--accent-color)] inline-flex"><Icon name="keyframe" size={12} /></span>}
          {summary}
        </span>
        <button
          type="button" id={`${idPrefix}-tone-toggle`} aria-expanded={open}
          className={`${SMALL_BTN} px-3 shrink-0 inline-flex items-center gap-1.5`}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="sliders" size={14} />{open ? 'Done' : 'Change tone'}
        </button>
      </div>

      {open && (
        <>
          <p className={HINT}>
            How it sounds, not how loud. Start from one of these, then fine-tune.
            {keyed && ' The tone changes over time: a change here goes into a keyframe at the playhead.'}
          </p>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Starting points">
            {TONE_PRESETS.map((p) => (
              <button
                key={p.id} type="button" id={`${idPrefix}-tone-${p.id}`} aria-pressed={preset?.id === p.id}
                className={choiceChip(preset?.id === p.id)}
                onClick={() => write(p.tone, { recordHistory: true })}
              >{p.label}</button>
            ))}
          </div>
          {TONE_FIELDS.map((f) => (
            <GestureSlider
              key={f} id={`${idPrefix}-tone-${f}`} label={LABELS[f]} value={Math.round(tone[f])}
              min={RANGES[f][0]} max={RANGES[f][1]} step={1} format={FORMAT[f]}
              write={(v, o) => write({ ...tone, [f]: v }, o)}
            />
          ))}
          <p className={HINT}>Muffle: behind a wall or under water. Thin: through a phone or a radio.</p>
          <button
            type="button" id={`${idPrefix}-tone-reset`} disabled={!changedAnywhere && !keyed}
            className={`${SMALL_BTN} inline-flex items-center justify-center gap-1.5`}
            onClick={asRecorded}
          >
            <Icon name="reset" size={14} />As recorded
          </button>
        </>
      )}
    </div>
  );
}
