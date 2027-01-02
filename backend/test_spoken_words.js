/**
 * WORDS ALREADY SAID, IN A MOTION (V2.9.148): shared/motionStudio/spoken.js
 * (picked words become text, each landing as it is said), rideOf in edit.js
 * (a drag's own timing as a few keys), and POST /api/upload/transcribe refusing
 * a recording that is not one of ours.
 */
import assert from 'assert';
import express from 'express';
import uploadRoute from './routes/uploadRoute.js';
import { addSpokenWords, spokenText, partSaying } from '../shared/motionStudio/spoken.js';
import { rideOf, followDrawnPath, findNode, nodeFrame, partSize } from '../shared/motionStudio/edit.js';
import { normalizeScene } from '../shared/motionStudio/scene.js';
import { normalizeMotionLayer } from '../shared/motionLayer.js';
import { LEAD } from '../shared/motionStudio/voice.js';

const near = (a, b, tol = 0.002) => Math.abs(a - b) <= tol;
const say = (from, line) => line.split(' ').map((w, i) => ({ w, t: from + i * 0.3, e: from + i * 0.3 + 0.25 }));
console.log('--- Words already said, in a motion ---');
{
  assert.strictEqual(spokenText(say(0, '“and achieve it,”')), 'and achieve it', 'the sentence\'s own marks stay behind');
  const long = spokenText(say(0, 'anybody who is creative can think of something'));
  assert.ok(long.split('\n').length === 4 && long.split('\n').every((l) => l.length <= 18), 'a long phrase reads in short lines');
  let scene = normalizeScene({ width: 1080, height: 1920, nodes: [] }); const ids = [];
  for (const line of [say(1, 'creative'), say(2, 'can think of something.'), say(4, 'and achieve it')]) { const r = addSpokenWords(scene, line); scene = r.scene; ids.push(r.id); }
  const kept = normalizeMotionLayer({ id: 'm', start: 0, end: 8, scene }).scene;
  const parts = ids.map((id) => findNode(kept, id));
  assert.ok(near(parts[0].textAnim.in.at[0], 1 - LEAD) && parts[1].textAnim.in.at.length === 4 && near(parts[1].textAnim.in.at[3], 2.9 - LEAD), 'each word at its own moment, kept through saving');
  const box = parts.map((nd) => ({ y: nd.transform.y, ...partSize(nd) }));
  box.forEach((a, i) => box.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.y - b.y) >= (a.h + b.h) / 2 - 1, 'never on top of each other')));
  box.forEach((b) => assert.ok(b.w <= 1080 && b.y - b.h / 2 > 0 && b.y + b.h / 2 < 1920, 'on the picture'));
  assert.ok(partSaying(kept, { t: 2.3 }) === ids[1] && partSaying(kept, { t: 3.5 }) === null, 'it knows which words are in');
  assert.strictEqual(addSpokenWords(scene, [{ w: ' ', t: 1, e: 1 }]).id, null);
  assert.ok(near(findNode(addSpokenWords(scene, [{ w: 'so', t: 0.02, e: 0.2 }]).scene, 'so').textAnim.in.at[0], 0), 'never before the motion starts');
  console.log('  ✓ short lines, their own moments, room for each, kept');

  // Waits, goes fast, pauses, goes slowly: the part does too.
  const drag = []; const x = (t) => (t < 0.5 ? 0 : t < 0.7 ? (t - 0.5) * 2000 : t < 1.2 ? 400 : t < 2.2 ? 400 + (t - 1.2) * 200 : 600);
  for (let t = 0; t <= 2.6; t += 1 / 60) drag.push({ t, x: 100 + x(t), y: 900 });
  const ride = rideOf(drag);
  assert.ok(near(ride.duration, 1.7, 0.06) && ride.keys.length <= 7, `${ride.duration.toFixed(2)} s, in ${ride.keys.length} keys`);
  const moved = followDrawnPath(kept, ids[0], 'M100,900 L700,900', 1, ride.duration, { ride }).scene;
  const at = (t) => nodeFrame(moved, ids[0], t).origin[0] - 100;
  assert.ok(Math.abs(at(1.2) - 400) < 40 && Math.abs(at(1.5) - 400) < 25 && Math.abs(at(2.2) - 510) < 45 && Math.abs(at(2.8) - 600) < 3, `as the hand went (${[1.2, 1.5, 2.2, 2.8].map((t) => at(t).toFixed(0))})`);
  assert.strictEqual(rideOf([{ t: 0, x: 1, y: 1 }, { t: 1, x: 1, y: 1 }]), null);
  console.log('  ✓ a drag keeps its speed and its pause, in a few keys');
}
{
  const app = express(); app.use(express.json()); app.use('/api/upload', uploadRoute);
  const server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  const ask = (body) => fetch(`http://127.0.0.1:${server.address().port}/api/upload/transcribe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => [r.status, (await r.json()).code]);
  for (const audio of ['../../etc/passwd', 'gone.mp3', { a: 1 }, null, '']) assert.deepStrictEqual(await ask({ audio }), [404, 'audio-missing'], `${JSON.stringify(audio)} is not a recording of ours`);
  assert.strictEqual((await ask({ baseName: '../x' }))[0], 400);
  server.close();
  console.log('  ✓ only recordings that were sent here are listened to');
}
console.log('\nAll spoken-word tests passed.');
process.exit(0);
