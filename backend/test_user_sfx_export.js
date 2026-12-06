/**
 * YOUR OWN SOUNDS AS SOUND EFFECTS (V2.9.28): a sound brought in through the
 * Media panel and placed as an SFX is a sound effect like the library's
 * (soundId `user:<assetId>`) — and the export mixes THAT file, the imported
 * one, at its time. Its name and length travel with it.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { AUDIO_UPLOADS_DIR, buildAudioMixGraph } from './utils/audioMixFilter.js';
import { normalizeSoundEvent, soundEventDuration } from '../shared/audioTimeline.js';
import { getSoundDefinition, userSoundId } from '../shared/soundRegistry.js';

console.log('--- Your own sounds as sound effects in the export ---');

const assetId = `test-user-sfx-${Date.now()}.mp3`;
fs.mkdirSync(AUDIO_UPLOADS_DIR, { recursive: true });
const file = path.join(AUDIO_UPLOADS_DIR, assetId);
fs.copyFileSync(path.resolve('../public/sounds/a-few-moments-later-sponge-bob-meme.mp3'), file);

try {
  const event = normalizeSoundEvent({ soundId: userSoundId(assetId), startTime: 2, userSound: { name: 'My whoosh.mp3', duration: 2.016 } });
  assert.strictEqual(event.soundId, userSoundId(assetId), 'it stays your sound (not swapped for a library one)');
  assert.strictEqual(getSoundDefinition(event.soundId).label, 'My whoosh.mp3', 'it keeps its own name');
  assert.ok(Math.abs(soundEventDuration(event) - 2.016) < 0.01, 'and its own length');
  console.log(`  ${event.soundId} → "${getSoundDefinition(event.soundId).label}", ${soundEventDuration(event).toFixed(3)} s`);

  const graph = buildAudioMixGraph({ soundEvents: [event], audioTracks: [] }, { duration: 6, hasSourceAudio: false, firstInputIndex: 1 });
  assert.ok(graph, 'the export builds an audio mix for it');
  assert.ok(graph.inputArgs.includes(file), `the mix takes the imported file itself (${file})`);
  assert.ok(graph.filterStages.some((s) => /adelay=2000\|2000/.test(s)), 'at its time (2 s)');
  console.log('✓ The export mixes your imported sound effect at its time');
} finally {
  fs.rmSync(file, { force: true });
}
console.log('\nAll user sound effect checks passed.');
