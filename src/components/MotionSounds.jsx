/**
 * SOUNDS WITH MOTION controls (V2.6.9; shared since V2.7.2) — on/off, the
 * whoosh into big words, and the gentle sounds to use (play to hear one,
 * tick to use it). In the Motion tool's Auto motion card and in Templates,
 * so a template's sounds can be changed right where it was applied. Every
 * change places the sounds again (src/js/components/autoMotion.js's
 * setMotionSounds) — one Undo; the creator's own sounds are never touched.
 */
import { useState, useSyncExternalStore } from 'react';
import { subscribe } from '../js/state.js';
import { useEditorStore } from '../store/editorStore.js';
import { setMotionSounds, motionSoundCount } from '../js/components/autoMotion.js';
import { GENTLE_SOUNDS, chosenGentleSounds } from '../../shared/motion/motionSounds.js';
import { getSoundDefinition } from '../../shared/soundRegistry.js';
import { previewSound } from '../js/components/audioEngine.js';
import { ToggleSwitch } from './ToggleSwitch.jsx';
import { HINT, GROUP_LABEL, SECONDARY_BTN } from './LayerInspectorControls.jsx';

export function MotionSounds() {
  const on = useEditorStore((s) => s.soundsWithMotion) !== false;
  const whoosh = !!useEditorStore((s) => s.motionWhoosh);
  const chosen = chosenGentleSounds(useEditorStore((s) => s.gentleSounds));
  const [open, setOpen] = useState(false);
  // Kept current here, so these controls work in any panel.
  const count = useSyncExternalStore((onChange) => subscribe('soundEvents', onChange), motionSoundCount);
  const toggle = (id) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    setMotionSounds({ gentleSounds: next.length ? next : chosen });
  };
  return (
    <div className="flex flex-col gap-2" id="motion-sounds">
      <div className="flex items-center justify-between gap-2">
        <span className={GROUP_LABEL}>Sounds with motion</span>
        <ToggleSwitch id="toggle-motion-sounds" checked={on} onChange={(e) => setMotionSounds({ soundsWithMotion: e.target.checked })} title="Gentle sounds where the motion lands" />
      </div>
      {on && (
        <>
          <p className={HINT}>
            A gentle sound as each keyword lands, from the sounds you choose{count ? ` — ${count} on the timeline` : ''}. Underlines and circles get a pen or marker stroke if you pick one.
          </p>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-[var(--text-secondary)]">Whoosh into big words</span>
            <ToggleSwitch id="toggle-motion-whoosh" checked={whoosh} onChange={(e) => setMotionSounds({ motionWhoosh: e.target.checked })} title="A soft whoosh that swells into each caption's big keyword" />
          </div>
          <button type="button" id="motion-sounds-choose" className={`${SECONDARY_BTN} px-3`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? 'Done choosing' : `Choose sounds (${chosen.length} chosen)`}
          </button>
          {open && (
            <div className="flex flex-col gap-1 max-h-64 overflow-y-auto pr-1" role="group" aria-label="Gentle sounds" id="motion-sounds-list">
              {GENTLE_SOUNDS.map((id) => {
                const picked = chosen.includes(id);
                const def = getSoundDefinition(id);
                return (
                  <div key={id} className="flex items-center gap-2" data-gentle-sound={id}>
                    <button
                      type="button" aria-label={`Play ${def.label}`} title={`Play ${def.label}`}
                      className="shrink-0 size-ctl-sm flex items-center justify-center rounded-full border border-[var(--border-color)] text-[var(--text-secondary)] bg-transparent cursor-pointer hover:border-[var(--accent-color)] hover:text-[var(--accent-color)]"
                      onClick={() => previewSound(id, def.defaultVolume)}
                    >
                      <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="5,3 19,12 5,21" /></svg>
                    </button>
                    <label className="flex flex-1 items-center gap-2 cursor-pointer text-[12px] text-[var(--text-primary)]">
                      <input type="checkbox" checked={picked} onChange={() => toggle(id)} className="accent-[var(--accent-color)]" />
                      {def.label}
                    </label>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
