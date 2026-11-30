/**
 * MOTION for a picture or a shape (V2.6.3) — one gallery for any object with
 * a motion list (shared/motion): how it arrives, how it leaves as its time on
 * the timeline ends, and how it moves while it is on screen. Every card plays
 * its motion on the object itself (ObjectMotionThumb.jsx), so there is
 * nothing to imagine; picking one sets that slot of the object's motion list
 * (one Undo), and a duration control appears for it.
 *
 * The same component serves the Image and Shape panels — and anything that
 * gets a motion list later.
 */
import { ANIMATION_TYPES, EASING_TYPES } from '../../shared/captionAnimation.js';
import { getMotionPreset, listMotionPresets } from '../../shared/motion/presets.js';
import { ObjectMotionThumb } from './ObjectMotionThumb.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SELECT, titleCase } from './LayerInspectorControls.jsx';

// A loop's natural speed (seconds per cycle) — chosen per preset, since a
// shake wants to be fast and a float slow.
const LOOP_SECONDS = { float: 1.8, pulse: 1.3, sway: 2.2, shake: 0.7 };

const GROUPS = [
  {
    kind: 'entrance', title: 'Entrance',
    presets: ANIMATION_TYPES,
    defaults: () => ({ duration: 0.4, easing: 'ease-out' }),
    duration: { label: 'Duration', min: 0.1, max: 2 }
  },
  {
    kind: 'exit', title: 'Exit',
    presets: ['none', ...listMotionPresets('exit')],
    defaults: () => ({ duration: 0.4, easing: 'ease-in' }),
    duration: { label: 'Duration', min: 0.1, max: 2 }
  },
  {
    kind: 'loop', title: 'While on screen',
    presets: ['none', ...listMotionPresets('loop')],
    defaults: (preset) => ({ duration: LOOP_SECONDS[preset] ?? 1.5, easing: 'linear' }),
    duration: { label: 'One cycle', min: 0.3, max: 4 }
  }
];

const labelOf = (id) => (id === 'none' ? 'None' : getMotionPreset(id)?.label || titleCase(id));

/**
 * @param {object} props
 * @param {object} props.object - the image or shape layer
 * @param {'image'|'shape'} props.type
 * @param {string} props.idPrefix - 'img' | 'shape', for control ids
 * @param {(kind: string, fields: object, options?: object) => void} props.onSet - sets one motion slot
 * @param {Function} props.Slider - the panel's own slider (one Undo per drag)
 */
export function ObjectMotionGallery({ object, type, idPrefix, onSet, Slider }) {
  const slot = (kind) => (object.motions || []).find((m) => m.kind === kind) || null;

  return (
    <div className={CARD} id={`${idPrefix}-motion`}>
      <span className={SECTION_TITLE}>Motion</span>
      <p className={HINT}>Each card plays on your {type === 'image' ? 'picture' : 'shape'}. Pick how it arrives, leaves and moves while it is on screen.</p>
      {GROUPS.map((group) => {
        const current = slot(group.kind);
        const chosen = current?.preset || 'none';
        // Switching preset keeps a chosen duration — except a loop's, whose
        // natural speed belongs to the preset.
        const choose = (preset) => {
          if (preset === chosen) return;
          if (preset === 'none') { onSet(group.kind, { preset: 'none' }); return; }
          const keep = current && group.kind !== 'loop' ? { duration: current.duration, easing: current.easing } : group.defaults(preset);
          onSet(group.kind, { ...group.defaults(preset), ...keep, preset });
        };
        return (
          <div key={group.kind} className="flex flex-col gap-2" data-object-motion-group={group.kind}>
            <span className={GROUP_LABEL}>{group.title}</span>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={`${group.title} motion`}>
              {group.presets.map((preset) => {
                const on = preset === chosen;
                const motion = preset === 'none' ? null : { ...group.defaults(preset), preset, kind: group.kind };
                return (
                  <label
                    key={preset}
                    data-motion-preset={preset}
                    className={`flex flex-col gap-1 p-2 rounded-[var(--radius-sm)] border cursor-pointer transition-colors duration-150
                      bg-[var(--bg-input)] focus-within:outline-2 focus-within:outline-[var(--accent-color)]
                      ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
                  >
                    <input type="radio" name={`${idPrefix}-motion-${group.kind}`} value={preset} className="sr-only" checked={on} onChange={() => choose(preset)} />
                    <ObjectMotionThumb object={object} type={type} motion={motion} cardKey={`${group.kind}:${preset}`} />
                    <span className={`text-[12.5px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{labelOf(preset)}</span>
                  </label>
                );
              })}
            </div>
            {current && (
              <Slider
                id={`${idPrefix}-${group.kind}-duration`} layerId={object.id} label={group.duration.label}
                value={current.duration} min={group.duration.min} max={group.duration.max} step={0.05}
                format={(v) => `${v.toFixed(2)}s`} onLive={(v, o) => onSet(group.kind, { duration: v }, o)}
              />
            )}
            {current && group.kind === 'entrance' && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${idPrefix}-entrance-easing`} className={GROUP_LABEL}>Easing</label>
                <select id={`${idPrefix}-entrance-easing`} className={SELECT} value={current.easing} onChange={(e) => onSet('entrance', { easing: e.target.value })}>
                  {EASING_TYPES.map((easing) => <option key={easing} value={easing}>{titleCase(easing)}</option>)}
                </select>
              </div>
            )}
          </div>
        );
      })}
      <p className={HINT}>Entrances play from its start on the timeline, exits end with it.</p>
    </div>
  );
}
