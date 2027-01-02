/**
 * Composites the shared graphics renderer's caption PNGs (see
 * graphicsFrameGenerator.js) onto a source video with FFmpeg, replacing the
 * `ass=` libass filter for whichever presets/modes the graphics renderer
 * currently supports. FFmpeg's job stays strictly compositing here — every
 * visual decision (font, color, position, shadow, outline, word timing) was
 * already baked into the PNGs; this file only places them in time and space.
 */
import { EXPORT_AUDIO } from './exportAudio.js';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import ffmpegPath from 'ffmpeg-static';
import { buildVideoTransformFilterChain } from './videoTransformFilter.js';
import { buildVideoAdjustStage } from './videoAdjustFilter.js';
import { buildVideoGradeStage } from './videoGradeFilter.js';
import { buildAudioMixGraph } from './audioMixFilter.js';
import { sourcePiecesForRange, resolveSegments } from '../../shared/timelineMap.js';
import { focusFlashFfmpeg } from '../../shared/motion/focusFlash.js';
import { pieceInputArgs, soundInputArgs, videoJoinStages, audioJoinStages } from './editedSource.js';
import { trackFfmpeg, currentProgressJob } from './exportProgress.js';

/**
 * Reads a video's DISPLAY-orientation pixel dimensions and duration from
 * FFmpeg's own stderr stream banner (no decoding, no separate ffprobe
 * binary/dependency — `-i` alone is enough for FFmpeg to print the input's
 * stream info before it errors out on "At least one output file must be
 * specified"). Frames are rendered at this exact resolution so they
 * composite 1:1 with no runtime scaling filter, and the duration is what the
 * caption track's trailing blank filler segment is padded out to (see
 * buildFullTimelineSegments).
 *
 * "Display-orientation" matters: phone-recorded portrait video is very
 * commonly ENCODED at landscape pixel dimensions with a `displaymatrix`
 * rotation tag telling players to rotate it for display (e.g. coded
 * 1920x1080 + "rotation of 90 degrees" for a video that's actually portrait
 * 1080x1920). FFmpeg's own demuxer auto-applies that rotation when DECODING
 * (on by default), so the frames compositeGraphicsCaptionTrack's filter
 * graph actually overlays onto are already rotated to display orientation —
 * only the raw stderr banner still reports the pre-rotation coded size. A
 * 90°/270° rotation tag therefore means width/height must be swapped here,
 * or every caption is sized and positioned for the wrong aspect entirely
 * (this is why the ASS/libass pipeline never had this problem: it never
 * independently probes dimensions, it just fits whatever shape actually
 * flows through the SAME filter graph, post-rotation).
 */
const NTSC_RATES = [[23.976, '24000/1001'], [29.97, '30000/1001'], [47.952, '48000/1001'], [59.94, '60000/1001'], [119.88, '120000/1001']];
/** A banner fps figure as an exact rational string, or null if implausible. */
function toFrameRate(fps) {
  if (!Number.isFinite(fps) || fps < 5 || fps > 240) return null;
  const ntsc = NTSC_RATES.find(([r]) => Math.abs(r - fps) < 0.01);
  if (ntsc) return ntsc[1];
  return Number.isInteger(fps) ? String(fps) : String(Math.round(fps * 1000)) + '/1000';
}
/** A rational string ("30000/1001", "25") as a number. */
export function frameRateValue(rate) {
  if (!rate) return null;
  const [n, d = '1'] = String(rate).split('/');
  const v = Number(n) / Number(d);
  return Number.isFinite(v) && v >= 5 && v <= 240 ? v : null;
}

export function getVideoInfo(inputVideoPath) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error('FFmpeg static binary path could not be resolved.'));

    const proc = spawn(ffmpegPath, ['-i', inputVideoPath]);
    let stderr = '';
    proc.stderr.on('data', (data) => { stderr += data.toString(); });
    proc.on('error', reject);
    proc.on('close', () => {
      const videoLineMatch = stderr.match(/Stream #\d+:\d+.*?Video:.*?(\d{2,5})x(\d{2,5})/);
      if (!videoLineMatch) {
        return reject(new Error(`Could not determine video dimensions from FFmpeg output for: ${inputVideoPath}`));
      }
      let width = parseInt(videoLineMatch[1], 10);
      let height = parseInt(videoLineMatch[2], 10);

      // Rotation metadata is reported a line or two AFTER the Video: line,
      // scoped to just this stream's own block (up to the next Stream #
      // line) so a rotation tag on a DIFFERENT stream can never be misread
      // as this video stream's own orientation.
      const afterVideoLine = stderr.slice(stderr.indexOf(videoLineMatch[0]) + videoLineMatch[0].length);
      const nextStreamIdx = afterVideoLine.search(/Stream #\d+:\d+/);
      const streamBlock = nextStreamIdx === -1 ? afterVideoLine : afterVideoLine.slice(0, nextStreamIdx);
      // Modern ffmpeg reports "displaymatrix: rotation of -90.00 degrees";
      // older/legacy tagging shows as a plain "rotate : 90" metadata field —
      // handle both since either can appear depending on how the source
      // video was originally muxed.
      const rotationMatch = streamBlock.match(/rotation of (-?\d+(?:\.\d+)?) degrees/i)
        || streamBlock.match(/rotate\s*:\s*(-?\d+)/i);
      if (rotationMatch) {
        const normalized = ((parseFloat(rotationMatch[1]) % 360) + 360) % 360;
        const isQuarterTurn = Math.abs(normalized - 90) < 1 || Math.abs(normalized - 270) < 1;
        if (isQuarterTurn) {
          [width, height] = [height, width];
        }
      }

      const durationMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2})\.(\d{2})/);
      if (!durationMatch) {
        return reject(new Error(`Could not determine video duration from FFmpeg output for: ${inputVideoPath}`));
      }
      const [, hh, mm, ss, cs] = durationMatch;
      const duration = (parseInt(hh, 10) * 3600) + (parseInt(mm, 10) * 60) + parseInt(ss, 10) + (parseInt(cs, 10) / 100);

      // Whether the source has an audio stream at all. The audio mix (see
      // backend/utils/audioMixFilter.js) has to know: referencing `[0:a]` in a
      // filter graph for a silent input is a hard ffmpeg error, not a no-op,
      // so this cannot be left to `0:a?`-style optional mapping the way a
      // plain stream copy can.
      const hasAudio = /Stream #\d+:\d+.*?: Audio:/.test(stderr);

      // The video's own frame rate, as an exact ffmpeg rational where the
      // banner's rounded figure stands for an NTSC rate (29.97 is 30000/1001,
      // not 2997/100) — the text layers are laid onto THIS frame grid (see
      // compositeGraphicsCaptionTrack), so it has to be exact. Null when the
      // banner has none, which leaves the compositor on its own fixed rate.
      const fpsMatch = videoLineMatch.input.slice(videoLineMatch.index).split('\n')[0].match(/(\d+(?:\.\d+)?) fps/);
      const frameRate = fpsMatch ? toFrameRate(parseFloat(fpsMatch[1])) : null;

      resolve({ width, height, duration, hasAudio, frameRate });
    });
  });
}

/**
 * Duration (and whether an audio stream exists) for ANY media file, read from
 * the same FFmpeg stderr banner getVideoInfo parses. Separate from
 * getVideoInfo because that one rejects when it finds no video stream, which
 * is the normal case for an imported music file — exactly the input this is
 * for (see uploadController.js's uploadAudioAsset).
 */
