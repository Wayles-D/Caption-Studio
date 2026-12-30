/**
 * YOUR VOICE (V2.9.128, src/js/components/voice.js): one press makes the
 * video's voice clear and full, one more hears it as it was; and a separate
 * mic recording, lined up with the video by itself.
 */
import { useRef } from 'react';
import { useAudioStore } from '../store/audioStore.js';
import { useVoiceStore } from '../store/voiceStore.js';
import * as voice from '../js/components/voice.js';
import { VOICE_LOOKS, normalizeVideoVoice, MIC_NUDGE_MAX } from '../../shared/voicePolish.js';
import { Choice, GestureSlider, SECONDARY_BTN, ICON_BTN } from './LayerInspectorControls.jsx';
import { ToggleSwitch } from './ToggleSwitch.jsx';
import { Icon } from './Icon.jsx';

const CARD = 'bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-md)] p-4 flex flex-col gap-3';
const TITLE = 'text-[13px] font-semibold tracking-[-0.01em] text-[var(--text-primary)]';
const HINT = 'text-[12px] text-[var(--text-muted)] m-0';
const CHOICES = [{ value: 'off', label: 'As recorded' }, ...VOICE_LOOKS.map((l) => ({ value: l.id, label: l.label }))];

/** Only the voice, on or off; and Natural, Rich, Radio, or as recorded: for the video's voice and for a track. */
export function VoiceLooks({ idPrefix, value, onChoose, alone, onAlone, columns = 2 }) {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <span className="text-[13px] font-medium text-[var(--text-primary)]">Only my voice</span>
        <ToggleSwitch id={`${idPrefix}-alone`} checked={!!alone} onChange={(e) => onAlone(e.target.checked)} title="Only my voice" />
      </div>
      <p className={HINT}>Takes out everything else: birds, cocks, dogs, car horns, generators, traffic. Other people talking stay.</p>
      <Choice idPrefix={idPrefix} label="Voice" columns={columns} value={value || 'off'} options={CHOICES} onChoose={(v) => onChoose(v === 'off' ? null : v)} />
      <p className={HINT}>{VOICE_LOOKS.find((l) => l.id === value)?.hint || 'Pick one and listen. You can always come back to how it was recorded.'}</p>
    </>
  );
}

const startedText = (mic) => {
  const s = Math.abs(mic.offset);
  const by = s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  if (s < 0.05) return 'It started together with the video.';
  return `Lined up: it started ${by} ${mic.offset > 0 ? 'before' : 'after'} the video.`;
};

export function VoiceCard({ onNotify }) {
  const current = normalizeVideoVoice(useAudioStore((s) => s.videoVoice));
  const { status, message, comparing, micStep } = useVoiceStore();
  const picker = useRef(null);
  const mic = current?.mic;

  const chooseFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = await voice.addMicRecording(file);
    onNotify?.(problem || 'Mic recording lined up with your video.');
  };
  const needsVideo = (fn) => (...args) => (voice.voiceAvailable() ? fn(...args) : onNotify?.('This works on your own videos, not on the demo.'));

  return (
    <div className={CARD} id="voice-card">
      <div className="flex items-center justify-between gap-2">
        <span className={TITLE}>Your voice</span>
        {status === 'ready' && (
          <button type="button" id="voice-compare" className={`${SECONDARY_BTN} px-3 shrink-0 whitespace-nowrap`} aria-pressed={comparing} onClick={() => voice.setVoiceComparing(!comparing)}>
            {comparing ? 'Hear it improved' : 'Hear the original'}
          </button>
        )}
      </div>
      <VoiceLooks idPrefix="voice-look" value={current?.look} onChoose={needsVideo(voice.setVoiceLook)} alone={current?.alone} onAlone={needsVideo(voice.setVoiceAlone)} />
      {status === 'working' && <p className={HINT} id="voice-status" role="status">Working on your voice… you can keep editing.</p>}
      {status === 'ready' && comparing && <p className={HINT} id="voice-status" role="status">This is the original. The export still uses the improved one.</p>}
      {status === 'failed' && (
        <div className="flex items-center justify-between gap-2">
          <p className={HINT} id="voice-status" role="alert">{message}</p>
          <button type="button" className={`${SECONDARY_BTN} px-3 shrink-0 whitespace-nowrap`} onClick={voice.retryVoice}>Try again</button>
        </div>
      )}

      <div className="border-t border-[var(--border-color)] pt-3 flex flex-col gap-3">
        <span className={TITLE}>Mic recorded separately</span>
        <input ref={picker} type="file" id="voice-mic-file" accept={voice.MIC_ACCEPT} className="hidden" onChange={chooseFile} />
        {mic ? (
          <>
            <div className="flex items-center gap-2">
              <span className="flex-1 min-w-0 truncate text-[12px] font-semibold text-[var(--text-primary)]" title={mic.name} id="voice-mic-name">{mic.name}</span>
              <button type="button" id="voice-mic-remove" className={ICON_BTN} aria-label="Remove the mic recording" title="Go back to the video's own sound" onClick={voice.removeMicRecording}><Icon name="trash" /></button>
            </div>
            <p className={HINT} id="voice-mic-where">{startedText(mic)} It is heard in place of the camera&apos;s sound.</p>
            <GestureSlider id="voice-mic-nudge" label="If your lips look off" value={Math.round(-mic.nudge * 1000)} min={-MIC_NUDGE_MAX * 1000} max={MIC_NUDGE_MAX * 1000} step={10}
              format={(v) => (v === 0 ? '0' : `${v > 0 ? '+' : ''}${v} ms`)} write={(v, options) => voice.nudgeMic(v / 1000, options)} />
          </>
        ) : (
          <>
            <p className={HINT}>Used another phone or recorder for your mic? Add that file. It is lined up with the video by itself, whichever you started first.</p>
            <button type="button" id="voice-mic-add" className={SECONDARY_BTN} disabled={!!micStep} onClick={needsVideo(() => picker.current?.click())}>
              {micStep === 'sending' ? 'Adding the recording…' : micStep === 'matching' ? 'Lining it up…' : 'Add the mic recording'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
