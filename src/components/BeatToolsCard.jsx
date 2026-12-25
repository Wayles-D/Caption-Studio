/**
 * EDIT TO THE BEAT (V2.9.67): the beat tools (src/js/components/beatEdits.js)
 * in one card under the Rhythm card. Pick the part of the video and how
 * often, then press a tool: zoom, shake, flash, a sound, keyword pops or
 * pictures, each on the beats. Everything a tool makes is an ordinary item
 * (keyframes, a layer, sounds, pictures) and one Undo takes it away.
 */
import { useEffect, useRef, useState } from 'react';
import { subscribe } from '../js/state.js';
import { useSpanStore } from '../store/spanStore.js';
import { getTimelineTime } from '../js/timelineClock.js';
import * as rhythm from '../js/components/rhythm.js';
import * as beats from '../js/components/beatEdits.js';
import { BEAT_EVERY, BEAT_STRENGTHS } from '../../shared/rhythm/beatEdits.js';
import { SOUND_REGISTRY } from '../../shared/soundRegistry.js';
import { IMAGE_ACCEPT } from '../../shared/imageLayer.js';
import { SpanControl } from './SpanControl.jsx';
import { Icon } from './Icon.jsx';
import { CARD, SECTION_TITLE, HINT, GROUP_LABEL, SELECT, SECONDARY_BTN, Choice, Toggle } from './LayerInspectorControls.jsx';

// Sounds that suit a hit on the beat, in the order offered (only those this build has).
const BEAT_SOUNDS = ['impact-punch', 'impact-slam', 'impact-boom', 'whoosh-fast', 'whoosh-whip', 'cinematic-hit', 'camera-shutter', 'pop-punch', 'micro-snap', 'device-mouse-click']
  .filter((id) => SOUND_REGISTRY[id]);

const NOUN = { zoom: ['zoom', 'zooms'], shake: ['shake', 'shakes'], flash: ['flash', 'flashes'], sounds: ['sound', 'sounds'], pops: ['keyword pop', 'keyword pops'], pictures: ['picture', 'pictures'] };

export function BeatToolsCard() {
  // Redraw when the beats arrive or the video changes (same as the Rhythm card).
  const [, force] = useState(0);
  useEffect(() => subscribe('*', () => force((n) => n + 1)), []);
  const choice = useSpanStore((s) => s.byKey[beats.BEAT_SPAN_KEY]);
  const span = beats.beatSpan(choice);
  const [every, setEvery] = useState('beat');
  const [strength, setStrength] = useState('medium');
  const [soundId, setSoundId] = useState(BEAT_SOUNDS[0] || '');
  const [fill, setFill] = useState(true);
  const [loop, setLoop] = useState(false);
  const [busy, setBusy] = useState(null);
  const [status, setStatus] = useState(null); // { ok, text }
  const fileRef = useRef(null);
  const info = rhythm.describeRhythm();
  const ready = info.state === 'ready';
  const inPart = ready && !span.error ? beats.beatTimes(span, every).length : 0;

  const run = async (tool, fn) => {
    if (busy) return;
    if (span.error) { setStatus({ ok: false, text: span.error }); return; }
    setBusy(tool); setStatus(null);
    const result = await fn({ span, every, strength });
    setBusy(null);
    if (!result.ok) { setStatus({ ok: false, text: result.problem }); return; }
    const [one, many] = NOUN[tool];
    setStatus({ ok: true, text: `Added ${result.count} ${result.count === 1 ? one : many}. Undo takes them all away.` });
  };
  const tool = (id, icon, label, fn) => (
    <button type="button" id={`beat-${id}`} disabled={!ready || !!busy} aria-busy={busy === id}
      className={`${SECONDARY_BTN} inline-flex shrink-0 items-center justify-center gap-1.5 px-3`} onClick={() => run(id, fn)}>
      <Icon name={icon} size={14} /> {busy === id ? 'Adding…' : label}
    </button>
  );

  return (
    <div className={CARD} id="beat-tools">
      <span className={SECTION_TITLE}>Edit to the beat</span>
      <p className={HINT}>
        Zooms, shakes, flashes, sounds and pictures that land on the beats found above. Pick the part and how often, then press a tool.
      </p>
      {!ready && <p className={HINT} id="beat-tools-wait">Find the rhythm first: the beats come from the Rhythm card above.</p>}
      <SpanControl idPrefix="beat" storeKey={beats.BEAT_SPAN_KEY} span={span} wholeLabel="Whole video"
        ariaLabel="Which part of the video the beat tools cover" nowTime={getTimelineTime} />
      {ready && !span.error && <p className={HINT} id="beat-count">{inPart} {inPart === 1 ? 'beat' : 'beats'} in this part at this setting.</p>}
      <span className={GROUP_LABEL}>How often</span>
      <Choice idPrefix="beat-every" label="How often" columns={3} value={every} onChoose={setEvery}
        options={BEAT_EVERY.map((o) => ({ value: o.id, label: o.label }))} />
      <span className={GROUP_LABEL}>How strong</span>
      <Choice idPrefix="beat-strength" label="How strong" columns={3} value={strength} onChoose={setStrength}
        options={BEAT_STRENGTHS.map((o) => ({ value: o.id, label: o.label }))} />

      <div className="grid grid-cols-3 gap-2">
        {tool('zoom', 'zoom-in', 'Zoom', beats.beatZoom)}
        {tool('shake', 'shake', 'Shake', beats.beatShake)}
        {tool('flash', 'flash', 'Flash', beats.beatFlash)}
      </div>

      <span className={GROUP_LABEL}>A sound on each beat</span>
      <div className="flex gap-2">
        <select id="beat-sound" className={`${SELECT} min-w-0 flex-1`} value={soundId} onChange={(e) => setSoundId(e.target.value)} aria-label="Which sound">
          {BEAT_SOUNDS.map((id) => <option key={id} value={id}>{SOUND_REGISTRY[id].label}</option>)}
        </select>
        {tool('sounds', 'sound', 'Add', (o) => beats.beatSounds({ ...o, soundId }))}
      </div>

      <span className={GROUP_LABEL}>Captions</span>
      {tool('pops', 'keyword', 'Keywords on a beat slam in', beats.beatKeywordPops)}

      <span className={GROUP_LABEL}>Pictures on the beat</span>
      <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple className="hidden" id="beat-pictures-file"
        onChange={(e) => { const files = [...(e.target.files || [])]; e.target.value = ''; if (files.length) run('pictures', (o) => beats.beatPictures(files, { ...o, fill, loop })); }} />
      <Toggle id="beat-fill" label="Fill the screen" on={fill} onChange={setFill} />
      <Toggle id="beat-loop" label="Repeat them to the end of the part" on={loop} onChange={setLoop} />
      <button type="button" id="beat-pictures" disabled={!ready || !!busy} aria-busy={busy === 'pictures'}
        className={`${SECONDARY_BTN} inline-flex items-center justify-center gap-1.5`} onClick={() => fileRef.current?.click()}>
        <Icon name="media" size={14} /> {busy === 'pictures' ? 'Adding the pictures…' : 'Pick pictures'}
      </button>
      <p className={HINT}>Each picture shows for one beat (or two, or a bar) and punches in, in the order you pick them.</p>

      {status && (
        <p id="beat-status" role={status.ok ? 'status' : 'alert'} className={`text-[12px] m-0 ${status.ok ? 'text-[var(--text-secondary)]' : 'text-[var(--error)]'}`}>{status.text}</p>
      )}
    </div>
  );
}