export function getAudioInfo(inputPath) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error('FFmpeg static binary path could not be resolved.'));

    const proc = spawn(ffmpegPath, ['-i', inputPath]);
    let stderr = '';
    proc.stderr.on('data', (data) => { stderr += data.toString(); });
    proc.on('error', reject);
    proc.on('close', () => {
      const durationMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2})\.(\d{2})/);
      if (!durationMatch) {
        return reject(new Error(`Could not determine duration from FFmpeg output for: ${inputPath}`));
      }
      const [, hh, mm, ss, cs] = durationMatch;
      const duration = (parseInt(hh, 10) * 3600) + (parseInt(mm, 10) * 60) + parseInt(ss, 10) + (parseInt(cs, 10) / 100);
      resolve({ duration, hasAudio: /Stream #\d+:\d+.*?: Audio:/.test(stderr) });
    });
  });
}

/**
 * Builds the final filter_complex stage(s) that composite `[captrack]` (the
 * concatenated, alpha-carrying caption-track stream) onto `baseVideoLabel`.
 *
 * 'normal'/falsy textBlendMode: a single plain `overlay` — exactly what this
 * function replaced, byte-identical output for every export that doesn't use
 * this feature.
 *
 * Any other blend mode: ffmpeg's `blend` filter ignores alpha entirely and
 * blends every pixel of the frame it's given, not just the glyph pixels —
 * so naively `blend`-ing `[captrack]` straight onto the video would visibly
 * corrupt every frame outside the caption's own bounding box too. The alpha
 * `[captrack]` already carries (each segment is normalized to `format=rgba`
 * before concat, and the plain `overlay` path above already relies on that
 * same alpha) is used instead to mask the blended result back down to just
 * the glyph-covered pixels:
 *   1. `split` the caption track into two copies — one to feed `blend`, one
 *      to extract the real alpha mask from.
 *   2. Convert the first copy AND the base video to `rgb24` before `blend`.
 *      This is not incidental: `blend`'s `all_mode` applies the SAME
 *      per-plane formula independently to whichever planes the two input
 *      frames carry (its own `c0_mode`/`c1_mode`/`c2_mode` options — `all_mode`
 *      just sets all three at once). The base video decodes straight off
 *      H.264 as `yuv420p`; blending two YUV frames with an intensity-domain
 *      formula like screen/lighten/multiply runs that SAME formula on the
 *      chroma (U/V) planes too — signals centered at 128 representing a
 *      color DIFFERENCE, not an intensity — which shifts the color balance
 *      and is exactly what produced the green/tinted export previously
 *      reported (the CSS mix-blend-mode/Canvas2D preview, for comparison,
 *      always blends in RGB, per spec). Forcing both inputs to `rgb24`
 *      first makes `blend` operate on true R/G/B planes, matching the
 *      preview's own color math exactly.
 *   3. `alphaextract` the second copy into a real grayscale alpha channel
 *      (rather than relying on its RGBA alpha surviving unrelated format
 *      conversions elsewhere in the graph) — this is the value `alphamerge`
 *      actually reads as the new alpha, per its own filter contract.
 *   4. `blend` the RGB base video against the RGB opaque copy with the
 *      requested mode — this "corrupts" the whole frame, which is expected;
 *      only the glyph-shaped region of it will actually be kept.
 *   5. `alphamerge` copies the extracted alpha back onto the blended RGB
 *      result, punching it down to just the glyph shape.
 *   6. A final `overlay` composites that alpha-punched, blended layer over
 *      the untouched base video — everywhere outside the glyph shape, the
 *      original video shows through completely unaffected, exactly matching
 *      CSS mix-blend-mode's own "blend confined to the element's own
 *      coverage" semantics. `overlay` is mathematically a linear alpha
 *      composite (`fg*alpha + bg*(1-alpha)`), which SHOULD produce the same
 *      result regardless of RGB vs YUV — but empirically (verified with a
 *      solid-color synthetic test: a known base color alpha-blended with a
 *      known caption color, sampled back with ffprobe/raw pixel dumps)
 *      `overlay`'s own `format=yuv420` option — a SEPARATE pixel-format
 *      choice from the `blend` step above, selecting what colorspace
 *      `overlay`'s own internal compositing math runs in — reintroduces the
 *      same class of shift once RGB values from a `blend` step feed into
 *      it, even though the earlier `blend` step alone was already
 *      confirmed correct at that point. `format=rgb` (not `format=yuv420`)
 *      keeps this step's own compositing in RGB too, matching the already
 *      blend-corrected upstream stages; a plain `format=yuv420p` afterward
 *      converts the finished, correctly-composited frame to what the
 *      encoder needs, with no compositing math left to run in that space.
 * `baseVideoLabel` is consumed twice in the blend branch (once for `blend`,
 * once for the final `overlay`) — the same "single input auto-split feeding
 * independent linear chains" shape the Unified Shadow feature already
 * validated as safe in backend/utils/ffmpeg.js (see that file's comment on
 * why a `scale2ref`-style reconverging diamond is the actual risk, not
 * repeated consumption of one input).
 *
 * @param {string} baseVideoLabel - The ffmpeg filter label for the base video stream (e.g. '[0:v]' or a video-transform chain's own output label).
 * @param {string} [textBlendMode] - One of shared/captionConfig.js's TEXT_BLEND_MODES, or falsy/'normal' for the plain overlay.
 * @returns {string[]} One or more filter_complex stage strings (no leading/trailing semicolons) to append after the `[captrack]` concat stage.
 */
function buildCaptionCompositeStages(baseVideoLabel, textBlendMode, opts = {}) {
  // Parameterized so this runs once per LAYER. There are up to two: the
  // transcript's captions (which may blend), and manually placed captions /
  // text overlays (which never do — see graphicsFrameGenerator.js's
  // buildTextElementSegments for why they must not inherit the caption's
  // blend mode). Every intermediate pad is prefixed, so two invocations in
  // one filter graph can't collide on a label name.
  const { trackLabel = '[captrack]', outLabel = '[outv]', prefix = 'ct', finalFormat = true } = opts;
  const pad = (name) => `[${prefix}_${name}]`;

  if (!textBlendMode || textBlendMode === 'normal') {
    // `format=yuv420` is the overlay's own compositing colourspace, and is
    // only correct as the LAST layer — an intermediate layer stays in rgb so
    // the next overlay isn't handed a chroma-subsampled base (the same class
    // of colour shift the blend branch below documents at length).
    return finalFormat
      ? [`${baseVideoLabel}${trackLabel}overlay=x=0:y=0:format=yuv420${outLabel}`]
      : [`${baseVideoLabel}${trackLabel}overlay=x=0:y=0:format=rgb${outLabel}`];
  }

  // The blend branch needs the base video TWICE — once to derive the blended
  // RGB layer, once again as the base the masked result is overlaid onto.
  // Referencing a raw demuxed input label like [0:v] twice is fine (ffmpeg
  // fans out real input streams automatically), which is why this worked
  // with no video transform active. But when a video transform IS active,
  // `baseVideoLabel` is a FILTER-GRAPH-DEFINED pad instead (e.g. [vt_out],
  // the video transform chain's own output — see buildVideoTransformFilterChain)
  // and a filter's output pad can only feed ONE downstream input unless
  // explicitly duplicated — reusing it a second time produced ffmpeg's
  // "Invalid stream specifier" / "matches no streams" errors and silently
  // fell back to the ASS pipeline (losing the blend mode AND, since [0:v]
  // was the fallback path, the video transform too). `split` here is always
  // valid (works for both a raw input and a filter-graph label), so it's
  // applied unconditionally rather than only when a video transform happens
  // to be active — one code path, no special-casing to keep in sync.
  return [
    `${trackLabel}split=2${pad('blend_src')}${pad('alpha_src')}`,
    `${pad('blend_src')}format=rgb24${pad('opaque')}`,
    `${pad('alpha_src')}alphaextract${pad('alpha')}`,
    `${baseVideoLabel}split=2${pad('base_src')}${pad('overlay_base')}`,
    `${pad('base_src')}format=rgb24${pad('base_rgb')}`,
    `${pad('base_rgb')}${pad('opaque')}blend=all_mode=${textBlendMode}:all_opacity=1${pad('blended_rgb')}`,
    `${pad('blended_rgb')}${pad('alpha')}alphamerge${pad('blended_masked')}`,
    `${pad('overlay_base')}${pad('blended_masked')}overlay=x=0:y=0:format=rgb${pad('composited_rgb')}`,
    finalFormat
      ? `${pad('composited_rgb')}format=yuv420p${outLabel}`
      // An intermediate layer stays RGB — converting to yuv420p here and
      // back would chroma-subsample twice for no reason.
      : `${pad('composited_rgb')}null${outLabel}`
  ];
}

