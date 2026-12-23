/**
 * YOUR MOTIONS (V2.9.45, src/js/motionPresets.js): saving, replacing, deleting,
 * and reading back whatever storage holds, including damaged data and storage
 * that refuses.
 */
import assert from 'assert';

const box = new Map();
let blocked = false;
globalThis.localStorage = {
  getItem: (k) => { if (blocked) throw new Error('blocked'); return box.get(k) ?? null; },
  setItem: (k, v) => { if (blocked) throw new Error('blocked'); box.set(k, v); }
};
const P = await import('../src/js/motionPresets.js');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };

const moves = [{ kind: 'loop', preset: 'pulse', duration: 1.3 }, { kind: 'entrance', preset: 'pop', duration: 0.6, easing: 'ease-in' }];
ok(P.saveMotionPreset('  ', moves) === null && P.saveMotionPreset('Empty', []) === null, 'no name or no motion: not saved');
const a = P.saveMotionPreset('  My   pop ', moves);
ok(a.stored && a.preset.name === 'My pop', 'the name is tidied');
ok(a.preset.motions.map((m) => m.kind).join() === 'entrance,loop' && a.preset.motions[0].easing === 'ease-in', 'the whole list, its timing kept');
moves[1].duration = 9;
ok(P.listMotionPresets()[0].motions[0].duration === 0.6, 'a copy: editing the object later leaves it alone');
let heard = 0;
const off = P.subscribeMotionPresets(() => { heard += 1; });
const b = P.saveMotionPreset('MY POP', [{ kind: 'exit', preset: 'sink' }]);
ok(b.preset.id === a.preset.id && P.listMotionPresets().length === 1 && P.listMotionPresets()[0].motions[0].preset === 'sink', 'same name: replaced');
ok(heard === 1, 'the panel hears of it');
off();
ok(P.saveMotionPreset('x'.repeat(90), moves).preset.name.length === P.MOTION_PRESET_NAME_MAX, 'a long name is cut');
ok(P.readMotionPresets(JSON.parse(box.get('bhynd.motionPresets.v1'))).length === 2, 'stored, and read back');
P.deleteMotionPreset(b.preset.id);
ok(P.listMotionPresets().length === 1 && !box.get('bhynd.motionPresets.v1').includes('MY POP'), 'deleted');
const good = { id: 'g', name: 'Good', motions: [{ preset: 'pop' }, { preset: 'gone-in-a-later-version' }] };
const read = P.readMotionPresets([null, 4, { id: 'x' }, { id: 5, name: 'n', motions: moves }, { id: 'e', name: 'e', motions: [{ preset: 'nope' }] }, good, good]);
ok(read.length === 1 && read[0].motions.length === 1, 'damaged, unknown and repeated entries are dropped');
ok(P.readMotionPresets('junk').length === 0 && P.readMotionPresets(null).length === 0, 'not a list: none');
blocked = true;
const c = P.saveMotionPreset('Unsaved', [{ preset: 'pop' }]);
ok(c.stored === false && P.findMotionPreset('unsaved'), 'storage blocked: says so, still usable now');
console.log(`test_motion_presets: ${checks} checks passed`);
