/**
 * THE EDITED VIDEO, for ffmpeg (V2.5.0) — the original's kept pieces played
 * end to end, picture and sound, built inside the export's own filter graph.
 *
 * The original upload is never rewritten (see shared/timelineMap.js). Each
 * piece is read as its OWN input, seeked to where the piece starts (`-ss`
 * before `-i`: fast, and frame-accurate when re-encoding), cut to its length,
 * and the pieces are joined with the concat filter. Reading each piece
 * separately — rather than trimming one decode of the whole file — keeps
 * memory flat whatever the order of the pieces: ffmpeg never has to hold the
 * frames of a later piece while an earlier one plays.
 *
 * THE SOUND is read differently: from ONE input of the file, not seeked, each
 * piece cut out by its timestamps (atrim start/end). A seeked input is exact
 * for the picture — ffmpeg decodes from the keyframe before and drops frames
 * up to the seek point — but its sound starts at the keyframe: measured on a
 * real export, every piece after a cut played about a quarter of a second
 * behind its picture. Sound is cheap to decode and small to hold, so reading
 * it once and trimming it is both exact and light.
 *
 * At each cut it gets a 10 ms fade out and in (see audioJoinStages for how
 * the sound is timed first). A cut through a waveform almost never lands on
 * a zero crossing, and the jump between the two sides
 * is an audible click; ten milliseconds is far too short to hear as a fade
 * and long enough to remove the click. Fades, not a crossfade: a crossfade
 * overlaps the pieces and would shorten the sound against the picture.
 */

import { ON_FILE_CLOCK } from './soundClock.js';

/** The fade at each cut, in seconds. */
export const CUT_FADE_SECONDS = 0.01;

const num = (v) => Number(v).toFixed(6);

/** `-ss <in> -i <file>`: one piece, seeked to its start. */
export function pieceInputArgs(videoPath, piece) {
  return ['-ss', num(piece.sourceIn), '-i', videoPath];
}

/**
 * The pieces' pictures joined into `outLabel`. `inputIndexes[i]` is the ffmpeg
 * input piece i was given. `fps`, when known, keeps each piece to whole
 * frames: frames up to a quarter frame short of the piece's end, so a frame
 * whose timestamp rounds onto the end is never taken twice.
 *
 * Every piece is put on the frame grid BEFORE the join, and nothing re-times
 * the picture after it (V2.9.47). ffmpeg 7's setpts forgets the frame rate and
 * how long each frame lasts: joined that way, an export with a cut was written
 * at the encoder's 25 frames a second whatever it was filmed at. Said again on
 * each piece, both survive the join; `fps` after a join drops its last frame.
 */
export function videoJoinStages(pieces, inputIndexes, outLabel, fps = null) {
  const guard = fps > 0 ? 0.25 / fps : 0;
  const stages = pieces.map((p, i) => {
    // A sliver shorter than the guard (the last chunk of a variable-rate
    // phone video can end a hair past the edit) keeps half its span instead
    // of going negative — ffmpeg refuses a negative trim, failing the render.
    const span = p.sourceOut - p.sourceIn;
    const length = Math.max(span / 2, span - guard);
    // At another speed its frames come faster or slower than the file's:
    // the grid below drops frames at 2× and repeats them at 0.5×.
    const speed = p.speed > 0 && Math.abs(p.speed - 1) > 1e-6 ? `,setpts=PTS/${num(p.speed)}` : '';
    const grid = fps > 0 ? `,fps=${num(fps)}` : '';
    // A deleted piece left as a gap (blank): black, at the size and format of
    // the rest — painted over its own frames, so the join never meets a mismatch.
    const black = p.blank ? ',drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill' : '';
    return `[${inputIndexes[i]}:v]trim=duration=${num(length)},setpts=PTS-STARTPTS${speed}${grid}${black}[vpiece${i}]`;
  });
  const joined = pieces.map((_, i) => `[vpiece${i}]`).join('');
  stages.push(`${joined}concat=n=${pieces.length}:v=1:a=0${outLabel}`);
  return stages;
}

/** `-vn -i <file>`: the file's sound only, from its start — what audioJoinStages trims the pieces from. */
export function soundInputArgs(videoPath) {
  return ['-vn', '-i', videoPath];
}

/** The rate the sound is worked at once its speed is changed (asetrate needs to know it). */
const SPEED_SAMPLE_RATE = 48000;

/**
 * A piece's sound at `speed`. Keeping the voice's pitch: atempo, which takes
 * 0.5–2 per stage, chained for anything beyond (0.25× is two 0.5s). Letting
 * the pitch follow (a tape sped up): the samples played faster, then
 * resampled back to the output rate.
 */
export function speedStages(speed, keepPitch = true) {
  if (!keepPitch) {
    return [`aresample=${SPEED_SAMPLE_RATE}`, `asetrate=${num(SPEED_SAMPLE_RATE * speed)}`, `aresample=${SPEED_SAMPLE_RATE}`];
  }
  const stages = [];
  let rest = speed;
  while (rest > 2 + 1e-9) { stages.push('atempo=2'); rest /= 2; }
  while (rest < 0.5 - 1e-9) { stages.push('atempo=0.5'); rest /= 0.5; }
  if (Math.abs(rest - 1) > 1e-6) stages.push(`atempo=${num(rest)}`);
  return stages;
}

