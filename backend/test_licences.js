/** ONLY WHAT WE MAY GIVE OUT (V2.9.141): every font and sound in the app, and what became of the ones taken out. */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GlobalFonts } from '@napi-rs/canvas';
import { FONT_REGISTRY, currentFontName, findFontByDisplayName, listFontGroups, listFontOptions, resolveFontFace } from '../shared/fontRegistry.js';
import { SOUND_REGISTRY, SOUND_IDS, currentSoundId, getSoundDefinition, isKnownSoundId, listSoundSections } from '../shared/soundRegistry.js';
import { SFX_SOUND_CATEGORIES, SOUND_PROFILES, withCurrentSounds } from '../shared/soundProfiles.js';
import { SUBJECT_FLASH_SOUNDS, normalizeSubjectFlash } from '../shared/cutEffects.js';
import { normalizeSoundEvent } from '../shared/audioTimeline.js';
import { motionTextFont } from '../shared/motionStudio/textFont.js';
import { registerBackendCanvasFonts } from './utils/graphicsFontLoader.js';

let n = 0; const ok = (v, m) => { assert.ok(v, m); n += 1; };
const here = path.dirname(fileURLToPath(import.meta.url)); const fonts = path.join(here, 'fonts'); const sounds = path.join(here, '../public/sounds');

// FONTS. Each file is used, and carries an open licence of its own or beside it.
const used = new Set(Object.values(FONT_REGISTRY).flatMap((f) => Object.values(f.faces).map((x) => x.file)));
const files = fs.readdirSync(fonts).filter((f) => /\.(ttf|otf|woff2?)$/i.test(f));
for (const f of files) ok(used.has(f), `${f} is in the registry`);
for (const f of used) {
  ok(files.includes(f), `${f} is there`);
  const raw = fs.readFileSync(path.join(fonts, f)); const text = raw.toString('latin1') + raw.toString('latin1').replaceAll('\0', '');
  ok(/Open Font License|openfontlicense|scripts\.sil\.org\/OFL|Apache License|apache\.org\/licenses/i.test(text), `${f}: an open licence, written in the file`);
  ok(!/personal use|trial/i.test(text), `${f}: not a trial or personal copy`);
}
const licences = fs.readdirSync(path.join(fonts, 'licences')); const plain = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
for (const [key, f] of Object.entries(FONT_REGISTRY)) ok(licences.some((l) => { const name = l.replace(/-(OFL|LICENSE)\.txt$/, ''); return plain(f.displayName).startsWith(name) || (key === 'archivoWide' && name === 'archivo'); }), `${f.displayName}: its licence text goes with it`);
for (const l of licences) ok(/SIL OPEN FONT LICENSE|Apache License/i.test(fs.readFileSync(path.join(fonts, 'licences', l), 'utf8')), `${l} is a licence`);
registerBackendCanvasFonts();
for (const f of Object.values(FONT_REGISTRY)) for (const face of Object.values(f.faces)) ok(GlobalFonts.has(face.familyName), `${face.familyName} loads for the export`);
const grouped = listFontGroups(); ok(!grouped.some((g) => g.label === 'More') && listFontOptions().length === Object.keys(FONT_REGISTRY).length && new Set(listFontOptions().map((o) => o.value)).size === listFontOptions().length, 'every font is in the picker, once');
for (const old of ['PP Editorial New', 'Druk Wide', 'Avant Garde', 'Ketchup Manis', 'Tempting', 'Dominates', 'Goldnic', 'Pocity', 'druk bold trial', "'PP Editorial New', serif"]) {
  ok(!listFontOptions().some((o) => o.value === old) && findFontByDisplayName(currentFontName(old)), `${old}: replaced`);
  ok(!resolveFontFace(old).usedFallback && files.includes(resolveFontFace(old).file), `${old}: an older project is still drawn`);
}
ok(motionTextFont({ font: 'PP Editorial New', weight: 400 }).italic && motionTextFont({ font: 'PP Editorial New', italic: false, weight: 800 }).family === 'Newsreader Heavy' && motionTextFont({ font: 'Anton' }).family === 'Anton', 'in scenes too');

