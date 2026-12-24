/**
 * YOUR OWN STYLES (V2.9.59, shared/userStyles.js): what is kept from a
 * project, and how a stored style is read back safely (unknown settings
 * dropped, missing fonts and looks reported in plain words, damaged parts
 * repaired), with the names checked the way the save form checks them.
 */
import assert from 'assert';
import {
  STYLE_PART_IDS, STYLE_NAME_MAX, cleanStyleName, sameStyleName,
  captureStyleParts, readUserStyle, describeStyleParts, styleAsLook
} from '../shared/userStyles.js';
import { CREATOR_PROFILES } from '../shared/captionConfig.js';

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`  ok  ${name}`); };

const KEYS = ['fontFamily', 'fontSize', 'currentPreset', 'animationMode', 'theme', 'captionTemplate', 'editStyle', 'myStyle', 'cameraMove'];
const preset = Object.keys(CREATOR_PROFILES)[0];
const project = {
  fontSize: 64, currentPreset: preset, animationMode: 'word', theme: 'dark', captionTemplate: 'stack', editStyle: 'creator', myStyle: 'x',
  soundsWithMotion: true, gentleSounds: [], motionWhoosh: false, soundSource: 'both',
  cutEffects: { all: { type: 'glitch', duration: 0.3 }, bySegment: { a: { type: 'flash' } } },
  cameraMove: 'punch', cameraStrength: 'strong',
  videoTransform: { scale: 1.2, grade: { amount: 80, basic: { contrast: 25 } } }
};

console.log('Your styles');

check('names are tidied, capped and compared without case', () => {
  assert.equal(cleanStyleName('  My   reels '), 'My reels');
  assert.equal(cleanStyleName(null), '');
  assert.equal(cleanStyleName('x'.repeat(80)).length, STYLE_NAME_MAX);
  assert.ok(sameStyleName('my REELS', ' My reels'));
  assert.ok(!sameStyleName('Reels', 'Reels 2'));
});

check('every part is captured; the caption part holds only the caption look', () => {
  const parts = captureStyleParts(project, KEYS);
  assert.deepEqual(Object.keys(parts), STYLE_PART_IDS);
  assert.deepEqual(parts.captions, { fontSize: 64, currentPreset: preset, animationMode: 'word' });
  assert.deepEqual(parts.sounds, { soundsWithMotion: true, gentleSounds: [], motionWhoosh: false, soundSource: 'both' });
  assert.deepEqual(parts.cuts, { cut: { type: 'glitch', duration: 0.3 }, cameraMove: 'punch', cameraStrength: 'strong' });
  assert.equal(parts.colour.basic.contrast, 25);
});

check('only the ticked parts are captured, and they are copies', () => {
  const parts = captureStyleParts(project, KEYS, ['colour']);
  assert.deepEqual(Object.keys(parts), ['colour']);
  parts.colour.basic.contrast = 99;
  assert.equal(project.videoTransform.grade.basic.contrast, 25);
  assert.equal(captureStyleParts({}, KEYS, ['colour']).colour, null, 'no grade: the style takes the colour off');
});

check('a stored style is read back, repaired and described', () => {
  const raw = { id: 's1', name: ' Reels ', created: 5, base: { template: 'stack' }, parts: captureStyleParts(project, KEYS) };
  const { style, missing } = readUserStyle(raw, KEYS);
  assert.equal(style.name, 'Reels');
  assert.equal(style.updated, 5);
  assert.deepEqual(missing, []);
  assert.equal(style.parts.cuts.cut.type, 'glitch');
  assert.equal(describeStyleParts(style), 'Captions, Sounds, Cuts and camera, Colour');
  const look = styleAsLook(style);
  assert.equal(look.label, 'Reels');
  assert.equal(look.settings.cameraMove, 'punch');
  assert.equal(look.settings.fontSize, 64);
});

check('unknown settings are dropped; a missing font or look is said in plain words', () => {
  const raw = { id: 's2', name: 'Old', parts: { captions: { fontSize: 40, fontFamily: 'No Such Font 123', currentPreset: 'gone-look', laterSetting: 1, theme: 'light' } } };
  const { style, missing } = readUserStyle(raw, KEYS);
  assert.deepEqual(style.parts.captions, { fontSize: 40 });
  assert.deepEqual(missing, ['its caption look', 'the font No Such Font 123']);
});

check('damaged parts are repaired; nothing usable is not a style', () => {
  const { style } = readUserStyle({ id: 's3', name: 'Odd', parts: { cuts: { cut: null, cameraMove: 'spin', cameraStrength: 'huge' }, sounds: { soundSource: 'nowhere', motionWhoosh: 'yes' } } }, KEYS);
  assert.deepEqual(style.parts.cuts, { cut: null, cameraMove: 'none', cameraStrength: 'medium' });
  assert.equal(style.parts.sounds, undefined);
  assert.equal(readUserStyle({ id: 's4', name: 'Empty', parts: {} }, KEYS), null);
  assert.equal(readUserStyle({ id: 's5', name: '  ', parts: { colour: null } }, KEYS), null);
  assert.equal(readUserStyle({ name: 'No id', parts: { colour: null } }, KEYS), null);
  assert.equal(readUserStyle('junk', KEYS), null);
});

console.log(`\n${passed} checks passed`);