// THE ENCODER. The export used to encode 4K on the CPU (libx264 ultrafast);
// Intel Quick Sync (h264_qsv) does it on the GPU — the same encoder the
// editing proxy already uses (proxyVideo.js). Measured on a 4K phone clip
// against its source (SSIM): CPU ultrafast CRF 23 scored 0.980 at 26MB; the
// GPU at quality 20 scores 0.988 at 20.5MB — better-looking AND smaller, at
// the same encode time. If the GPU encoder cannot run on this machine, the export is
// redone on the CPU, and the CPU is used from then on.
// BHYND_EXPORT_GPU=0 starts on the CPU.
const GPU_ENCODER_ARGS = ['-c:v', 'h264_qsv', '-global_quality', '20', '-preset', 'veryfast', '-pix_fmt', 'nv12'];
const CPU_ENCODER_ARGS = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23'];
let exportGpuUnavailable = process.env.BHYND_EXPORT_GPU === '0';

/** For tests that compare two exports pixel for pixel: the CPU encoder gives the same output every time, the GPU's varies a little between runs. */
export function setExportGpu(on) {
  exportGpuUnavailable = !on;
}

/** Which encoder an export would use now — chunks from different encoders are never joined (renderCache.js). */
export function exportEncoderInUse() {
  return exportGpuUnavailable ? 'cpu' : 'gpu';
}

/**
 * Composites a CONTIGUOUS, gap-filled sequence of timed PNG segments (see
 * graphicsFrameGenerator.js's buildFullTimelineSegments — every phrase's own
 * caption slices plus blank filler segments between them) onto a source
 * video with a single overlay pass.
 *
 * All segments are read through ONE ffmpeg `concat` DEMUXER input (a text
 * manifest listing each PNG + its duration — see buildConcatListFile) rather
 * than each segment being its own `-loop 1 -t <duration> -i <file>` argument
 * on the actual OS command line. This isn't a style choice: a caption with
 * any animation/keyframe window subdivides into many tens-of-ms segments (see
 * graphicsFrameGenerator.js's ANIMATION_SAMPLE_STEP_SECONDS), and a real
 * animated caption routinely produces 300+ of them — at one `-i` argument
 * each, that reliably exceeds the OS command-line length limit
 * (`spawn ENAMETOOLONG`, confirmed in practice with exactly this segment
 * count). A STATIC caption's word-boundary-only slicing stays far below that
 * limit, which is why this bug was invisible for non-animated captions and
 * only surfaced once any animation/keyframe was applied — the two cases were
 * always rendered by the exact same renderer (shared/captionGraphics.js) up
 * to this point; the divergence was purely in how many ffmpeg CLI arguments
 * the animated case happened to need. When this limit was hit,
 * tryRenderCaptionsWithGraphics (graphicsExport.js) caught the throw and
 * silently fell back to the legacy ASS/libass pipeline — which has no
 * blend-mode support at all and its own, visibly different font rendering,
 * exactly matching the "opaque white, slightly blurry" symptom reported for
 * animated captions specifically. Moving the segment list into a manifest
 * FILE (the same "move it out of the argv" fix already applied to the filter
 * graph itself below, for the same underlying OS limit) removes the
 * per-segment argument entirely: this function now spawns ffmpeg with
 * exactly ONE `-i` for the source video and ONE `-i` for the whole caption
 * track, regardless of how many hundreds of segments it contains.
 *
 * The concat demuxer's own per-entry `duration` directive is timestamp-based,
 * not frame-count-based, and its LAST entry's duration is a documented no-op
 * (ffmpeg only applies `duration` to the transition INTO the next entry) —
 * both are irrelevant to correctness here because `fps=` + `trim=duration=`
 * below re-derive the exact same fixed-frame-rate, exact-total-length stream
 * the previous per-segment `-loop/-r/-t` approach produced, from the
 * manifest's timestamps rather than from frame-count arithmetic.
 *
 * @param {string} inputVideoPath - Absolute path to the source video.
 * @param {{start:number, end:number, file:string}[]} segments - Contiguous, time-ordered segments from buildFullTimelineSegments, covering the video's full duration.
 * @param {string} outputPath - Absolute path for the rendered output video.
 * @param {object} [videoTransformOpts] - `{ videoTransform, duration, canvasWidth, canvasHeight, textBlendMode }` — the VIDEO's own keyframed transform (see shared/videoTransform.js / backend/utils/videoTransformFilter.js), plus the resolved caption text blend mode (see shared/captionConfig.js's resolveTextBlendMode). Omitted, an identity transform, and/or textBlendMode 'normal'/unset: `[0:v]` and the plain `overlay` compositing both flow through completely unchanged, byte-identical to before either feature existed.
 * @returns {Promise<string>} Resolves with outputPath.
 */
