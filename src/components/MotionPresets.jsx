/**
 * YOUR MOTIONS (V2.9.45): the top of the Motion card. Each saved motion plays,
 * whole, on the selected object; one click puts it on the object in place of
 * the motion it has (one Undo). Below, the object's motion is saved under a
 * name. See src/js/motionPresets.js.
 */
import { useState, useSyncExternalStore } from 'react';
import { getMotionPreset } from '../../shared/motion/presets.js';
import { normalizeMotionList } from '../../shared/motion/motion.js';
import { listMotionPresets, subscribeMotionPresets, saveMotionPreset, deleteMotionPreset, findMotionPreset, MOTION_PRESET_NAME_MAX } from '../js/motionPresets.js';
import { ObjectMotionThumb } from './ObjectMotionThumb.jsx';
import { GROUP_LABEL, HINT, SMALL_BTN } from './LayerInspectorControls.jsx';
import { RowActions } from './RowActions.jsx';
import { ConfirmDialog } from './ui/ConfirmDialog.jsx';

const describe = (motions) => motions.map((m) => getMotionPreset(m.preset)?.label || m.preset).join(' · ');
const keyOf = (motions) => JSON.stringify(normalizeMotionList(motions));

export function MotionPresets({ object, type, idPrefix, onApply }) {
  const presets = useSyncExternalStore(subscribeMotionPresets, listMotionPresets);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(null);
  const current = keyOf(object.motions);
  const hasMotion = current !== '[]';
  const replaces = findMotionPreset(name);

  const save = async () => {
    const saved = await saveMotionPreset(name, object.motions);
    if (!saved) return;
    setName('');
    setNote(saved.stored ? `Saved "${saved.preset.name}".` : 'This browser is not letting the app store anything, so it lasts only until you close the page.');
  };
  const confirmDelete = async () => {
    const p = asking;
    setAsking(null);
    await deleteMotionPreset(p.id);
    setNote(`Deleted "${p.name}". Objects already using it keep their motion.`);
  };

  return (
    <div className="flex flex-col gap-2" id={`${idPrefix}-motion-presets`}>
      <span className={GROUP_LABEL}>Your motions</span>
      {presets.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {presets.map((p) => {
            const on = keyOf(p.motions) === current;
            return (
              <div
                key={p.id} data-saved-motion={p.name}
                className={`relative rounded-[var(--radius-sm)] border bg-[var(--bg-input)] transition-colors duration-150
                  ${on ? 'border-[var(--accent-color)]' : 'border-[var(--border-color)] hover:border-[var(--border-color-hover)]'}`}
              >
                <button
                  type="button" aria-pressed={on} aria-label={`Use motion ${p.name}`}
                  onClick={() => { if (!on) onApply(p.motions); }}
                  className="flex flex-col gap-1 w-full p-2 text-left bg-transparent border-0 cursor-pointer rounded-[var(--radius-sm)] focus-visible:outline-2 focus-visible:outline-[var(--accent-color)]"
                >
                  <span className="block w-full"><ObjectMotionThumb object={object} type={type} motion={p.motions} cardKey={`saved:${p.id}`} /></span>
                  <span className={`block w-full truncate text-[12.5px] font-semibold ${on ? 'text-[var(--accent-color)]' : 'text-[var(--text-primary)]'}`}>{p.name}</span>
                  <span className="block w-full truncate text-[11px] text-[var(--text-muted)]" title={describe(p.motions)}>{describe(p.motions)}</span>
                </button>
                <span className="absolute top-0 right-0">
                  <RowActions onPicture label={`More actions for ${p.name}`} items={[
                    { label: 'Use this motion', icon: 'check', disabled: on, onSelect: () => onApply(p.motions) },
                    { label: 'Delete', icon: 'trash', danger: true, onSelect: () => setAsking(p) }
                  ]} />
                </span>
              </div>
            );
          })}
        </div>
      )}
      {hasMotion ? (
        <div className="flex gap-1.5">
          <input
            id={`${idPrefix}-motion-preset-name`} aria-label="Name for this motion" placeholder="Name this motion"
            value={name} maxLength={MOTION_PRESET_NAME_MAX}
            onChange={(e) => { setName(e.target.value); setNote(''); }}
            onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
            className="flex-1 min-w-0 h-ctl-sm px-2.5 bg-[var(--bg-input)] border border-[var(--border-color)] rounded-[var(--radius-sm)] text-[13px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-color)]"
          />
          <button type="button" id={`${idPrefix}-motion-preset-save`} disabled={!name.trim()} onClick={save} className={`${SMALL_BTN} px-3 disabled:opacity-40 disabled:cursor-default`}>
            {replaces ? 'Replace' : 'Save'}
          </button>
        </div>
      ) : (
        <p className={HINT}>{presets.length ? 'Click one to use it, or pick motions below to make another.' : 'Pick motions below, then save them here to reuse on anything, in any project.'}</p>
      )}
      <p role="status" className={note ? HINT : 'sr-only'}>{note}</p>
      <ConfirmDialog
        open={!!asking} id={`${idPrefix}-motion-delete-dialog`} danger
        title="Delete this motion?"
        message={asking ? `"${asking.name}" will be removed from this device. Objects that already use it keep their motion.` : ''}
        confirmLabel="Delete" onConfirm={confirmDelete} onCancel={() => setAsking(null)}
      />
    </div>
  );
}