/** Two sounds this close in time are the same cut. */
const SAME_CUT = 0.02;

/**
 * Which joins CROSSFADE their sound (V2.9.40): `crossfades` are the cuts whose
 * transition asked for it ([{ at, duration }], in timeline time —
 * shared/cutEffects.js cutSoundCrossfades). A join gets one when a piece of
 * the sound starts at that cut and neither side is a gap; the crossfade is
 * cut short to fit the incoming piece. Returns { [pieceIndex]: seconds }.
 */
export function crossfadeJoins(pieces, crossfades = []) {
  const out = {};
  if (!Array.isArray(crossfades) || !crossfades.length) return out;
  for (let i = 1; i < pieces.length; i++) {
    const p = pieces[i];
    const prev = pieces[i - 1];
    if (p.blank || prev.blank || !Number.isFinite(p.timelineStart)) continue;
    const cf = crossfades.find((c) => Math.abs(c.at - p.timelineStart) < SAME_CUT);
    if (!cf) continue;
    const length = (p.sourceOut - p.sourceIn) / (p.speed > 0 ? p.speed : 1);
    const d = Math.min(cf.duration, length - 4 * CUT_FADE_SECONDS);
    if (d >= 0.05) out[i] = d;
  }
  return out;
}

/**
 * The pieces' sound joined into `outLabel`, cut out of input `inputIndex`
 * (soundInputArgs: the whole file, not seeked), with a short
 * fade either side of every cut (not at the very start or end, where
 * nothing is cut).
 *
 * A join in `crossfades` (see crossfadeJoins) CROSSFADES instead: the
 * outgoing piece plays on past its cut, on the sound that was cut out, for
 * the transition's length, fading out as the incoming one fades in — as the
 * transition's picture does. The outgoing piece is made that much longer and
 * the crossfade overlaps it by exactly that much, so the sound stays the
 * picture's length.
 */
export function audioJoinStages(pieces, inputIndex, outLabel, crossfades = []) {
  const fade = CUT_FADE_SECONDS;
  const joins = crossfadeJoins(pieces, crossfades);
  // ONE clock for the whole sound first. A player plays a file's samples one
  // after another from its first timestamp; the timestamps on the frames
  // themselves drift a little against the sample count (measured: trimming
  // by them took 10–16 ms too much by the 17th second, the sound running
  // that far early after every cut). So: silence up to the sound's first
  // timestamp (a file's sound often starts a moment after its picture), then
  // every sample timed by its count — exactly what is heard — and only then
  // split into the pieces.
  const branches = pieces.map((_, i) => `[asrc${i}]`).join('');
  const stages = [`[${inputIndex}:a]${ON_FILE_CLOCK},asetpts=N/SR/TB,asplit=${pieces.length}${branches}`];
  pieces.forEach((p, i) => {
    const speed = p.speed > 0 ? p.speed : 1;
    // Played on past its cut when the next join crossfades (in the file's time).
    const tail = joins[i + 1] ? joins[i + 1] * speed : 0;
    const span = p.sourceOut - p.sourceIn + tail;
    const length = (p.sourceOut - p.sourceIn) / speed;
    // Padded or trimmed to exactly its length, so the sound never drifts from
    // the picture (padded with silence where the file ends).
    const chain = [`atrim=start=${num(p.sourceIn)}:end=${num(p.sourceIn + span)}`, 'asetpts=PTS-STARTPTS', `apad=whole_dur=${num(span)}`, `atrim=end=${num(span)}`];
    if (p.speed > 0 && Math.abs(p.speed - 1) > 1e-6) chain.push(...speedStages(p.speed, p.keepPitch !== false));
    if (p.blank) chain.push('volume=0'); // a gap is silent
    if (i > 0 && !joins[i] && length > 2 * fade) chain.push(`afade=t=in:st=0:d=${num(fade)}`);
    if (i < pieces.length - 1 && !joins[i + 1] && length > 2 * fade) chain.push(`afade=t=out:st=${num(length - fade)}:d=${num(fade)}`);
    stages.push(`[asrc${i}]${chain.join(',')}[apiece${i}]`);
  });
  // Crossfaded runs first (each overlap equal-power: neither side dips), then
  // every run end to end.
  const runs = [];
  pieces.forEach((_, i) => {
    if (i > 0 && joins[i]) {
      const label = `[axf${i}]`;
      stages.push(`${runs.pop()}[apiece${i}]acrossfade=d=${num(joins[i])}:c1=qsin:c2=qsin${label}`);
      runs.push(label);
    } else runs.push(`[apiece${i}]`);
  });
  stages.push(`${runs.join('')}concat=n=${runs.length}:v=0:a=1${outLabel}`);
  return stages;
}