export function compositeGraphicsCaptionTrack(inputVideoPath, segments, outputPath, videoTransformOpts = {}) {
  // The export this belongs to, if any (exportProgress.js) — read now, while in its context.
  const progressJob = currentProgressJob();
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) return reject(new Error('FFmpeg static binary path could not be resolved.'));
    if (!segments.length) return reject(new Error('compositeGraphicsCaptionTrack: no segments to composite.'));

    // Each segment's duration is still quantized to an exact multiple of the
    // fixed compositor frame rate — same rationale as before this manifest
    // approach existed: an ordinary boundary-scale segment's own rounding
    // error is invisible, but an animation window's many tens-of-ms segments
    // would otherwise accumulate drift across the window (confirmed by
    // direct pixel comparison during this feature's own verification). The
    // manifest's timestamps are built purely by SUMMING these already-exact
    // quantized durations, so that guarantee carries over unchanged.
    // The text layers run at the VIDEO's own frame rate when it is known, so
    // their frames line up one-to-one with the picture's. At a fixed 50 fps
    // over a 29.97 fps video, an edge snapped to the 20 ms grid could sit up
    // to half a video frame from where the preview switched, and the frame
    // on either side of an interlude could show the wrong thing. Falls back
    // to the original fixed 50 when the rate is unknown.
    const COMPOSITOR_FPS = frameRateValue(videoTransformOpts.frameRate) ? videoTransformOpts.frameRate : '50';
    const FRAME_QUANTUM = 1 / (frameRateValue(COMPOSITOR_FPS) || 50);

    // A WINDOW of the export ({ start, frames } — renderCache.js's chunks):
    // the video is read from `start`, every layer stream is trimmed to the
    // same stretch of ITS timeline, and exactly `frames` frames come out at
    // the fixed rate, with no audio — the chunks are joined end to end and
    // the sound is mixed once, over the whole, afterwards. `start` sits on
    // the frame grid, so a chunk's frames are the ones the whole export has.
    const renderWindow = videoTransformOpts.window || null;
    const windowSeconds = renderWindow ? renderWindow.frames * FRAME_QUANTUM : null;
    // Each layer's list of pictures starts here, not at the video's beginning
    // (V2.9.93): a window used to read every picture before it as well, so
    // each ten seconds of a long export took longer than the ten before. On
    // the frame grid, with a little to spare, so every frame falls as it did.
    const listFrom = renderWindow ? Math.max(0, Math.round(renderWindow.start / FRAME_QUANTUM) - 3) * FRAME_QUANTUM : 0;
    const listTo = renderWindow ? renderWindow.start + windowSeconds + 3 * FRAME_QUANTUM : Infinity;
    const trimTo = (total) => (renderWindow
      ? `trim=start=${(renderWindow.start - listFrom).toFixed(6)}:duration=${windowSeconds.toFixed(6)}`
      : `trim=duration=${total.toFixed(3)}`);

    // Quantize each segment's BOUNDARY onto the frame grid, then take each
    // duration as the difference between consecutive boundaries — rather than
    // quantizing each duration independently.
    //
    // Independent per-duration quantization had an asymmetric floor
    // (`Math.max(FRAME_QUANTUM, ...)`) that stretched any segment shorter than
    // one frame up to a full frame. Because segments are CONTIGUOUS and tile
    // the video exactly, stretching one pushes every later segment later, so
    // the error accumulated as caption timing drift against the audio — not
    // merely a longer file. Measured on a real 4.02s export: segments summed
    // to exactly 4.020s raw, but 4.100s quantized, with the entire +0.080s
    // coming from 8 sub-frame segments hitting that floor (symmetric rounding
    // contributed -0.000s). By 35s the track ran ~0.46s long, and every
    // caption after the first sub-frame segment was late by the accumulated
    // amount.
    //
    // Boundary quantization is drift-free by construction: each segment starts
    // at its own true time snapped to the grid, errors never compound, and the
    // total is exactly the video duration snapped to the grid.
    // Rounded UP to the frame grid, not to the nearest: the preview shows an
    // element on a frame whose time t satisfies start <= t < end (see
    // shared/textElement.js's getActiveTextElements), and for frame times on
    // the grid that is exactly "from the first frame at or after start to the
    // last frame before end" — ceil on both edges. Nearest-rounding could put
    // the switch one frame early.
    //
    // The switch itself is placed a QUARTER frame before that frame, not on
    // it: exactly on a frame's timestamp the fps resampler below may take
    // either side, and exactly halfway it rounds a tie. A quarter frame early
    // is unambiguously nearer the frame it belongs to.
    const quantizeTime = (t) => {
      const frame = Math.ceil(t / FRAME_QUANTUM - 1e-6);
      return frame <= 0 ? 0 : (frame - 0.25) * FRAME_QUANTUM;
    };

    // A segment whose quantized span is zero is SHORTER THAN ONE FRAME at the
    // compositor's rate, so it cannot be displayed at all — there is no frame
    // boundary inside it. It is dropped, and the following entry's duration
    // absorbs its span (that neighbour's image covers those sub-frame
    // milliseconds instead). Dropping it is what keeps every other segment on
    // time; the old floor kept it at the cost of delaying everything after it.
    // Runs once per LAYER — there are up to two (see this function's
    // `textElementSegments` option), and both need identical quantization.
    // Returns null when a layer quantizes away entirely.
    const buildLayerTimeline = (layerSegments) => {
      const entries = [];
      let cursor = quantizeTime(layerSegments[0].start);
      const trackStart = cursor;
      layerSegments.forEach((segment) => {
        const end = quantizeTime(segment.end);
        if (end - cursor < FRAME_QUANTUM / 2) return; // sub-frame — not displayable
        entries.push({ file: segment.file, duration: end - cursor });
        cursor = end;
      });
      if (!entries.length) return null;
      const total = cursor - trackStart;
      if (!renderWindow) return { entries, total };
      // Only what this window shows; its last picture stays when the layer ends before it.
      let at = 0;
      const near = entries.flatMap((entry) => {
        const from = Math.max(at, listFrom); at += entry.duration;
        const to = Math.min(at, listTo);
        return to - from > 1e-9 ? [{ file: entry.file, duration: to - from }] : [];
      });
      return { entries: near.length ? near : [{ file: entries[entries.length - 1].file, duration: FRAME_QUANTUM }], total };
    };

    const captionLayer = buildLayerTimeline(segments);
    if (!captionLayer) return reject(new Error('compositeGraphicsCaptionTrack: every segment quantized away to sub-frame length.'));

    const orderedSegments = captionLayer.entries;
    const totalCaptionDuration = captionLayer.total;

    // ffmpeg's concat-demuxer manifest format: one `file '<path>'` line per
    // segment, each preceded by the `duration` (in seconds) that segment
    // should occupy. Per the demuxer's own documented behavior the FINAL
    // entry's duration is a no-op, so its file line is repeated once more
    // with no trailing duration (the standard, documented workaround) — the
    // `trim=duration=` stage below is what actually pins the exact total
    // length regardless, so this repeat only needs to keep the demuxer from
    // running out of input before that trim point, not be precise itself.
    // Paths are forward-slash-normalized and single-quote-escaped, matching
    // the concat demuxer's own quoting rules (mirrors the relative-path
    // slash normalization backend/utils/ffmpeg.js already does for the same
    // reason: Windows drive-letter colons and backslashes otherwise breaking
    // ffmpeg's own filter/manifest path parsing).
    const escapeConcatPath = (p) => p.replace(/\\/g, '/').replace(/'/g, `'\\''`);
    const writeConcatManifest = (entries) => {
      const listLines = [];
      // Each PNG is read by ffmpeg's image demuxer, whose default 25 fps makes
      // the concatenated stream's timebase 1/25 s — which re-rounded EVERY
      // segment edge to a 40 ms grid on the way in, whatever the durations
      // below said (measured: an interlude's last frame lost on a 29.97 fps
      // video). A 1 kHz image rate gives the stream millisecond timestamps.
      const imageOption = 'option framerate 1000';
      entries.forEach((entry) => {
        listLines.push(`file '${escapeConcatPath(entry.file)}'`);
        listLines.push(imageOption);
        // Microseconds, not milliseconds: at 29.97 fps a frame is 0.0333667 s,
        // and a millisecond-rounded duration shortens EVERY segment, the error
        // accumulating along the track.
        listLines.push(`duration ${entry.duration.toFixed(6)}`);
      });
      listLines.push(`file '${escapeConcatPath(entries[entries.length - 1].file)}'`);
      listLines.push(imageOption);
      const listPath = path.join(os.tmpdir(), `caption-studio-concat-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
      fs.writeFileSync(listPath, listLines.join('\n'), 'utf8');
      return listPath;
    };

    // The OVERLAY layer — manually placed captions / text overlays, kept as
    // its own stream so the caption's Text Blend Mode can't be applied to it
    // (see graphicsFrameGenerator.js's buildTextElementSegments for the bug
    // that caused). Absent for every project with no text elements, in which
    // case everything below is exactly the single-track graph it has always
    // been.
    // EXTRA LAYERS, composited over the captions in order. Each one is its
    // own stream with its own blend mode, because blending happens per LAYER
    // and the two kinds of manually placed text want opposite behaviour:
    //
    //  - manual CAPTIONS (shared/textElement.js's kind:'caption') are meant
    //    to be indistinguishable from the transcript's own captions, so they
    //    take the SAME Text Blend Mode. Compositing them alpha-over would
    //    leave a manual caption looking plainly different from the ones
    //    around it on any project using the transparent/blend look.
    //  - text OVERLAYS are independent artwork the user coloured
    //    deliberately, so they are never dragged through the caption's blend
    //    (see graphicsFrameGenerator.js's buildTextElementSegments).
    // textBlendMode is read off the options object directly: its own
    // destructuring happens further down, after the video-transform chain.
    const { textElementSegments, manualCaptionSegments, imageUnderSegments, layerRuns, textBlendMode: captionBlendMode, objectEffects } = videoTransformOpts;
    const extraLayers = [];
    const pushLayer = (segs, blendMode, prefix, label, beneathCaptions = false, isSubject = false) => {
      if (!segs || !segs.length) return;
      const timeline = buildLayerTimeline(segs);
      if (!timeline) return;
      extraLayers.push({ timeline, blendMode, prefix, label, beneathCaptions, isSubject });
    };
    // OBJECT-AWARE EFFECTS (graphicsFrameGenerator.js's
    // buildObjectEffectSegments). Spotlights, glows and outlines are one plain
    // layer, the FIRST pass — directly on the video, beneath every other
    // layer, where the preview's effects canvas sits.
    pushLayer(objectEffects?.overlay, 'normal', 'ofx', 'fxlayer', true);
    // BLEND LAYERS (V2.9.20, shared/wordBlend.js): each other blend mode the
    // captions' words use is its own stream, composited right after the
    // caption track with its own mode.
    (videoTransformOpts.blendSegments || []).forEach((layer, i) => pushLayer(layer.segments, layer.mode, `bl${i}_`, `bltrack${i}`));
    if (Array.isArray(layerRuns)) {
      // THE LAYER STACK's runs (shared/visualLayers.js), bottom to top: each
      // its own stream, composited in order — those beneath the captions
      // before the caption track, the rest after it. A manual-caption run
      // takes the caption's blend mode; every other run is a plain alpha-over.
      layerRuns.forEach((run, i) => pushLayer(
        run.segments,
        run.kind === 'caption-blend' || run.kind === 'captions-behind' ? captionBlendMode : 'normal',
        `lr${i}_`,
        `layer${i}`,
        !!run.beneathCaptions,
        // A SUBJECT pass (V2.2 dynamic occlusion) is not a picture to lay
        // over what is beneath it: it is a MATTE that cuts the subject out of
        // the video and puts those pixels back on top, so the layers already
        // composited below it end up BEHIND the subject.
        run.kind === 'subject'
      ));
    } else {
      // The V1.3 names: image layers placed UNDER the captions (a plain
      // alpha-over composited BEFORE the caption track), manual captions
      // (the caption's blend mode), then text (plain).
      pushLayer(imageUnderSegments, 'normal', 'iu', 'imgunder', true);
      pushLayer(manualCaptionSegments, captionBlendMode, 'mc', 'mcaptrack');
      pushLayer(textElementSegments, 'normal', 'tt', 'texttrack');
    }

    // AN EDITED VIDEO (V2.5.0, shared/timelineMap.js): the picture is the
    // original's kept pieces end to end — for a window, just the pieces its
    // stretch of the timeline is made of. Input 0 is the first piece, seeked
    // to where it starts; the others are added after every layer
    // (backend/utils/editedSource.js), and joined into [vedit] — which then
    // stands where [0:v] stands for an uncut video. Every layer is already
    // in timeline time, so nothing else changes.
    // The FRAMES are cut from the picture's pieces (V2.9.24), the sound
    // below from the sound's.
    const listOf = (segments) => (Array.isArray(segments) && segments.length ? segments : null);
    const editSegments = listOf(videoTransformOpts.pictureSegments) || listOf(videoTransformOpts.videoSegments);
    const soundSegments = listOf(videoTransformOpts.videoSegments);
    const pieces = editSegments
      ? sourcePiecesForRange(
        editSegments,
        renderWindow ? renderWindow.start : 0,
        renderWindow ? renderWindow.start + windowSeconds : (videoTransformOpts.duration || editSegments[editSegments.length - 1].timelineEnd)
      )
      : null;
    if (pieces && !pieces.length) return reject(new Error('compositeGraphicsCaptionTrack: the edit list leaves nothing of the video to render.'));

    const concatListPath = writeConcatManifest(orderedSegments);
    const videoInput = pieces
      ? pieceInputArgs(inputVideoPath, pieces[0])
      : [...(renderWindow ? ['-ss', renderWindow.start.toFixed(6)] : []), '-i', inputVideoPath];
    const inputArgs = ['-y', ...videoInput, '-f', 'concat', '-safe', '0', '-i', concatListPath];
    extraLayers.forEach((layer, idx) => {
      // Input 0 is the video, 1 the caption track, so extra layers start at 2.
      layer.inputIndex = idx + 2;
      layer.concatListPath = writeConcatManifest(layer.timeline.entries);
      inputArgs.push('-f', 'concat', '-safe', '0', '-i', layer.concatListPath);
    });
    // SUBJECT ISOLATION (shared/objects/subject.js): two streams read the
    // same way but used by the stages below rather than overlaid — what goes
    // BEHIND the object, and the object's own alpha matte. Both blank
    // wherever there is no mask, which leaves the video untouched there.
    const subjectStreams = {};
    ['background', 'subjectMask'].forEach((name) => {
      const segs = objectEffects?.[name];
      const timeline = segs?.length ? buildLayerTimeline(segs) : null;
      if (!timeline) return;
      const inputIndex = 2 + extraLayers.length + Object.keys(subjectStreams).length;
      inputArgs.push('-f', 'concat', '-safe', '0', '-i', writeConcatManifest(timeline.entries));
      subjectStreams[name] = { timeline, inputIndex };
    });
    // ...and the effects' blur MASKS: one stream per blur strength, read the
    // same way, used by the blur stages below rather than overlaid.
    const blurMasks = [];
    (objectEffects?.masks || []).forEach((mask) => {
      const timeline = mask.segments?.length ? buildLayerTimeline(mask.segments) : null;
      if (!timeline || !(mask.sigma > 0)) return;
      const inputIndex = 2 + extraLayers.length + Object.keys(subjectStreams).length + blurMasks.length;
      const listPath = writeConcatManifest(timeline.entries);
      inputArgs.push('-f', 'concat', '-safe', '0', '-i', listPath);
      blurMasks.push({ timeline, sigma: mask.sigma, inputIndex, label: `fxmask${blurMasks.length}` });
    });

    // THE COMPOSITION's decoration images (backend/utils/videoDecoration.js):
    // still PNGs the video is masked by and laid between. The mask is looped —
    // alphamerge needs one per video frame; the two overlays repeat their
    // single frame on their own. Absent for an undecorated video.
    const composition = videoTransformOpts.composition || null;
    const decorationInputs = {};
    let nextInputIndex = 2 + extraLayers.length + Object.keys(subjectStreams).length + blurMasks.length;
    const decorationFiles = composition?.files || {};
    if (decorationFiles.mask) {
      inputArgs.push('-loop', '1', '-t', String(Math.ceil((videoTransformOpts.duration || 1) + 1)), '-i', decorationFiles.mask);
      decorationInputs.mask = `[${nextInputIndex++}:v]`;
    }
    ['under', 'over'].forEach((part) => {
      if (!decorationFiles[part]) return;
      inputArgs.push('-i', decorationFiles[part]);
      decorationInputs[part] = `[${nextInputIndex++}:v]`;
    });

    // `fps=` resamples the demuxer's variable, duration-driven timestamps
    // into the same fixed-rate stream `-loop 1 -r 50 -t X` used to produce
    // per segment; `format=rgba` guarantees the fps filter's own output
    // stays alpha-carrying (same normalization the old per-segment
    // `format=rgba[sN]` stages provided); `trim=duration=`+`setpts=`
    // hard-pins the stream to the exact known total length and resets its
    // timestamps to start at 0, eliminating the concat demuxer's "final
    // entry's duration is a no-op" ambiguity entirely rather than relying on
    // the repeated last-file line above to get it exactly right on its own.
    //
    // The format conversion comes BEFORE fps=, so it runs once per still
    // image rather than once per output frame (fps= then repeats the already
    // converted frame). Built further down, once the passes are known — see
    // trackStage / overlayFormatFor.
    const pieceInputs = pieces
      ? [0, ...pieces.slice(1).map((piece) => { inputArgs.push(...pieceInputArgs(inputVideoPath, piece)); return nextInputIndex++; })]
      : null;
    const editStages = pieces ? videoJoinStages(pieces, pieceInputs, '[vedit]', frameRateValue(videoTransformOpts.frameRate)) : [];

    const trackStage = (inputIndex, total, label, format) => (
      `[${inputIndex}:v]format=${format},fps=${COMPOSITOR_FPS},${trimTo(total)},setpts=PTS-STARTPTS[${label}]`
    );

    // The VIDEO's own keyframed transform (see videoTransformFilter.js) —
    // when present, produces a `[vt_out]` stage that REPLACES `[0:v]` as
    // what the caption track overlays onto, so captions still composite on
    // top exactly as before, now onto the transformed video. Absent (no
    // videoTransform, or the plain identity), `[0:v]` is used directly —
    // zero change to every existing export.
    const { videoTransform, duration, canvasWidth, canvasHeight, textBlendMode } = videoTransformOpts;
    // THE KEYWORD FOCUS FLASH (V2.8.3, shared/motion/focusFlash.js), on the
    // video picture itself — before it is placed and decorated, as the
    // preview filters only the video element. One filter per mode, each on
    // only during its own flashes (in this window's own time).
    const flashStages = [];
    let sourceLabel = pieces ? '[vedit]' : '[0:v]';
    // A window of an uncut video: onto the frame grid here, where the pieces
    // of a cut one are (videoJoinStages) — a phone's frames come unevenly.
    if (renderWindow && !pieces) {
      editStages.push(`[0:v]fps=${COMPOSITOR_FPS}[vgrid]`);
      sourceLabel = '[vgrid]';
    }
    const flashOffset = renderWindow ? renderWindow.start : 0;
    // ...and before that, its COLOUR (V2.9.27, videoAdjustFilter.js): the
    // preview's filter list puts Adjust first too.
    // The GRADE goes first of all (V2.9.33, videoGradeFilter.js), then Adjust on top — the preview's order.
    // ...changing over time and by part (V2.9.60): in this window's own time, on the picture's pieces.
    const gradeStage = buildVideoGradeStage(videoTransform, { inputLabel: sourceLabel, offset: flashOffset, seconds: windowSeconds || duration || 0, segments: editSegments });
    if (gradeStage) { flashStages.push(gradeStage.text); sourceLabel = gradeStage.label; }
    const adjustStage = buildVideoAdjustStage(videoTransform, { inputLabel: sourceLabel, offset: flashOffset, seconds: windowSeconds || duration || 0 });
    if (adjustStage) { flashStages.push(adjustStage.text); sourceLabel = adjustStage.label; }
    const flashHeight = videoTransformOpts.sourceHeight || canvasHeight || 1080;
    ['mono', 'dim', 'blur'].forEach((mode) => {
      const spans = (videoTransformOpts.focusFlash || []).filter((s) => s.mode === mode)
        .map((s) => ({ start: s.start - flashOffset, end: s.end - flashOffset }))
        .filter((s) => s.end > 0 && (!windowSeconds || s.start < windowSeconds));
      if (!spans.length) return;
      const enable = spans.map((s) => `between(t,${Math.max(0, s.start).toFixed(3)},${s.end.toFixed(3)})`).join('+');
      const label = `[vflash_${mode}]`;
      flashStages.push(`${sourceLabel}${focusFlashFfmpeg(mode, flashHeight, enable)}${label}`);
      sourceLabel = label;
    });
    const videoTransformChain = (duration && canvasWidth && canvasHeight)
      ? buildVideoTransformFilterChain(videoTransform, duration, canvasWidth, canvasHeight, composition ? { ...composition, inputs: decorationInputs } : null, { absoluteFrom: renderWindow ? renderWindow.start : null, frameRate: frameRateValue(COMPOSITOR_FPS), sourceLabel: sourceLabel === '[0:v]' ? null : sourceLabel })
      : null;
    const baseVideoLabel = videoTransformChain ? videoTransformChain.outputLabel : sourceLabel;

    // Text Blend Mode: 'normal'/unset (the default, and every export before
    // this feature existed) keeps the single plain `overlay` line below,
    // completely unchanged. Any other value composites the caption track
    // with an ffmpeg `blend` filter instead of a plain alpha-over, so the
    // text visually merges with the video colors underneath it (like a CSS
    // mix-blend-mode/CapCut "blend mode text" effect) — see
    // buildCaptionCompositeStages' own doc comment for why `blend` (which
    // ignores alpha and blends the WHOLE frame) needs the extra split/
    // alphamerge masking step to only affect glyph-covered pixels.
    // Captions first, then overlays on top — the same z-order the preview
    // uses (its text canvas sits above the captions canvas). The overlay
    // pass is always a plain alpha-over: text the user coloured
    // deliberately must not be dragged through the caption's blend.
    // Each layer composites onto the result of the previous one, so only the
    // LAST pass converts to yuv420p — an intermediate conversion would
    // chroma-subsample the base a following overlay is then composited
    // against (see buildCaptionCompositeStages' finalFormat).
    // The passes, bottom first: any layer beneath the captions, the caption
    // track, then the rest. Without an image-under layer this is exactly the
    // chain it always was (captions, then each extra layer).
    const compositeStages = [];
    let currentBase = baseVideoLabel;
    // SUBJECT ISOLATION, before anything else goes on: the background over
    // the video's own rectangle, then the video's pixels back on top through
    // the object's matte — the two draws the preview makes, in that order
    // (src/js/components/objectEffects.js's drawSubjects).
    //
    // Both streams are blank wherever the segmentation has no mask, and a
    // blank background overlaid changes nothing while a blank matte puts
    // nothing back: the video passes through those stretches untouched,
    // which is exactly what "no mask, no claim" means.
    if (subjectStreams.background && subjectStreams.subjectMask) {
      const p = (name) => `[subj_${name}]`;
      const track = (stream, label, extra = '') => (
        `[${stream.inputIndex}:v]fps=${COMPOSITOR_FPS},format=rgba,${trimTo(stream.timeline.total)},setpts=PTS-STARTPTS${extra}${label}`
      );
      compositeStages.push(
        track(subjectStreams.background, p('bg')),
        track(subjectStreams.subjectMask, p('matte'), ',alphaextract'),
        `${currentBase}split=2${p('under')}${p('src')}`,
        // The subject: the placed video kept only where the matte is.
        `${p('src')}${p('matte')}alphamerge${p('cut')}`,
        // The background over the video, then the subject over that.
        `${p('under')}${p('bg')}overlay=x=0:y=0:format=rgb:eof_action=pass${p('filled')}`,
        `${p('filled')}${p('cut')}overlay=x=0:y=0:format=rgb:eof_action=pass${p('out')}`
      );
      currentBase = p('out');
    }
    // BLUR effects, on the placed video itself, before any layer goes on: a
    // Gaussian-blurred copy (gblur's sigma = the preview's canvas
    // blur(sigma px)) laid over the video through the effect's mask, so only
    // the tracked region is blurred — fading as the mask does.
    blurMasks.forEach((mask, i) => {
      const p = (name) => `[fxb${i}_${name}]`;
      compositeStages.push(
        `[${mask.inputIndex}:v]fps=${COMPOSITOR_FPS},format=rgba,${trimTo(mask.timeline.total)},setpts=PTS-STARTPTS,alphaextract${p('m')}`,
        `${currentBase}split=2${p('base')}${p('src')}`,
        `${p('src')}format=gbrp,gblur=sigma=${mask.sigma},format=rgba${p('blur')}`,
        `${p('blur')}${p('m')}alphamerge${p('masked')}`,
        `${p('base')}${p('masked')}overlay=x=0:y=0:format=rgb:eof_action=pass${p('out')}`
      );
      currentBase = p('out');
    });
    // V2.2 DYNAMIC OCCLUSION: a subject pass needs the PLACED VIDEO's own
    // pixels, and an ffmpeg label can only be consumed once — so the video is
    // split here, one copy for each subject pass plus one for the chain.
    const subjectPasses = extraLayers.filter((layer) => layer.isSubject);
    const subjectSources = new Map();
    if (subjectPasses.length) {
      const labels = subjectPasses.map((_, i) => `[subjsrc${i}]`);
      compositeStages.push(`${currentBase}split=${subjectPasses.length + 1}[subjchain]${labels.join('')}`);
      subjectPasses.forEach((layer, i) => subjectSources.set(layer, labels[i]));
      currentBase = '[subjchain]';
    }
    const passes = [
      ...extraLayers.filter((layer) => layer.beneathCaptions),
      // With keyword-only blend the caption track itself stays plain; the blend
      // moves to the keyword stream above (manual captions keep the real mode).
      { label: 'captrack', blendMode: videoTransformOpts.captionLayerBlend || textBlendMode, prefix: 'ct' },
      ...extraLayers.filter((layer) => !layer.beneathCaptions)
    ];
    const chainLabelFor = (i) => (i === passes.length - 1 ? '[outv]' : `[after_layer_${i}]`);
    // THE FORMAT A STREAM ARRIVES IN. The top pass, when it is a plain
    // alpha-over, composites in yuv420 (buildCaptionCompositeStages'
    // finalFormat) — so its stream is made yuva420p up front, once per still
    // image. Left rgba, overlay converted it again for EVERY output frame: at
    // 4K that was most of the compositing time (600 conversions of a 33MB
    // frame for 20 seconds of video, against ~90 unique images). Every other
    // stream stays rgba — a blend, a subject matte, an intermediate rgb pass
    // need exactly that.
    const overlayFormatFor = (label) => {
      const idx = passes.findIndex((pass) => pass.label === label);
      if (idx !== passes.length - 1) return 'rgba';
      const pass = passes[idx];
      return !pass.isSubject && (!pass.blendMode || pass.blendMode === 'normal') ? 'yuva420p' : 'rgba';
    };
    const captionTrackStage = trackStage(1, totalCaptionDuration, 'captrack', overlayFormatFor('captrack'));
    const extraTrackStages = extraLayers.map((layer) => trackStage(layer.inputIndex, layer.timeline.total, layer.label, overlayFormatFor(layer.label)));
    passes.forEach((pass, idx) => {
      const outLabel = chainLabelFor(idx);
      if (pass.isSubject) {
        // The subject, cut out of the placed video by this pass's matte and
        // laid over everything composited so far — which is exactly what puts
        // those layers behind them. Where the matte is blank nothing is put
        // back, and the layers simply show.
        const p = (name) => `[${pass.prefix}${name}]`;
        compositeStages.push(
          `[${pass.label}]alphaextract${p('matte')}`,
          `${subjectSources.get(pass)}${p('matte')}alphamerge${p('cut')}`,
          `${currentBase}${p('cut')}overlay=x=0:y=0:format=${idx === passes.length - 1 ? 'yuv420' : 'rgb'}:eof_action=pass${outLabel}`
        );
        currentBase = outLabel;
        return;
      }
      compositeStages.push(...buildCaptionCompositeStages(currentBase, pass.blendMode, {
        trackLabel: `[${pass.label}]`,
        outLabel,
        prefix: pass.prefix,
        finalFormat: idx === passes.length - 1
      }));
      currentBase = outLabel;
    });

    // The audio timeline (sound effects + imported tracks — see
    // backend/utils/audioMixFilter.js). Its `-i` arguments are appended AFTER
    // the two above, so it starts numbering at input index 2. When there is
    // nothing to mix this is null and the output args below keep the original
    // `-map 0:a? -c:a copy` passthrough exactly as it always was — an export
    // with no audio edits is byte-identical to one from before this feature
    // existed, including still being a stream copy rather than a re-encode.
    const { audio, hasSourceAudio } = videoTransformOpts;
    // An edited video's own sound: its pieces cut from one more, un-seeked
    // input of the file and joined, faded at each cut — only when something
    // reads it (a filter output nothing reads is an error).
    const soundIndex = pieces && !renderWindow && hasSourceAudio !== false ? nextInputIndex : null;
    const audioMix = (audio && duration && !renderWindow)
      ? buildAudioMixGraph(audio, { duration, hasSourceAudio: hasSourceAudio !== false, firstInputIndex: nextInputIndex + (soundIndex != null ? 1 : 0), sourceLabel: pieces ? '[aedit]' : '[0:a]' })
      : null;
    const editAudio = soundIndex != null && (audioMix ? audioMix.usesSourceAudio : true);
    if (soundIndex != null) {
      // Added either way, so the mix's input numbers above stay right; unread when muted.
      inputArgs.push(...soundInputArgs(inputVideoPath));
      nextInputIndex += 1;
    }
    // The sound's own pieces; uncut while the picture is cut: the whole file, from its start.
    const soundPieces = pieces
      ? sourcePiecesForRange(soundSegments || resolveSegments(null, duration), 0, duration)
      : null;
    if (editAudio) editStages.push(...audioJoinStages(soundPieces, soundIndex, '[aedit]', videoTransformOpts.soundCrossfades));
    if (audioMix) inputArgs.push(...audioMix.inputArgs);

    const filterComplex = [
      ...editStages,
      ...flashStages,
      ...(videoTransformChain ? [videoTransformChain.filterComplex] : []),
      captionTrackStage,
      ...extraTrackStages,
      ...compositeStages,
      ...(audioMix ? audioMix.filterStages : []),
      // A window comes out frame for frame: every picture in it is on the
      // frame grid already, so it is only counted in whole frames again. Not
      // `fps=`: after a join that drops the last frame, one short per chunk,
      // the joined export running ahead of its sound (V2.9.47). -frames:v
      // caps the count, and `-r` tells the encoder the rate.
      ...(renderWindow ? [`[outv]settb=1/(${COMPOSITOR_FPS})[outwin]`] : [])
    ].join(';');

    // The filter graph is written to a FILE and passed via
    // `-filter_complex_script` instead of `-filter_complex <string>` on the
    // command line. This is not cosmetic: a video-transform keyframe chain
    // (see videoTransformFilter.js) samples the whole export duration and
    // can easily produce a filter graph tens of thousands of characters
    // long, and a caption track with many segments adds more on top of
    // that — both comfortably exceed the OS's command-line length limit
    // (confirmed in practice: `spawn` throwing `ENAMETOOLONG` on a filter
    // graph of ~33k characters). That failure was previously silent from
    // the CALLER's point of view: tryRenderCaptionsWithGraphics(in
    // graphicsExport.js) catches any error here and falls back to the
    // legacy ASS pipeline, which does not support Rolling Stack, keyframes,
    // per-word/keyword animation, or video transforms the same way — so a
    // filter graph too long to pass as an argument silently downgraded the
    // ENTIRE export to the old renderer, discarding every one of those
    // features at once, exactly matching this bug's reported symptoms. A
    // script file has no such length limit regardless of graph complexity
    // or export duration.
    const filterScriptPath = path.join(os.tmpdir(), `caption-studio-filter-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
    fs.writeFileSync(filterScriptPath, filterComplex, 'utf8');

    const argsFor = (encoderArgs) => [
      ...inputArgs,
      '-filter_complex_script', filterScriptPath,
      '-map', renderWindow ? '[outwin]' : '[outv]',
      ...(renderWindow ? ['-frames:v', String(renderWindow.frames), '-r', String(COMPOSITOR_FPS), '-an'] : []),
      // With an audio mix, the mixed stream replaces the source's own audio
      // map and must be encoded (it is raw filter output, so there is nothing
      // to copy). AAC 192k stereo is the safe, universally-playable choice for
      // an MP4 and is well above transparent for speech plus effects.
      ...(renderWindow ? [] : audioMix
        ? ['-map', audioMix.outputLabel, ...EXPORT_AUDIO, '-ar', '48000', '-ac', '2']
        : pieces
          ? (editAudio ? ['-map', '[aedit]', ...EXPORT_AUDIO, '-ar', '48000', '-ac', '2'] : [])
          : ['-map', '0:a?', '-c:a', 'copy']),
      ...encoderArgs,
      outputPath
    ];

    const useGpu = !exportGpuUnavailable;
    const firstArgs = argsFor(useGpu ? GPU_ENCODER_ARGS : CPU_ENCODER_ARGS);
    console.log(`Executing FFmpeg Graphics Composite command (${orderedSegments.length} of ${segments.length} segments displayable, via ${1 + extraLayers.length} concat-manifest input(s), ${useGpu ? 'GPU' : 'CPU'} encoder): ${ffmpegPath} ${firstArgs.slice(0, 4).join(' ')} ... [concat list: ${concatListPath}] ... [filter_complex_script: ${filterScriptPath}, ${filterComplex.length} chars] ... ${firstArgs.slice(-8).join(' ')}`);

    const cleanupScript = () => {
      try { fs.unlinkSync(filterScriptPath); } catch (cleanupErr) { /* best-effort; a leftover temp file is harmless */ }
      try { fs.unlinkSync(concatListPath); } catch (cleanupErr) { /* best-effort; a leftover temp file is harmless */ }
      extraLayers.forEach((layer) => {
        try { fs.unlinkSync(layer.concatListPath); } catch (cleanupErr) { /* best-effort */ }
      });
    };

    // The finished video's length: as passed, else where the last segment ends.
    const outputSeconds = Number(videoTransformOpts.duration) || segments.reduce((m, s) => Math.max(m, Number(s?.end) || 0), 0);
    const runOnce = (args) => new Promise((done, fail) => {
      const ffmpegProc = spawn(ffmpegPath, args);
      trackFfmpeg(ffmpegProc, outputSeconds, 'encode', progressJob);
      // The background renderer runs its chunks below normal priority, so
      // editing and playback stay smooth while it works (renderCache.js).
      if (videoTransformOpts.lowPriority) {
        try { os.setPriority(ffmpegProc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed here: normal priority */ }
      }
      videoTransformOpts.onSpawn?.(ffmpegProc);
      const stderrLines = [];
      ffmpegProc.stderr.on('data', (data) => {
        const newLines = data.toString().split('\n');
        stderrLines.push(...newLines);
        if (stderrLines.length > 50) stderrLines.splice(0, stderrLines.length - 50);
      });
      ffmpegProc.on('error', fail);
      ffmpegProc.on('close', (code) => {
        if (code === 0) return done(outputPath);
        const errorSummary = stderrLines.join('\n');
        const err = new Error(`FFmpeg graphics composite failed with exit code ${code}. Details: ${errorSummary.slice(-500)}`);
        err.details = errorSummary;
        fail(err);
      });
    });

    // The GPU encoder first; if it cannot run here (no Quick Sync, a driver
    // that refuses the size), the same graph again on the CPU — and the CPU
    // from then on, so a machine without it pays for the failed try once.
    runOnce(firstArgs)
      .catch((err) => {
        if (!useGpu) throw err;
        exportGpuUnavailable = true;
        console.warn(`[GraphicsExport] GPU encoder unavailable, encoding on the CPU from now on: ${String(err.details || err.message).split('\n').filter(Boolean).slice(-1)[0] || ''}`);
        try { fs.unlinkSync(outputPath); } catch { /* nothing written */ }
        return runOnce(argsFor(CPU_ENCODER_ARGS));
      })
      .then((out) => { cleanupScript(); resolve(out); })
      .catch((err) => {
        cleanupScript();
        console.error(`FFmpeg graphics composite failed. Details:\n${err.details || err.message}`);
        reject(err);
      });
  });
}
