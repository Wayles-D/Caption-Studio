/**
 * SUBJECT FLASH settings (V2.9.37, shared/cutEffects.js) — shown in the cut
 * card when Subject flash is chosen, for every cut or one cut: which tracked
 * objects flash, how many times, how they look, what covers the rest of the
 * frame, and the sound at the cut.
 *
 * The objects are the ones tracked in Objects. One with no exact shape yet
 * flashes as its tracked box; "Segment object" there gives it its shape.
 */
import { useState, useSyncExternalStore } from 'react';
import { appState, subscribe } from '../js/state.js';
import { getTrackedObjects } from '../js/components/objectEffects.js';
import { getSegmentationFor } from '../js/components/objectSegmentation.js';
import { SUBJECT_FLASH_SOUNDS, normalizeSubjectFlash } from '../../shared/cutEffects.js';
import { Icon } from './Icon.jsx';
import { HINT, GROUP_LABEL, SELECT, SMALL_BTN, TOGGLE_BTN_BASE, TOGGLE_BTN_ON, TOGGLE_BTN_OFF, GestureSlider, ColorRow, Choice } from './LayerInspectorControls.jsx';

const subscribeObjects = (onChange) => {
  const stops = ['objectTracks', 'objectSegmentations'].map((key) => subscribe(key, onChange));
  return () => stops.forEach((stop) => stop());
};
const objectsSignature = () => `${Object.keys(appState.objectTracks || {}).join('|')}#${Object.keys(appState.objectSegmentations || {}).length}`;

const openObjects = () => window.dispatchEvent(new CustomEvent('bhynd:open-tool', { detail: 'objects' }));

/**
 * @param {{ idPrefix: string, flash: object, write: (fields: object, options?: object) => void }} props
 *   `write({ flash: {...} })` merges into the cut's Subject flash settings.
 */
export function SubjectFlashSettings({ idPrefix, flash: raw, write }) {
  useSyncExternalStore(subscribeObjects, objectsSignature);
  const [openField, setOpenField] = useState(null);
  const flash = normalizeSubjectFlash(raw);
  const objects = getTrackedObjects();
  const set = (fields, options) => write({ flash: fields }, options);
  const picked = flash.objects.filter((k) => objects.some((o) => o.trackKey === k));
  const toggle = (trackKey) => {
    const next = picked.includes(trackKey) ? picked.filter((k) => k !== trackKey) : [...picked, trackKey];
    set({ objects: next });
  };
  const flashing = picked.length ? objects.filter((o) => picked.includes(o.trackKey)) : objects;
  const boxOnly = flashing.filter((o) => !getSegmentationFor(o.trackKey, appState.objectTracks[o.trackKey]));

  return (
    <div className="flex flex-col gap-3 pt-1" id={`${idPrefix}-flash`}>
      <span className={GROUP_LABEL}>What flashes</span>
      {objects.length === 0 ? (
        <div className="flex flex-col gap-2" id={`${idPrefix}-flash-no-objects`}>
          <p className={HINT}>Nothing is tracked yet. Open Objects, pick the person (or a car, or anything) and press Track object. Then it flashes at this cut.</p>
          <button type="button" className={`${SMALL_BTN} w-full`} onClick={openObjects}>Open Objects</button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="What flashes">
            {objects.map((o) => {
              const on = picked.includes(o.trackKey);
              return (
                <button
                  key={o.trackKey} type="button" aria-pressed={on} data-flash-object={o.trackKey}
                  className={`${TOGGLE_BTN_BASE} !flex-none px-3 inline-flex items-center gap-1.5 ${on ? TOGGLE_BTN_ON : TOGGLE_BTN_OFF}`}
                  onClick={() => toggle(o.trackKey)}
                >
                  {on && <Icon name="check" size={14} />}
                  {o.label}
                </button>
              );
            })}
          </div>
          <p className={HINT}>{picked.length ? 'Only the ones picked flash.' : 'None picked: every tracked object flashes.'}</p>
          {boxOnly.length > 0 && (
            <p className={HINT} id={`${idPrefix}-flash-box-only`}>
              {boxOnly.map((o) => o.label).join(', ')} {boxOnly.length === 1 ? 'flashes' : 'flash'} as a box for now. For the exact shape, select it in Objects and press Segment object.
            </p>
          )}
        </>
      )}

      <GestureSlider
        id={`${idPrefix}-flash-count`} label="Flashes" value={flash.flashes} min={1} max={8} step={1}
        format={(v) => `${v}×`} write={(flashes, o) => set({ flashes }, o)}
      />
      <GestureSlider
        id={`${idPrefix}-flash-brightness`} label="Colour on the object" value={flash.brightness} min={0} max={1} step={0.05}
        format={(v) => `${Math.round(v * 100)}%`} write={(brightness, o) => set({ brightness }, o)}
      />
      <p className={HINT}>100% turns the object solid in the flash colour (white: fully white). 0% shows it as filmed.</p>
      <GestureSlider
        id={`${idPrefix}-flash-opacity`} label="Cover the rest of the frame" value={flash.opacity} min={0} max={1} step={0.05}
        format={(v) => `${Math.round(v * 100)}%`} write={(opacity, o) => set({ opacity }, o)}
      />
      <div className="flex flex-col gap-1.5">
        <span className={GROUP_LABEL}>Look</span>
        <Choice
          idPrefix={`${idPrefix}-flash-look`} label="Look" value={flash.look}
          options={[{ value: 'lit', label: 'With a glow' }, { value: 'silhouette', label: 'Flat' }]}
          onChoose={(look) => set({ look })}
        />
      </div>
      <ColorRow id={`${idPrefix}-flash-color`} label="Flash colour" value={flash.color} openField={openField} setOpenField={setOpenField} apply={(hex, o) => set({ color: hex }, o)} />
      <ColorRow id={`${idPrefix}-flash-back`} label="Background colour" value={flash.backColor} openField={openField} setOpenField={setOpenField} apply={(hex, o) => set({ backColor: hex }, o)} />
      <label className="flex flex-col gap-1.5">
        <span className={GROUP_LABEL}>Sound at the cut</span>
        <select id={`${idPrefix}-flash-sound`} className={SELECT} value={flash.sound} onChange={(e) => set({ sound: e.target.value })}>
          {SUBJECT_FLASH_SOUNDS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </label>
    </div>
  );
}
