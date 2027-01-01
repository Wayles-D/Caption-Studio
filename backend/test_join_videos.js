/** SEVERAL VIDEOS INTO ONE (V2.9.139): utils/joinVideos.js, on real files of different kinds. */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import ffmpeg from 'ffmpeg-static';
import { joinVideos, steadyRate, joinShape } from './utils/joinVideos.js';
import { probeVideo } from './utils/proxyVideo.js';

let checks = 0; const ok = (c, m) => { assert.ok(c, m); checks += 1; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'join-')); const at = (n) => path.join(tmp, n);
const ff = (...a) => { const r = spawnSync(ffmpeg, ['-hide_banner', '-v', 'error', '-y', ...a], { maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr.toString()); return r.stdout; };
const make = (name, { size, fps, d, color, tone, more = [] }) => ff('-f', 'lavfi', '-i', `color=${color}:s=${size}:r=${fps}:d=${d}`, ...(tone ? ['-f', 'lavfi', '-i', `sine=${tone}:d=${d}:r=44100`] : []), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', ...(tone ? ['-c:a', 'aac'] : []), ...more, at(name));
/** The colour in the middle of the frame at `t`. */
const colour = (f, t, x = '(iw-2)/2', y = '(ih-2)/2') => [...ff('-ss', String(t), '-i', f, '-frames:v', '1', '-vf', `crop=2:2:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-')];
const like = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 30);
/** Loudness of a stretch, and how many times a second it crosses zero (its note). */
const heard = (f, t, d = 0.3) => { const s = ff('-i', f, '-map', '0:a', '-ac', '1', '-ar', '48000', '-ss', String(t), '-t', String(d), '-f', 's16le', '-'); let sum = 0, x = 0, prev = 0; for (let i = 0; i + 1 < s.length; i += 2) { const v = s.readInt16LE(i); sum += v * v; if (prev < 0 && v >= 0) x += 1; prev = v; } return { rms: Math.sqrt(sum / (s.length / 2)), hz: x / d }; };

{ // The first one decides.
  ok(steadyRate(29.98).text === '30000/1001' && steadyRate(30).text === '30' && steadyRate(120).text === '60' && steadyRate(null).text === '30' && steadyRate(18).text === '18', 'a steady rate');
  const s = joinShape({ width: 3840, height: 2160, rotation: 270, fps: 30 }); ok(s.width === 1080 && s.height === 1920, 'a phone held upright, at most 1080p');
}
try {
  make('a.mp4', { size: '180x320', fps: 30, d: 1.5, color: 'red', tone: 440 });
  make('b.mov', { size: '320x180', fps: 24, d: 2.02, color: 'blue', tone: 880 }); // wide, another rate
  make('c.mp4', { size: '180x320', fps: 60, d: 1, color: 'lime' }); // no sound
  // A phone's own: stored sideways with a tag, sound that starts late.
  make('d0.mp4', { size: '320x180', fps: 30, d: 1.2, color: 'yellow' });
  ff('-display_rotation:v:0', '90', '-i', at('d0.mp4'), '-itsoffset', '0.4', '-f', 'lavfi', '-i', 'sine=1320:d=0.8:r=48000', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', at('d.mov'));
  const seen = [];
  const made = await joinVideos(['a.mp4', 'b.mov', 'c.mp4', 'd.mov'].map(at), at('out.mp4'), { dir: at('work'), onProgress: (p) => seen.push(p) });
  const info = await probeVideo(at('out.mp4'));
  ok(info.codec === 'h264' && info.width === 180 && info.height === 320 && info.rotation === 0 && info.fps === 30 && info.hasAudio, 'one ordinary video, in the first one\'s shape');
  { // Cameras that disagree about colour (V2.9.142): one set for the whole file, and the same picture as before.
    ff('-i', at('a.mp4'), '-vf', 'scale=out_range=pc,format=yuvj420p', '-color_range', 'pc', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', 'libx264', '-c:a', 'copy', at('full.mp4'));
    await joinVideos(['full.mp4', 'd.mov', 'a.mp4'].map(at), at('colours.mp4'), { dir: at('work3') });
    const info = spawnSync(ffmpeg, ['-i', at('colours.mp4'), '-vf', 'showinfo', '-an', '-f', 'null', '-'], { maxBuffer: 1 << 28 }).stderr.toString();
    const ranges = new Set([...info.matchAll(/color_range:(\S+) color_space:(\S+)/g)].map((m) => `${m[1]} ${m[2]}`));
    ok(ranges.size === 1 && ranges.has('tv bt709'), `one set of colours: ${[...ranges]}`);
    ok(like(colour(at('colours.mp4'), 0.5), colour(at('full.mp4'), 0.5)), 'and the same red');
    // An export with a cut after the change: it used to wait for ever here.
    const cut = spawnSync(ffmpeg, ['-v', 'error', '-y', ...[0.2, 1.1, 2.9].flatMap((t) => ['-ss', String(t), '-i', at('colours.mp4')]), '-filter_complex', '[0:v]trim=duration=0.5,setpts=PTS-STARTPTS[a];[1:v]trim=duration=0.3,setpts=PTS-STARTPTS[b];[2:v]trim=duration=0.5,setpts=PTS-STARTPTS[c];[a][b][c]concat=n=3:v=1:a=0[o]', '-map', '[o]', at('cut.mp4')], { timeout: 15000 });
    ok(cut.status === 0, 'cut across the videos, it exports');
  }
  { // A shape asked for (V2.9.142), and videos that fill it: no blurred sides.
    const sq = joinShape({ width: 1280, height: 960, rotation: 90, fps: 30 }, '9:16'); ok(sq.width === 720 && sq.height === 1280, '3:4 to 9:16 keeps its height');
    ok(joinShape({ width: 180, height: 320, rotation: 0, fps: 30 }, 'nonsense').width === 180, 'an unknown shape is the first video\'s');
    await joinVideos(['a.mp4', 'b.mov'].map(at), at('fill.mp4'), { dir: at('work2'), shape: '16:9', fill: true });
    const f = await probeVideo(at('fill.mp4')); ok(f.width === 320 && f.height === 180, `the shape asked for ${f.width}x${f.height}`);
    ok(like(colour(at('fill.mp4'), 0.5, '2', '2'), colour(at('fill.mp4'), 0.5)), 'the corner is as bright as the middle');
  }
  ok(made.starts[0] === 0 && Math.abs(made.starts[1] - 1.5) < 0.05 && Math.abs(made.starts[2] - 3.52) < 0.07 && Math.abs(made.starts[3] - 4.52) < 0.09, `each begins where the last ended ${made.starts}`);
  ok(Math.abs(info.duration - made.duration) < 0.06, 'as long as they are together');
  ok(!fs.existsSync(at('work')) && seen.at(-1) === 1 && seen.every((p, i) => !i || p >= seen[i - 1]), 'tidied up; progress only goes up');
  // Every frame is there, evenly spaced: a cut falls where it is said to.
  const pts = ff('-i', at('out.mp4'), '-map', '0:v', '-f', 'framecrc', '-').toString().split('\n').filter((l) => l && l[0] !== '#').map((l) => +l.split(',')[2]);
  ok(pts.length === Math.round(made.duration * 30) && pts.every((p, i) => p === i), `${pts.length} frames, none doubled or dropped`);
  const red = [254, 0, 0], blue = [0, 0, 254], lime = [0, 255, 0], yellow = [255, 255, 0]; const f = 1 / 30;
  for (const [i, c] of [red, blue, lime, yellow].entries()) {
    const from = made.starts[i], to = made.starts[i + 1] ?? made.duration;
    ok(like(colour(at('out.mp4'), Math.max(0, from - f / 4)), c) && like(colour(at('out.mp4'), to - f * 1.25), c), `video ${i + 1} from its first frame to its last`);
  }
  const edge = colour(at('out.mp4'), 2.5, 'iw/2', '2'); ok(edge[2] > 90 && edge[0] < 40, `a wide video is whole, over a blurred copy of itself ${edge}`);
  const s = made.starts, near = (a, b) => Math.abs(a - b) < b * 0.05;
  ok(near(heard(at('out.mp4'), 0.6).hz, 440) && near(heard(at('out.mp4'), s[1] + 1).hz, 880), 'each keeps its own sound');
  ok(heard(at('out.mp4'), s[2] + 0.2, 0.6).rms < 5, 'no sound: silence for its length');
  ok(heard(at('out.mp4'), s[3] + 0.08, 0.2).rms < 20 && near(heard(at('out.mp4'), s[3] + 0.55).hz, 1320), 'a sound that starts late still does');
  // HDR beside ordinary: brought to the same colours, not washed out.
  ff('-f', 'lavfi', '-i', 'color=gray:s=180x320:r=30:d=0.5', '-vf', 'zscale=tin=bt709:min=bt709:pin=bt709:rin=tv:t=arib-std-b67:m=bt2020nc:p=bt2020:r=tv,format=yuv420p10le', '-c:v', 'libx265', '-x265-params', 'log-level=error', '-color_trc', 'arib-std-b67', '-color_primaries', 'bt2020', '-colorspace', 'bt2020nc', at('hdr.mov'));
  const h = await joinVideos([at('a.mp4'), at('hdr.mov')], at('h.mp4'), { dir: at('w2') }); const g = colour(at('h.mp4'), h.starts[1] + 0.2);
  ok(g.every((v) => v > 70 && v < 200) && Math.max(...g) - Math.min(...g) < 12, `HDR gray stays gray ${g}`);
  // What cannot be read is named; stopping stops.
  fs.writeFileSync(at('bad.mp4'), 'no'); const bad = await joinVideos([at('a.mp4'), at('bad.mp4')], at('x.mp4'), { dir: at('w3') }).catch((e) => e); ok(bad.index === 1 && !fs.existsSync(at('x.mp4')), 'which one could not be read');
  const c = new AbortController(); let p; const stopped = joinVideos([at('a.mp4'), at('b.mov')], at('y.mp4'), { dir: at('w4'), signal: c.signal, onSpawn: (proc) => { p = proc; c.abort(); p.kill('SIGKILL'); } }).catch((e) => e);
  ok((await stopped).cancelled && !fs.existsSync(at('w4')) && !fs.existsSync(at('y.mp4')), 'stopped, nothing left behind');
  // Twenty short ones: the sound has not drifted by the end.
  const many = await joinVideos(Array.from({ length: 20 }, (_, i) => at(i % 2 ? 'b.mov' : 'c.mp4')), at('m.mp4'), { dir: at('w5') });
  const lastTone = many.starts[19]; ok(heard(at('m.mp4'), lastTone - 0.12, 0.1).rms < 60 && heard(at('m.mp4'), lastTone + 0.03, 0.1).rms > 500, 'in step after twenty');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`join videos: ${checks} passed`);