// SOUNDS. Our own pack and the two flickers, nothing else.
const onDisk = fs.readdirSync(sounds);
ok(onDisk.every((f) => f.startsWith('bh-') || /^flicker v[12]\.mp3$/.test(f)), 'only our own sounds');
ok(SOUND_IDS.every((id) => onDisk.includes(SOUND_REGISTRY[id].file)) && ['flicker-1', 'flicker-2'].every((id) => SOUND_REGISTRY[id]), 'every sound is there, the flickers too');
const gone = ['tick', 'pop', 'click', 'notification', 'ding', 'sparkle', 'whatsapp-send', 'typing', 'typing-fast', 'whatsapp-type', 'iphone-typing', 'iphone-delete', 'whoosh', 'swipe', 'rewind', 'riser-metallic', 'riser-reverse', 'hit', 'shutter', 'cash', 'core-hit', 'tension', 'clock-ticking', 'clock-fast', 'sad-violin', 'this-is-the-end', 'a-few-moments-later', 'dexter', 'spiderman', 'let-him-cook', 'who-are-you', 'yep-thats-me', 'faaah', 'awww', 'romance', 'indian-song', 'netflix-intro', 'netflix-intro-long'];
for (const id of gone) ok(!SOUND_REGISTRY[id] && isKnownSoundId(id) && SOUND_REGISTRY[currentSoundId(id)]?.pack && getSoundDefinition(id).id === currentSoundId(id), `${id}: gone, and an older project plays one of ours`);
{ // A project saved with one: never silent, and what was chosen is kept.
  const doc = withCurrentSounds({ soundEvents: [{ id: 'a', soundId: 'riser-reverse', startTime: 4, trimStart: 3, duration: 2, volume: 0.3 }, { id: 'b', soundId: 'flicker-2', trimStart: 1, duration: 0.5 }], soundEventMapping: { hook: 'netflix-intro', topic: null } });
  ok(doc.soundEvents[0].soundId === 'rise-reverse-cymbal' && doc.soundEvents[0].trimStart === 0 && doc.soundEvents[0].duration === null && doc.soundEvents[0].startTime === 4 && doc.soundEvents[0].volume === 0.3, 'an old trim is let go');
  ok(doc.soundEvents[1].trimStart === 1 && doc.soundEvents[1].duration === 0.5 && doc.soundEventMapping.hook === 'cinematic-title' && doc.soundEventMapping.topic === null, 'the rest stays');
  ok(normalizeSoundEvent({ soundId: 'cash', trimStart: 9 }).soundId === 'object-coin' && normalizeSoundEvent({ soundId: 'cash', trimStart: 9 }).trimStart === 0, 'the export too');
  ok(normalizeSubjectFlash({ sound: 'shutter' }).sound === 'camera-shutter', 'a flash keeps its shutter');
}
ok(!isKnownSoundId('made-up') && !isKnownSoundId('toString') && SOUND_REGISTRY[getSoundDefinition('made-up').id], 'an unknown one is still unknown, and never silence');
const named = [...SFX_SOUND_CATEGORIES.flatMap((c) => [...c.sounds, ...(c.wordSounds || [])]), ...Object.values(SOUND_PROFILES).flatMap((p) => Object.values(p.mapping)).filter(Boolean), ...SUBJECT_FLASH_SOUNDS.map((s) => s.id).filter((id) => id !== 'none')];
for (const id of new Set(named)) ok(SOUND_REGISTRY[id], `${id}, placed by the app itself, is in the library`);
ok(listSoundSections().every((s) => s.groups.every((g) => g.sounds.length)), 'no empty groups');
console.log(`test_licences: ${n} checks passed`);
process.exit(0);
