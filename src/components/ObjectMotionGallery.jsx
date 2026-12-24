/**
 * MOTION for a picture, a shape or a graphic (V2.6.3; Motion engine V2,
 * V2.9.31) — one gallery for any object with a motion list (shared/motion):
 * how it arrives, a moment of emphasis while it is on screen, how it leaves
 * as its time on the timeline ends, and how it moves the whole time. Every
 * card plays its motion on the object itself (ObjectMotionThumb.jsx), so
 * there is nothing to imagine; picking one sets that slot of the object's
 * motion list (one Undo), and its timing controls appear: duration, easing
 * (EasingPicker.jsx: every curve, a custom bezier, a spring) and, for an
 * emphasis, how long after it appears it plays.
 *
 * The same component serves the Image, Shape and Graphic panels — and
 * anything that gets a motion list later.
 */
import { useState } from 'react';
import { getMotionPreset, listMotionPresets } from '../../shared/motion/presets.js';
import { ObjectMotionThumb } from './ObjectMotionThumb.jsx';
import { MotionPresets } from './MotionPresets.jsx';
import { EasingPicker } from './EasingPicker.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, titleCase } from './LayerInspectorControls.jsx';
import { FavouriteStar, FavouritesRow } from './FavouriteStar.jsx';
import { useFavouriteIds } from '../store/favouritesStore.js';

// A loop's natural speed (seconds per cycle) — chosen per preset, since a
// shake wants to be fast and a float slow.
const LOOP_SECONDS = { float: 1.8, pulse: 1.3, sway: 2.2, shake: 0.7, wiggle: 1.2, spin: 2.5, bob: 0.9, breathe: 2.6, pendulum: 2, 'heartbeat-loop': 1.2, 'jelly-loop': 1.1 };
// An emphasis' natural length.
const EMPHASIS_SECONDS = { punch: 0.4, flash: 0.6, wobble: 0.9, jello: 0.9, 'rubber-band': 0.8, tada: 1, heartbeat: 1.1, swing: 1, 'shake-x': 0.8, bounce: 0.9 };
// How many cards a group shows before "Show all".
const FIRST = 6;

const GROUPS = [
  {
    kind: 'entrance', title: 'Entrance',
    presets: ['none', ...listMotionPresets('entrance')],
    defaults: () => ({ duration: 0.4, easing: 'ease-out' }),
    duration: { label: 'Duration', min: 0.1, max: 2 },
    easing: true
  },
  {
    kind: 'emphasis', title: 'Emphasis',
    presets: ['none', ...listMotionPresets('emphasis')],
    defaults: (preset) => ({ duration: EMPHASIS_SECONDS[preset] ?? 0.8, easing: 'linear', delay: 0.6 }),
    duration: { label: 'Duration', min: 0.2, max: 3 },
    easing: true,
    delay: true
  },
  {
    kind: 'exit', title: 'Exit',
    presets: ['none', ...listMotionPresets('exit')],
    defaults: () => ({ duration: 0.4, easing: 'ease-in' }),
    duration: { label: 'Duration', min: 0.1, max: 2 },
    easing: true
  },
  {
    kind: 'loop', title: 'While on screen',
    presets: ['none', ...listMotionPresets('loop')],
    defaults: (preset) => ({ duration: LOOP_SECONDS[preset] ?? 1.5, easing: 'linear' }),
    duration: { label: 'One cycle', min: 0.3, max: 6 }
  }
];

const NOUN = { image: 'picture', shape: 'shape', graphic: 'graphic' };
const labelOf = (id) => (id === 'none' ? 'None' : getMotionPreset(id)?.label || titleCase(id));

const currentOf = (object, group) => (object.motions || []).find((m) => m.kind === group.kind) || null;

/**
 * Puts `preset` in its group's slot. Switching preset keeps a chosen
 * duration and easing — except a loop's or an emphasis' length, which belongs
 * to the preset.
 */
function chooseIn(group, object, onSet, preset) {
  const current = currentOf(object, group);
  if (preset === (current?.preset || 'none')) return;
  if (preset === 'none') { onSet(group.kind, { preset: 'none' }); return; }
  const keep = current
    ? { easing: current.easing, ...(group.kind === 'entrance' || group.kind === 'exit' ? { duration: current.duration } : {}), ...(current.delay != null ? { delay: current.delay } : {}) }
    : {};
  onSet(group.kind, { ...group.defaults(preset), ...keep, preset });
}

