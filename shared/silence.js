/**
 * SILENCE DETECTION (V2.5.0) — proposals, never edits.
 *
 * Finds the stretches of a recording where nobody is speaking, so the editor
 * can SUGGEST removing them. Nothing here cuts anything: the result is a list
 * of proposals the user reviews (accept, reject, adjust) before any of them
 * becomes a cut (src/js/components/videoEditing.js's removeSourceRanges).
 *
 * The input is the recording's loudness — RMS in dBFS, one value per short
 * window (backend/utils/audioEnergy.js measures it from the original upload) —
 * and, when there is one, the transcript's words. No model is involved.
 *
 * HOW
 *  1. THE ROOM. Every recording has its own noise floor (a quiet studio sits
 *     near -70 dB, a street near -40). It is estimated as a low percentile of
 *     the loudness, and the speech level as a high one. A window counts as
 *     quiet when it sits within a margin of the floor — the margin set by
 *     `sensitivity` — and always well below speech.
 *  2. RUNS. Quiet windows are joined into runs; a blip louder than the
 *     threshold for less than HYSTERESIS (a click, a tap) does not break a run.
 *  3. SPEECH IS PROTECTED. With a transcript, a run never covers a word: it is
 *     cut back to the space between words, and a margin is kept before the next
 *     word starts and after the last one ends, so no beginning or end of speech
 *     is clipped and a natural beat of the pause remains after the cut. Quiet
 *     speech under the threshold is still speech: the words keep it.
 *  4. WHAT KIND OF PAUSE. Each run is labelled by its full length:
 *       word gap (< 0.35s) · breath (< 0.7s) · pause (< 1.5s) · dead air
 *     Word gaps are never proposed. Breaths are listed but not ticked — they
 *     are the rhythm of speech. Pauses and dead air are ticked to remove.
 *     Only runs at least `minSilence` long (after the margins) are proposed.
 */

export const SILENCE_DEFAULTS = {
  /** Shortest stretch proposed, in seconds (after the margins around speech). */
  minSilence: 0.6,
  /** 0–1: higher finds more (it lets louder room tone count as silence). */
  sensitivity: 0.5,
  /** Kept before speech starts again, and after it ends, in seconds. */
  padBefore: 0.12,
  padAfter: 0.18
};

export const SILENCE_RANGES = { minSilence: [0.2, 3], sensitivity: [0, 1] };

/** The kinds, by a stretch's full length (seconds). */
export const SILENCE_KINDS = [
  { kind: 'word-gap', label: 'Gap between words', below: 0.35, propose: false, tick: false },
  { kind: 'breath', label: 'Breath', below: 0.7, propose: true, tick: false },
  { kind: 'pause', label: 'Pause', below: 1.5, propose: true, tick: true },
  { kind: 'dead-air', label: 'Dead air', below: Infinity, propose: true, tick: true }
];

/** A blip louder than the threshold for less than this does not end a quiet stretch. */
const HYSTERESIS = 0.06;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function percentile(sorted, p) {
  if (!sorted.length) return -90;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
}

/** The room: noise floor, speech level and the quiet threshold, in dBFS. */
export function measureRoom(db, sensitivity = SILENCE_DEFAULTS.sensitivity) {
  const sorted = Array.from(db, (v) => (Number.isFinite(v) ? Math.max(-90, v) : -90)).sort((a, b) => a - b);
  const floor = percentile(sorted, 0.1);
  const speech = percentile(sorted, 0.85);
  const s = clamp(Number.isFinite(sensitivity) ? sensitivity : SILENCE_DEFAULTS.sensitivity, 0, 1);
  // Within 4–16 dB of the floor, and never closer than 8 dB to speech.
  const threshold = Math.min(floor + 4 + 12 * s, speech - 8);
  return { floor, speech, threshold };
}

/** The kind of a stretch of `length` seconds. */
export function silenceKind(length) {
  return SILENCE_KINDS.find((k) => length < k.below) || SILENCE_KINDS[SILENCE_KINDS.length - 1];
}

/**
 * The proposals.
 * @param {ArrayLike<number>} db - loudness per window, dBFS
 * @param {object} options
 * @param {number} options.windowSeconds - each value's length
 * @param {{start:number,end:number}[]} [options.words] - the transcript, source time
 * @returns {{ proposals: {id, start, end, length, gapStart, gapEnd, kind, label, ticked}[], room }}
 */
export function findSilences(db, { windowSeconds, words = [], minSilence = SILENCE_DEFAULTS.minSilence, sensitivity = SILENCE_DEFAULTS.sensitivity, padBefore = SILENCE_DEFAULTS.padBefore, padAfter = SILENCE_DEFAULTS.padAfter } = {}) {
  const room = measureRoom(db, sensitivity);
  const n = db.length;
  const duration = n * windowSeconds;
  const minLen = clamp(Number.isFinite(minSilence) ? minSilence : SILENCE_DEFAULTS.minSilence, ...SILENCE_RANGES.minSilence);

  // 1–2. Quiet runs, blips under HYSTERESIS bridged.
  const runs = [];
  const bridge = Math.max(1, Math.round(HYSTERESIS / windowSeconds));
  let start = -1;
  let loud = 0;
  for (let i = 0; i <= n; i++) {
    const quiet = i < n && (Number.isFinite(db[i]) ? db[i] : -90) < room.threshold;
    if (quiet) {
      if (start === -1) start = i;
      loud = 0;
    } else if (start !== -1) {
      loud += 1;
      if (loud > bridge || i === n) {
        runs.push([start * windowSeconds, (i - loud + 1) * windowSeconds]);
        start = -1;
        loud = 0;
      }
    }
  }

  // 3. Speech protected: each run cut back to the spaces between words.
  const spoken = (words || [])
    .filter((w) => w && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end > w.start)
    .map((w) => [w.start, w.end])
    .sort((a, b) => a[0] - b[0]);
  const gaps = [];
  runs.forEach(([a, b]) => {
    let from = a;
    for (const [ws, we] of spoken) {
      if (we <= from) continue;
      if (ws >= b) break;
      if (ws > from) gaps.push([from, ws]);
      from = Math.max(from, we);
    }
    if (b > from) gaps.push([from, b]);
  });

  // 4. Margins around speech, kind, and what is proposed.
  const before = (t) => { let end = -Infinity; for (const [ws, we] of spoken) { if (ws >= t) break; end = Math.max(end, we); } return end; };
  const after = (t) => { for (const [ws] of spoken) if (ws >= t - 1e-9) return ws; return Infinity; };
  const proposals = [];
  gaps.forEach(([a, b]) => {
    const length = b - a;
    const type = silenceKind(length);
    if (!type.propose) return;
    // A margin kept after the sound (and the last word) ends, and before the
    // next sound (and word) starts; at the file's own start and end, none.
    let s = a <= 1e-6 ? a : a + padAfter;
    let e = b >= duration - 1e-6 ? b : b - padBefore;
    const lastSpoken = before(a + 1e-6);
    const nextSpoken = after(b - 1e-6);
    if (Number.isFinite(lastSpoken)) s = Math.max(s, lastSpoken + padAfter);
    if (Number.isFinite(nextSpoken)) e = Math.min(e, nextSpoken - padBefore);
    if (e - s < minLen) return;
    proposals.push({
      id: `sil_${Math.round(a * 100)}`,
      start: +s.toFixed(3),
      end: +e.toFixed(3),
      length: +(e - s).toFixed(3),
      gapStart: +a.toFixed(3),
      gapEnd: +b.toFixed(3),
      kind: type.kind,
      label: type.label,
      ticked: type.tick
    });
  });
  return { proposals, room };
}
