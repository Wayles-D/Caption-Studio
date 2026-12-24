/**
 * YOUR MOTIONS (V2.9.45, src/js/motionPresets.js): saving, replacing, deleting,
 * and reading back whatever storage holds, including damaged data and storage
 * that refuses. Since V2.9.59 they are kept in the device library
 * (src/js/deviceLibrary.js), and motions saved before in localStorage are
 * moved there once.
 */
import assert from 'assert';

// localStorage, holding two motions saved before V2.9.59 (one damaged).
const box = new Map([['bhynd.motionPresets.v1', JSON.stringify([
  { id: 'old1', name: 'Old pop', motions: [{ kind: 'entrance', preset: 'pop' }] },
  { id: 'bad', name: '', motions: [] }
])]]);
let localBlocked = false;
globalThis.localStorage = {
  getItem: (k) => { if (localBlocked) throw new Error('blocked'); return box.get(k) ?? null; },
  setItem: (k, v) => { if (localBlocked) throw new Error('blocked'); box.set(k, v); },
  removeItem: (k) => { box.delete(k); }
};

// The device library (IndexedDB in the browser).
const device = new Map();
let refuse = false;
const D = await import('../src/js/deviceLibrary.js');
D.setDeviceStorage({
  list: async (kind) => [...device.values()].filter((v) => v.kind === kind).map((v) => v.item),
  put: async (kind, item) => { if (refuse) return false; device.set(`${kind}|${item.id}`, { kind, item: JSON.parse(JSON.stringify(item)) }); return true; },
  remove: async (kind, id) => { device.delete(`${kind}|${id}`); }
});
const P = await import('../src/js/motionPresets.js');
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks += 1; };

// The move from localStorage.
await P.motionPresetsReady();
ok(P.listMotionPresets().map((p) => p.name).join() === 'Old pop', 'a motion saved before is moved over; a damaged one is not');
ok(device.has('motion|old1'), 'kept in the device library');
ok(!box.has('bhynd.motionPresets.v1'), 'the old copy goes once all of it was kept');

const moves = [{ kind: 'loop', preset: 'pulse', duration: 1.3 }, { kind: 'entrance', preset: 'pop', duration: 0.6, easing: 'ease-in' }];
ok(await P.saveMotionPreset('  ', moves) === null && await P.saveMotionPreset('Empty', []) === null, 'no name or no motion: not saved');
const a = await P.saveMotionPreset('  My   pop ', moves);
ok(a.stored && a.preset.name === 'My pop', 'the name is tidied');
ok(a.preset.motions.map((m) => m.kind).join() === 'entrance,loop' && a.preset.motions[0].easing === 'ease-in', 'the whole list, its timing kept');
moves[1].duration = 9;
ok(P.findMotionPreset('my pop').motions[0].duration === 0.6, 'a copy: editing the object later leaves it alone');
let heard = 0;
const off = P.subscribeMotionPresets(() => { heard += 1; });
const b = await P.saveMotionPreset('MY POP', [{ kind: 'exit', preset: 'sink' }]);
ok(b.preset.id === a.preset.id && P.listMotionPresets().length === 2 && P.findMotionPreset('my pop').motions[0].preset === 'sink', 'same name: replaced');
ok(heard >= 1, 'the panel hears of it');
off();
ok((await P.saveMotionPreset('x'.repeat(90), moves)).preset.name.length === P.MOTION_PRESET_NAME_MAX, 'a long name is cut');
ok([...device.values()].filter((v) => v.kind === 'motion').length === 3, 'stored on the device');
await P.deleteMotionPreset(b.preset.id);
ok(!P.findMotionPreset('my pop') && !device.has(`motion|${b.preset.id}`), 'deleted');
const good = { id: 'g', name: 'Good', motions: [{ preset: 'pop' }, { preset: 'gone-in-a-later-version' }] };
const read = P.readMotionPresets([null, 4, { id: 'x' }, { id: 5, name: 'n', motions: moves }, { id: 'e', name: 'e', motions: [{ preset: 'nope' }] }, good, good]);
ok(read.length === 1 && read[0].motions.length === 1, 'damaged, unknown and repeated entries are dropped');
ok(P.readMotionPresets('junk').length === 0 && P.readMotionPresets(null).length === 0, 'not a list: none');
refuse = true;
const c = await P.saveMotionPreset('Unsaved', [{ preset: 'pop' }]);
ok(c.stored === false && P.findMotionPreset('unsaved'), 'storage refuses: says so, still usable now');
console.log(`test_motion_presets: ${checks} checks passed`);
