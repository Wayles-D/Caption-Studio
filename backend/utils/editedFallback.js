/**
 * THE ASS FALLBACK, FOR AN EDITED VIDEO (V2.5.0).
 *
 * When the graphics renderer cannot take a project (the Unified Shadow
 * preset, or a failure there), the export falls back to burning ASS captions
 * with libass onto the video (backend/utils/ffmpeg.js's burnSubtitles), then
 * laying the text, images and effects on top (graphicsExport.js's
 * compositeTextElementsOnto). That pipeline knows nothing of cuts: it burned
 * onto the original, uncut.
 *
 * So for an edited video the fallback first MAKES the edited video — the
 * original's kept pieces end to end, picture and sound, deleted pieces left as
 * gaps black and silent (the same graph the graphics export uses,
 * backend/utils/editedSource.js) — and hands the rest of the pipeline that
 * file, with the transcript's words laid onto the edited timeline (words in
 * footage that was cut away dropped). Everything after that is the fallback
 * exactly as it was: the file it burns onto is already in timeline time, which
 * is where the sound effects, text and images live.
 */
import { EXPORT_AUDIO } from './exportAudio.js';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { getVideoInfo, frameRateValue } from './graphicsCompositor.js';
import { exportVideoSegments, exportPictureSegments } from './graphicsExport.js';
import { pieceInputArgs, soundInputArgs, videoJoinStages, audioJoinStages } from './editedSource.js';
import { sourcePiecesForRange, sourceSpanToTimeline, resolveSegments } from '../../shared/timelineMap.js';
import { migrateProjectDocument } from '../../shared/projectMigration.js';
import { captionPhrasesFor } from '../services/subtitleService.js';

const GPU_ARGS = ['-c:v', 'h264_qsv', '-global_quality', '16'];
const CPU_ARGS = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p'];

function run(args, onSpawn) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args);
    onSpawn?.(proc);
    let tail = '';
    proc.stderr.on('data', (d) => { tail = (tail + d.toString()).slice(-4000); });
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${tail.slice(-500)}`))));
  });
}

/**
 * The original's kept pieces end to end, as one file in timeline time — the
 * frames from the PICTURE's pieces, the sound from the SOUND's (V2.9.24; the
 * same list for both unless the picture was cut on its own).
 */
async function renderEditedVideo(videoPath, pictureSegments, soundSegments, info, outputPath, onSpawn) {
  const length = pictureSegments[pictureSegments.length - 1].timelineEnd;
  const pieces = sourcePiecesForRange(pictureSegments, 0, length);
  const soundPieces = sourcePiecesForRange(soundSegments, 0, length);
  const inputs = [];
  pieces.forEach((piece) => inputs.push(...pieceInputArgs(videoPath, piece)));
  const stages = videoJoinStages(pieces, pieces.map((_, i) => i), '[v]', frameRateValue(info.frameRate));
  if (info.hasAudio) {
    inputs.push(...soundInputArgs(videoPath));
    stages.push(...audioJoinStages(soundPieces, pieces.length, '[a]'));
  }
  const argsFor = (encoder) => [
    '-hide_banner', '-loglevel', 'error', '-y', ...inputs,
    '-filter_complex', stages.join(';'),
    '-map', '[v]', ...(info.hasAudio ? ['-map', '[a]', ...EXPORT_AUDIO] : []),
    ...encoder, '-movflags', '+faststart', outputPath
  ];
  try {
    await run(argsFor(GPU_ARGS), onSpawn);
  } catch {
    try { fs.unlinkSync(outputPath); } catch { /* nothing written */ }
    await run(argsFor(CPU_ARGS), onSpawn);
  }
}

/**
 * For an edited project: the edited video, and the words on its timeline.
 * null when the video is uncut — the fallback then runs as it always has.
 * @returns {Promise<null | { videoPath: string, words: object[], segments: object[], sourceDuration: number }>}
 */
export async function prepareEditedFallback(videoPath, words, styles, workDir, { onSpawn } = {}) {
  const params = migrateProjectDocument(styles || {}).doc;
  const info = await getVideoInfo(videoPath);
  const soundSegments = exportVideoSegments(params, info.duration, info.frameRate);
  const pictureSegments = exportPictureSegments(params, info.duration, info.frameRate);
  if (!soundSegments && !pictureSegments) return null;
  // The uncut side, as one piece over the whole file.
  const whole = resolveSegments(null, info.duration);
  const segments = soundSegments || whole;
  fs.mkdirSync(workDir, { recursive: true });
  const editedPath = path.join(workDir, 'edited-video.mp4');
  const t0 = Date.now();
  await renderEditedVideo(videoPath, pictureSegments || whole, segments, info, editedPath, onSpawn);
  // The captions as the user has them (caption events, hidden words left
  // out), in source time — then laid onto the timeline.
  const phrases = phrasesOnTimeline(captionPhrasesFor({ words: words || [] }, params), segments);
  console.log(`[Fallback] Edited video made for the ASS fallback in ${Date.now() - t0}ms (${segments.length} pieces, ${phrases.length} captions on the timeline).`);
  // `segments` places what is IN the frame (masks, tracked objects): the picture's.
  return { videoPath: editedPath, phrases, segments: pictureSegments || whole, sourceDuration: info.duration };
}

/**
 * Captions in source time, laid onto the edited timeline: each caption once
 * per stretch of it that still plays — a caption across a cut becomes one per
 * piece, so it is right even when the pieces were reordered or sped up — with
 * each word where its moment plays now (scaled by the piece's speed). Words in
 * footage that was cut away (or deleted to a gap) are gone; a stretch with no
 * word left is dropped. Manual line breaks are re-expressed against the words
 * kept, as withoutHiddenWords does.
 */
export function phrasesOnTimeline(phrases, segments) {
  const out = [];
  const byId = new Map(segments.map((seg) => [seg.id, seg]));
  phrases.forEach((phrase) => {
    const breaks = new Set(phrase.breakAfterIndices || []);
    sourceSpanToTimeline(segments, phrase.start, phrase.end).forEach((stretch) => {
      const seg = byId.get(stretch.segmentId);
      const at = (t) => seg.timelineStart + (Math.min(Math.max(t, seg.sourceIn), seg.sourceOut) - seg.sourceIn) / seg.speed;
      const kept = [];
      const keptBreaks = new Set();
      (phrase.words || []).forEach((w, i) => {
        // A word belongs to the piece it starts in — or, cut at its start, to
        // the piece that plays most of it.
        const overlap = Math.min(w.end, seg.sourceOut) - Math.max(w.start, seg.sourceIn);
        const startsHere = w.start >= seg.sourceIn && w.start < seg.sourceOut;
        if (overlap > 0 && (startsHere || overlap >= (w.end - w.start) / 2)) {
          kept.push({ ...w, start: at(w.start), end: Math.min(at(w.end), stretch.end) });
        }
        if (breaks.has(i) && kept.length) keptBreaks.add(kept.length - 1);
      });
      if (!kept.length) return;
      keptBreaks.delete(kept.length - 1);
      out.push({ ...phrase, start: stretch.start, end: stretch.end, words: kept, breakAfterIndices: [...keptBreaks].sort((a, b) => a - b) });
    });
  });
  return out.sort((a, b) => a.start - b.start);
}