/** One motion to pick, playing on the object, with its star (V2.9.59). */
function MotionCard({ group, preset, object, type, name, on, onChoose, label = labelOf(preset), data = {} }) {
  const motion = preset === 'none' ? null : { ...group.defaults(preset), ...(group.kind === 'emphasis' ? { delay: 0.5 } : {}), preset, kind: group.kind };
  return (
    <div className="relative">
      <label
        {...data}
        className={`flex flex-col gap-1 p-2 h-full rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
          bg-[var(--bg-input)] focus-within:outline-2 focus-within:outline-[var(--accent-color)]
          ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
      >
        <input type="radio" name={name} value={preset} className="sr-only" checked={on} onChange={onChoose} />
        <ObjectMotionThumb object={object} type={type} motion={motion} cardKey={`${group.kind}:${preset}`} />
        <span className={`text-[12.5px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{label}</span>
      </label>
      {preset !== 'none' && <FavouriteStar kind="motion" id={`${group.kind}:${preset}`} name={`${group.title}: ${labelOf(preset)}`} />}
    </div>
  );
}

function MotionGroup({ group, object, type, idPrefix, onSet, Slider }) {
  const current = currentOf(object, group);
  const chosen = current?.preset || 'none';
  // Open from the start when the chosen card would otherwise be hidden.
  const [all, setAll] = useState(() => group.presets.indexOf(chosen) >= FIRST);
  // A saved motion (V2.9.45) can choose a card past the first ones: it is shown too.
  const shown = all ? group.presets : group.presets.filter((p, i) => i < FIRST || p === chosen);
  const choose = (preset) => chooseIn(group, object, onSet, preset);
  const span = Math.max(0.5, (object.end ?? 0) - (object.start ?? 0));

  return (
    <div className="flex flex-col gap-2" data-object-motion-group={group.kind}>
      <span className={GROUP_LABEL}>{group.title}</span>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={`${group.title} motion`}>
        {shown.map((preset) => (
          <MotionCard
            key={preset} group={group} preset={preset} object={object} type={type} on={preset === chosen}
            name={`${idPrefix}-motion-${group.kind}`} onChoose={() => choose(preset)} data={{ 'data-motion-preset': preset }}
          />
        ))}
      </div>
      {group.presets.length > FIRST && (
        <button
          type="button" aria-expanded={all} data-motion-show-all={group.kind}
          onClick={() => setAll((v) => !v)}
          className="self-start bg-transparent border-0 p-0 text-[12px] font-semibold text-[var(--accent-color)] cursor-pointer hover:underline"
        >
          {all ? 'Show fewer' : `Show all ${group.presets.length - 1}`}
        </button>
      )}
      {current && (
        <Slider
          id={`${idPrefix}-${group.kind}-duration`} layerId={object.id} label={group.duration.label}
          value={current.duration} min={group.duration.min} max={group.duration.max} step={0.05}
          format={(v) => `${v.toFixed(2)}s`} onLive={(v, o) => onSet(group.kind, { duration: v }, o)}
        />
      )}
      {current && group.delay && (
        <Slider
          id={`${idPrefix}-${group.kind}-delay`} layerId={object.id} label="Plays after"
          value={Math.min(current.delay ?? 0, span)} min={0} max={Number(span.toFixed(2))} step={0.05}
          format={(v) => `${v.toFixed(2)}s`} onLive={(v, o) => onSet(group.kind, { delay: v }, o)}
        />
      )}
      {current && group.easing && (
        <EasingPicker id={`${idPrefix}-${group.kind}-easing`} value={current.easing} onChange={(easing) => onSet(group.kind, { easing })} />
      )}
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.object - the image, shape or graphic layer
 * @param {'image'|'shape'|'graphic'} props.type
 * @param {string} props.idPrefix - 'img' | 'shape' | 'gfx', for control ids
 * @param {(kind: string, fields: object, options?: object) => void} props.onSet - sets one motion slot
 * @param {(motions: object[]) => void} props.onApply - puts a whole saved motion list on the object (one Undo)
 * @param {Function} props.Slider - the panel's own slider (one Undo per drag)
 */
export function ObjectMotionGallery({ object, type, idPrefix, onSet, onApply, Slider }) {
  // FAVOURITES (V2.9.59): starred motions of every kind, first; each still goes in its own slot.
  const starred = useFavouriteIds('motion').map((key) => {
    const [kind, preset] = key.split(':');
    const group = GROUPS.find((g) => g.kind === kind);
    return group && group.presets.includes(preset) ? { group, preset } : null;
  }).filter(Boolean);
  return (
    <div className={CARD} id={`${idPrefix}-motion`}>
      <span className={SECTION_TITLE}>Motion</span>
      <p className={HINT}>Each card plays on your {NOUN[type] || 'object'}. Pick how it arrives, a moment of emphasis, how it leaves and how it moves while it is on screen.</p>
      <FavouritesRow id={`${idPrefix}-motion-favourites`} count={starred.length}>
        {starred.map(({ group, preset }) => (
          <MotionCard
            key={`${group.kind}:${preset}`} group={group} preset={preset} object={object} type={type}
            on={currentOf(object, group)?.preset === preset} name={`${idPrefix}-motion-fav-${group.kind}`}
            label={`${group.title}: ${labelOf(preset)}`} onChoose={() => chooseIn(group, object, onSet, preset)}
            data={{ 'data-favourite-motion': `${group.kind}:${preset}` }}
          />
        ))}
      </FavouritesRow>
      <MotionPresets key={object.id} object={object} type={type} idPrefix={idPrefix} onApply={onApply} />
      {GROUPS.map((group) => (
        <MotionGroup key={group.kind} group={group} object={object} type={type} idPrefix={idPrefix} onSet={onSet} Slider={Slider} />
      ))}
      <p className={HINT}>Entrances play from its start on the timeline, exits end with it.</p>
    </div>
  );
}
