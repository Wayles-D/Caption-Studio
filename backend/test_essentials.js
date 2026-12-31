/**
 * THE EVERYDAY THINGS (V2.9.139): subtitle files, music under talk (measured in
 * a real mix), words spelled your way, the language told to the listener, and a
 * cover that is the export's own frame.
 */
import assert from 'assert';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpeg from 'ffmpeg-static';
import { wordsOnTimeline, subtitleCues, toSrt, toVtt, toPlainText, LINE } from '../shared/subtitles.js';
import { resolveSegments } from '../shared/timelineMap.js';
import { joinTalk, normalizeDuck, duckGain, duckPoints, duckExpression, DUCK_DOWN, DUCK_UP } from '../shared/ducking.js';
import { respell, spellingFrom, wordsToFix, cleanSpellings, spellWords, spellingHint } from '../shared/spelling.js';
import { cleanLanguage, CAPTION_LANGUAGES } from '../shared/captionLanguages.js';
import { normalizeAudioTimeline } from '../shared/audioTimeline.js';

let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks += 1; }; const same = (a, b, m) => { assert.deepStrictEqual(a, b, m); checks += 1; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'essentials-')); const at = (n) => path.join(tmp, n);
process.env.AUDIO_UPLOADS_DIR = tmp;
const ff = (...a) => { const r = spawnSync(ffmpeg, ['-hide_banner', '-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr.toString().slice(-800)); return r.stdout; };
const say = (text, from = 0, each = 0.3, gap = 0.05) => text.split(' ').map((word, i) => ({ word, start: +(from + i * (each + gap)).toFixed(3), end: +(from + i * (each + gap) + each).toFixed(3) }));

try {
  { // Subtitles
    const words = wordsOnTimeline([...say('Hello there. This is a rather long sentence, which will need more than one line to be read by anybody at all.'), ...say('After a rest.', 12)]);
    const cues = subtitleCues(words, 14);
    ok(cues[0].text === 'Hello there.', 'a sentence ends its caption');
    ok(cues.every((c) => c.text.split('\n').length <= 2 && c.text.split('\n').every((l) => l.length <= LINE)), 'two lines of 42 at most');
    ok(cues.every((c, i) => c.end > c.start && (!i || c.start >= cues[i - 1].end)), 'never two at once');
    ok(cues.at(-1).text === 'After a rest.' && cues.at(-1).start === 12, 'a rest starts a new one');
    same(cues.map((c) => c.text.replace(/\n/g, ' ')).join(' '), words.map((w) => w.text).join(' '), 'every word, in order, once');
    ok(toSrt([{ start: 3661.5, end: 3662.25, text: 'a\nb' }]) === '1\r\n01:01:01,500 --> 01:01:02,250\r\na\r\nb\r\n', 'srt');
    ok(toVtt([{ start: 0.0004, end: 1, text: 'a < b' }]) === 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\na &lt; b\n', 'vtt');
    ok(toPlainText(words) === `${words.slice(0, -3).map((w) => w.text).join(' ')}\n\nAfter a rest.\n`, 'plain text, a new paragraph after a rest');
    // ffmpeg reads both, and gives the same captions back.
    fs.writeFileSync(at('a.srt'), toSrt(cues)); fs.writeFileSync(at('a.vtt'), toVtt(cues));
    for (const f of ['a.srt', 'a.vtt']) ok(ff('-i', at(f), '-f', 'srt', '-').toString().split('-->').length - 1 === cues.length, `${f} is read by a player`);
    // Cut, reordered, sped up: 4-6 first at double speed, then 0-2.
    const w = [{ word: 'one', start: 0.5, end: 1 }, { word: 'cut', start: 3, end: 3.4 }, { word: 'two', start: 5, end: 5.4 }];
    const moved = wordsOnTimeline(w, resolveSegments({ segments: [{ id: 'a', sourceIn: 4, sourceOut: 6, speed: 2 }, { id: 'b', sourceIn: 0, sourceOut: 2, speed: 1 }] }, 6));
    same(moved.map((x) => [x.text, +x.start.toFixed(3), +x.end.toFixed(3)]), [['two', 0.5, 0.7], ['one', 1.5, 2]], 'words follow the cuts, moves and speed');
    same(subtitleCues([], 5), [], 'nothing said');
    ok(subtitleCues([{ text: 'x'.repeat(90), start: 0, end: 1 }]).length === 1, 'one endless word still comes out');
  }
  { // Spelling
    ok(respell('Bihind\'s,', 'bhYnd') === 'bhYnd\'s,' && respell('(shivon)', 'Siobhan') === '(Siobhan)', 'punctuation and possessive stay');
    same(spellingFrom('Shivon.', 'Siobhan.'), { from: 'Shivon', to: 'Siobhan' }); same(spellingFrom('Shivon', 'Shivon!'), null); same(spellingFrom('Shivon', ''), null);
    const words = ['Shivon', 'said', 'shivon,', 'Siobhan', 'SHIVON\'s'].map((word) => ({ word, start: 0, end: 1 }));
    same(wordsToFix(words, { from: 'Shivon', to: 'Siobhan' }), [0, 2, 4]);
    same(spellWords(words, [{ from: 'shivon', to: 'Siobhan' }]).map((w) => w.word), ['Siobhan', 'said', 'Siobhan,', 'Siobhan', 'Siobhan\'s']);
    ok(spellWords(words, [{ from: 'x', to: 'y' }]) === words, 'untouched when nothing matches');
    same(cleanSpellings([{ from: 'A', to: 'B' }, { from: 'a', to: 'C' }, { from: '', to: 'x' }, null, { from: 'q', to: 'q' }]), [{ from: 'a', to: 'C' }], 'the newest wins');
    ok(spellingHint(Array.from({ length: 200 }, (_, i) => ({ from: `w${i}`, to: `Name${i}` }))).length <= 401 && spellingHint(null) === '', 'a short hint');
  }
  { // Language
    ok(CAPTION_LANGUAGES.length > 90 && cleanLanguage('yo') === 'yo' && cleanLanguage('xx') === null && cleanLanguage({}) === null, 'only known languages');
    let body = ''; const service = http.createServer((q, r) => { const p = []; q.on('data', (d) => p.push(d)); q.on('end', () => { body = Buffer.concat(p).toString('latin1'); r.end(JSON.stringify({ text: 'a', words: [{ word: 'a', start: 0, end: 1 }], segments: [{ start: 0, end: 1, text: 'a' }] })); }); });
    await new Promise((r) => { service.listen(0, '127.0.0.1', r); });
    Object.assign(process.env, { WHISPER_API_URL: `http://127.0.0.1:${service.address().port}/`, WHISPER_API_KEY: 'x', WHISPER_MAX_RETRIES: '0' });
    const { transcribeAudio } = await import('./services/whisperService.js');
    ff('-f', 'lavfi', '-i', 'sine=300:d=1', '-ar', '16000', '-ac', '1', at('s.wav'));
    await transcribeAudio(at('s.wav'), { language: 'yo', hint: 'Siobhan.' });
    ok(/name="language"\r\n\r\nyo\r\n/.test(body) && /name="prompt"\r\n\r\nSiobhan\.\r\n/.test(body), 'both are told');
    await transcribeAudio(at('s.wav')); ok(!/name="(language|prompt)"/.test(body), 'neither, when not chosen');
    service.close();
    const { extractAudio } = await import('./utils/ffmpeg.js');
    ff('-f', 'lavfi', '-i', 'color=red:s=64x64:d=4', '-f', 'lavfi', '-i', 'aevalsrc=if(gte(t\\,2.5)\\,0.5*sin(2*PI*400*t)\\,0):d=4', at('late.mp4'));
    await extractAudio(at('late.mp4'), at('late.wav'), { from: 2 });
    const pcm = ff('-i', at('late.wav'), '-f', 's16le', '-'); let first = 0; while (Math.abs(pcm.readInt16LE(first * 2)) < 3000) first += 1;
    ok(Math.abs(first / 16000 - 0.5) < 0.03 && Math.abs(pcm.length / 32000 - 2) < 0.08, `only from 2 s on: the sound at 2.5 is at ${(first / 16000).toFixed(3)}`);
  }
  { // Music under talk: the maths, then the very same line measured in a mix.
    same(joinTalk([[5, 6], [1, 2], [2.5, 3], [9, 8], ['x', 1]]), [[1, 3], [5, 6]]);
    ok(normalizeDuck({ level: 0.35, tracks: [], spans: [[1, 2]] }) === null && normalizeDuck(null) === null && normalizeDuck({ level: 1, tracks: ['a'], spans: [[1, 2]] }) === null, 'nothing to do is null');
    const duck = normalizeDuck({ level: 0.35, tracks: ['m'], spans: [[3, 5]] });
    ok(duckGain(duck, 2) === 1 && Math.abs(duckGain(duck, 3) - 0.35) < 1e-9 && Math.abs(duckGain(duck, 5) - 0.35) < 1e-9 && duckGain(duck, 5 + DUCK_UP) === 1 && Math.abs(duckGain(duck, 3 - DUCK_DOWN / 2) - 0.675) < 1e-9, 'down by the first word, up after the last');
    const pts = duckPoints(duck, 4, 3); ok(pts[0].t === 0 && Math.abs(pts[0].v - 0.35) < 1e-9 && pts.at(-1).v === 1, 'a clip that starts mid-talk starts low');
    ok(duckExpression(duck, 10, 5) === null, 'a clip nobody talks over is left alone');
    const { buildAudioMixGraph } = await import('./utils/audioMixFilter.js');
    const id = '11111111-1111-4111-8111-111111111111.wav';
    ff('-f', 'lavfi', '-i', 'sine=1000:d=40:r=48000', at(id));
    const track = (more) => ({ id: 'm', assetId: id, name: 'm', startTime: 0, trimStart: 0, trimEnd: 40, duration: 40, volume: 1, enabled: true, ...more });
    const mix = (audio, duration, out) => {
      const g = buildAudioMixGraph(normalizeAudioTimeline(audio), { duration, hasSourceAudio: false, firstInputIndex: 0 });
      const file = at(`${out}.txt`); fs.writeFileSync(file, g.filterStages.join(';'));
      ff(...g.inputArgs, '-filter_complex_script', file, '-map', g.outputLabel, '-t', String(duration), '-ac', '1', '-ar', '48000', at(`${out}.wav`));
      const s = ff('-i', at(`${out}.wav`), '-f', 's16le', '-'); return (t) => { let sum = 0; const from = Math.round((t - 0.02) * 48000); for (let i = 0; i < 1920; i += 1) sum += s.readInt16LE((from + i) * 2) ** 2; return Math.sqrt(sum / 1920); };
    };
    const plain = mix({ audioTracks: [track({ startTime: 1 })] }, 10, 'plain'); const low = mix({ audioTracks: [track({ startTime: 1 })], duck }, 10, 'low');
    for (const t of [1.5, 2.85, 3.2, 4.9, 5.35, 5.8, 8]) ok(Math.abs(low(t) / plain(t) - duckGain(duck, t)) < 0.03, `at ${t}: ${(low(t) / plain(t)).toFixed(3)}, as the preview plays it (${duckGain(duck, t).toFixed(3)})`);
    const voice = mix({ audioTracks: [track({ id: 'v' })], duck }, 6, 'voice'); ok(Math.abs(voice(4) / plain(4) - 1) < 0.02, 'a voice is never lowered');
    // A long talk: hundreds of stretches in one go.
    const many = normalizeDuck({ level: 0.35, tracks: ['m'], spans: Array.from({ length: 400 }, (_, i) => [i * 4 + 1, i * 4 + 2]) });
    ok(many.spans.length === 400, 'four hundred stretches');
    const long = mix({ audioTracks: [track({ loop: true })], duck: many }, 30, 'long'); const flat = mix({ audioTracks: [track({ loop: true })] }, 30, 'flat');
    for (const t of [0.4, 1.5, 21.5, 23.6]) ok(Math.abs(long(t) / flat(t) - duckGain(many, t)) < 0.03, `long, at ${t}`);
  }
  { // The cover
    const { renderFromChunks, dropRenderCache } = await import('./utils/renderCache.js');
    ff('-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=4', '-f', 'lavfi', '-i', 'sine=300:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', at('v.mp4'));
    const styles = { currentPreset: 'bold-yellow', preset: 'bold-yellow', fontFamily: 'Montserrat', fontSize: 14, captionMode: 'sentence', animationMode: 'karaoke', textCase: 'uppercase', position: 'bottom', customPosX: 50, customPosY: 85, captionAnimationType: 'none', textOpacity: 100 };
    const job = { videoPath: at('v.mp4'), words: say('this is what the cover says', 0.2, 0.5), styles, exportSize: 'original', dir: at('cache') };
    ok(await renderFromChunks('job_cover', { ...job, outputPath: at('c.jpg'), stillAt: 1.5 }) === true, 'a cover is made');
    ok(await renderFromChunks('job_cover', { ...job, outputPath: at('out.mp4') }) === true, 'and the video');
    const rgb = (...a) => ff(...a, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-');
    const still = rgb('-i', at('c.jpg'));
    const off = (n) => { const f = rgb('-i', at('out.mp4'), '-vf', `select=eq(n\\,${n})`); assert.equal(f.length, still.length); let d = 0; for (let i = 0; i < f.length; i += 1) d += Math.abs(f[i] - still[i]); return d / f.length; };
    const [before, exact, after] = [off(43), off(45), off(47)];
    ok(exact < 3 && exact < before && exact < after, `the export's own frame: ${exact.toFixed(2)} apart, its neighbours ${before.toFixed(2)} and ${after.toFixed(2)}`);
    ok(await renderFromChunks('job_cover', { ...job, outputPath: at('end.jpg'), stillAt: 99 }) === true && fs.statSync(at('end.jpg')).size > 1000, 'past the end is the last frame');
    dropRenderCache?.('job_cover');
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`test_essentials: ${checks} checks passed`);
process.exit(0);
