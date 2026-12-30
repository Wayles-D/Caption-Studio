/**
 * The voice's finished sound (V2.9.128), as the editor has it now: what the
 * server is doing about it and where the file to play is. Not part of the
 * project (that is videoVoice, shared/voicePolish.js): made again on opening.
 */
import { create } from 'zustand';

export const useVoiceStore = create(() => ({
  /** 'off' | 'working' | 'ready' | 'failed' */
  status: 'off',
  message: null,
  /** The video with its finished voice, to play; null plays it as recorded. */
  videoUrl: null,
  /** True for the video just opened: nothing on screen to keep the place of. */
  opening: true,
  /** Listening to it as recorded, to compare. */
  comparing: false,
  /** Adding a mic recording: null | 'sending' | 'matching' */
  micStep: null,
  /** What a track asks for (voice.js trackKey) → { status, url } for recordings on the Audio lane. */
  tracks: {}
}));
