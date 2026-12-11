import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { extractAudio, burnSubtitles } from '../utils/ffmpeg.js';
import { transcribeAudio } from '../services/whisperService.js';
import { generateSubtitleFromTranscript, generateUnifiedShadowSubtitle } from '../services/subtitleService.js';
import { resolveASSStyle } from '../utils/assWriter.js';
import { analyzeTranscript } from '../services/keywordAnalysisService.js';
import { groupWordsToPhrases } from '../utils/phraseGrouper.js';
import { cleanupJobAssets } from '../utils/cleanup.js';
import { tryRenderCaptionsWithGraphics, graphicsFramesDirFor, getLastGraphicsFailure, compositeTextElementsOnto } from '../utils/graphicsExport.js';
import { startProxyJob, getProxyJob, probeVideo, PROXY_LONG_SIDE } from '../utils/proxyVideo.js';
import { requestPrerender, renderFromChunks, prerenderStatus, renderCacheDirFor } from '../utils/renderCache.js';
import { prepareEditedFallback } from '../utils/editedFallback.js';
import { cachedEnergy } from '../utils/audioEnergy.js';

/**
 * After an ASS fallback burn: puts the project's text elements (overlays,
 * manual captions, cinematic interludes) onto the burned file — see
 * compositeTextElementsOnto. Returns whether the file now carries them
 * (true also when there were none to carry). A failure here keeps the burned
 * file and reports false, rather than failing the whole render.
 */
async function addTextElementsToFallbackRender(renderedVideoPath, styles, framesDir, label, edit = null) {
  const withText = renderedVideoPath.replace(/\.mp4$/i, '') + '.with-text.mp4';
  try {
    const added = await compositeTextElementsOnto(renderedVideoPath, styles, withText, framesDir, { edit });
    if (!added) return true;
    fs.renameSync(withText, renderedVideoPath);
    return true;
  } catch (err) {
    console.error('[' + label + '] Could not add text overlays to the fallback render: ' + err.message);
    try { if (fs.existsSync(withText)) fs.unlinkSync(withText); } catch { /* best effort */ }
    return false;
  }
}
import { getVideoInfo, getAudioInfo } from '../utils/graphicsCompositor.js';
import { normalizeAudioTimeline, hasAnyAudio } from '../../shared/audioTimeline.js';
import { normalizeTextElementList, isTextElementRenderable } from '../../shared/textElement.js';
import { normalizeImageLayerList } from '../../shared/imageLayer.js';
import { normalizeShapeLayerList } from '../../shared/shapeLayer.js';
import { normalizeGraphicLayerList } from '../../shared/graphicLayer.js';
import { normalizeMotionLayerList } from '../../shared/motionLayer.js';
import { normalizeObjectEffectList } from '../../shared/objects/effects.js';
import { compositionNeedsRender } from '../utils/videoDecoration.js';
import { isValidProgressId, runWithProgress, currentProgressJob, trackFfmpeg, finishProgress, cancelProgress, ExportCancelled } from '../utils/exportProgress.js';

/**
 * Everything the ASS/libass fallback burn needs to mix the audio timeline
 * itself (see backend/utils/ffmpeg.js's burnSubtitles). The graphics path
 * already probed the video, so this only runs on the fallback branch — and
 * only when there is actually audio to mix, so an export with no audio edits
 * pays for no extra probe at all.
 *
 * Returning `{}` on any failure is deliberate: a probe that didn't work must
 * degrade to "burn the captions without the audio mix", never fail the render.
 */
async function resolveFallbackAudioOptions(videoPath, styles) {
  const audio = normalizeAudioTimeline(styles?.audio);
  if (!hasAnyAudio(audio)) return {};
  try {
    const { duration, hasAudio } = await getVideoInfo(videoPath);
    return { audio, duration, hasSourceAudio: hasAudio };
  } catch (err) {
    console.warn(`[Pipeline] Could not probe video for the audio mix, burning captions without it: ${err.message}`);
    return {};
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const activeJobIds = new Set();
const JOB_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidJobId(value) {
  return typeof value === 'string' && JOB_ID_PATTERN.test(value);
}

function getMaxConcurrentJobs() {
  const configuredLimit = Number.parseInt(process.env.MAX_CONCURRENT_JOBS || '2', 10);
  return Number.isInteger(configuredLimit) && configuredLimit > 0 ? configuredLimit : 2;
}

/**
 * Extracts the flat, speaking-order word list from a Whisper transcription
 * payload, whether words live at the top level or nested inside segments.
 */
function extractFlatWords(transcriptionJSON) {
  if (transcriptionJSON.words && Array.isArray(transcriptionJSON.words)) {
    return transcriptionJSON.words;
  }
  const words = [];
  if (transcriptionJSON.segments) {
    for (const seg of transcriptionJSON.segments) {
      if (seg.words && Array.isArray(seg.words)) {
        words.push(...seg.words);
      }
    }
  }
  return words;
}

/**
 * Merges a flat, enriched word list (same length/order as extractFlatWords
 * produced) back into the transcription payload, matching whichever shape
 * (top-level words vs. per-segment words) the payload originally used.
 */
function mergeWordsIntoTranscription(transcriptionJSON, enrichedWords) {
  if (transcriptionJSON.words && Array.isArray(transcriptionJSON.words)) {
    transcriptionJSON.words = enrichedWords;
    return;
  }
  if (transcriptionJSON.segments) {
    let cursor = 0;
    for (const seg of transcriptionJSON.segments) {
      if (seg.words && Array.isArray(seg.words)) {
        seg.words = enrichedWords.slice(cursor, cursor + seg.words.length);
        cursor += seg.words.length;
      }
    }
  }
}


// Ensure output, transcripts and subtitles directories exist
const outputDir = path.join(__dirname, '../output');
const transcriptsDir = path.join(__dirname, '../transcripts');
const subtitlesDir = path.join(__dirname, '../subtitles');

if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}
if (!fs.existsSync(transcriptsDir)) {
  fs.mkdirSync(transcriptsDir, { recursive: true });
}
if (!fs.existsSync(subtitlesDir)) {
  fs.mkdirSync(subtitlesDir, { recursive: true });
}

/**
 * Handles the video upload, triggers FFmpeg audio extraction,
 * sends audio WAV to Whisper API, records output json,
 * compiles ASS karaoke subtitles, burns subtitles into video,
 * and cleans up temporary files.
 */
export async function uploadAndExtractAudio(req, res, next) {
  const videoFile = req.file;

  if (!videoFile) {
    return res.status(400).json({
      success: false,
      message: 'No video file provided or file rejected by validations.'
    });
  }

  const videoPath = videoFile.path;
  const videoFilename = videoFile.filename;
  // Use the same base UUID for files
  const baseName = path.parse(videoFilename).name;
  const audioFilename = `${baseName}.wav`;
  const audioPath = path.join(outputDir, audioFilename);
  const transcriptFilename = `${baseName}.json`;
  const transcriptPath = path.join(transcriptsDir, transcriptFilename);
  const subtitleFilename = `${baseName}.ass`;
  const subtitlePath = path.join(subtitlesDir, subtitleFilename);
  const renderedVideoFilename = `${baseName}_captioned.mp4`;
  const renderedVideoPath = path.join(outputDir, renderedVideoFilename);

  if (activeJobIds.size >= getMaxConcurrentJobs()) {
    cleanupJobAssets(baseName);
    return res.status(503).json({
      success: false,
      message: 'The processing queue is full. Please try again shortly.'
    });
  }

  console.log(`[Pipeline] [${baseName}] Processing media pipeline:\n  Video: ${videoPath}\n  Audio: ${audioPath}\n  Transcript: ${transcriptPath}\n  Subtitles: ${subtitlePath}\n  Rendered: ${renderedVideoPath}`);

  activeJobIds.add(baseName);

  // THE EDITING PROXY (utils/proxyVideo.js) — a browser-safe H.264 copy of a
  // video the browser may not be able to play (an iPhone's HEVC, 4K). It runs
  // in the BACKGROUND, side by side with transcription below; the response
  // does not wait for it, and the editor asks GET /api/upload/proxy/:baseName
  // until it is ready. The original stays untouched as the export master.
  startProxyJob(baseName, videoPath, path.join(outputDir, `${baseName}_proxy.mp4`));

  let activeProc = null;
  let isRequestFinished = false;

  // Handle client request cancellation/abort during upload/processing
  req.on('aborted', () => {
    if (!isRequestFinished) {
      console.log(`[Pipeline] [${baseName}] Warning: Client request aborted before completion. Initiating cleanup...`);
      if (activeProc) {
        try {
          activeProc.kill('SIGKILL');
          console.log(`[Pipeline] [${baseName}] Signal sent: Killed active FFmpeg child process.`);
        } catch (killErr) {
          console.error(`[Pipeline] [${baseName}] Error killing FFmpeg process:`, killErr.message);
        }
      }
      cleanupJobAssets(baseName);
    }
  });

  try {
    // 1. Extract audio from video file using local FFmpeg
    console.log(`[Pipeline] [${baseName}] Stage: Audio Extraction Started`);
    const audioExtractStart = Date.now();
    await extractAudio(videoPath, audioPath, {
      onSpawn: (proc) => { activeProc = proc; }
    });
    console.log(`[Pipeline] [${baseName}] Stage: Audio Extraction Completed (Duration: ${Date.now() - audioExtractStart}ms)`);
    activeProc = null;

    // 2. Send audio file to Whisper-compatible transcription service
    console.log(`[Pipeline] [${baseName}] Stage: Whisper Request Started`);
    const whisperStart = Date.now();
    const transcriptionJSON = await transcribeAudio(audioPath);
    console.log(`[Pipeline] [${baseName}] Stage: Whisper Request Completed (Duration: ${Date.now() - whisperStart}ms)`);

    // 3. Extract flat word-level data, run AI keyword emphasis tagging (best-effort,
    // never fails the pipeline), and merge the enriched words back into the
    // transcription payload before anything downstream reads it.
    let words = extractFlatWords(transcriptionJSON);

    console.log(`[Pipeline] [${baseName}] Stage: AI Content Analysis Started`);
    const keywordAnalysisStart = Date.now();
    // ONE analysis pass now produces three things: emphasis keywords (as
    // before), semantic content events, and suggested visual moments — see
    // keywordAnalysisService.js's analyzeTranscript. The events carry
    // timestamps already resolved from this transcript's own word timings, so
    // the editor never has to reconcile two clocks.
    const analysis = await analyzeTranscript(words);
    words = analysis.words;
    const contentEvents = analysis.contentEvents;
    const visualSuggestions = analysis.visualSuggestions;
    // Why there are no events, when there are none — so the editor can say
    // "the analysis was rate-limited" rather than implying the video has no
    // sound-worthy moments. Null when the analysis ran.
    const analysisError = analysis.analysisError || null;
    console.log(`[Pipeline] [${baseName}] Stage: AI Content Analysis Completed (Duration: ${Date.now() - keywordAnalysisStart}ms)`);

    mergeWordsIntoTranscription(transcriptionJSON, words);
    // Persisted alongside the words so a later /regenerate (which reads this
    // file) still has the analysis without paying for another model call.
    transcriptionJSON.contentEvents = contentEvents;
    transcriptionJSON.visualSuggestions = visualSuggestions;

    // 4. Save raw transcription JSON output (now enriched with keyword metadata)
    console.log(`[Pipeline] [${baseName}] Stage: Saving Transcript JSON...`);
    fs.writeFileSync(transcriptPath, JSON.stringify(transcriptionJSON, null, 2));
    console.log(`[Pipeline] [${baseName}] Stage: Transcripts saved`);

    // 5. Generate Advanced SubStation Alpha (.ass) style subtitles
    console.log(`[Pipeline] [${baseName}] Stage: Subtitle Generation Started`);
    const subtitleStart = Date.now();
    await generateSubtitleFromTranscript(transcriptPath, subtitlePath, { styles: req.body });
    // Only written when Style & Colors > Shadow Mode is 'unified' — a
    // separate silhouette track burnSubtitles composites as one blurred/
    // offset layer beneath the real captions (see ffmpeg.js).
    const shadowSubtitlePath = path.join(subtitlesDir, `${baseName}.shadow.ass`);
    await generateUnifiedShadowSubtitle(transcriptPath, shadowSubtitlePath, { styles: req.body });
    console.log(`[Pipeline] [${baseName}] Stage: Subtitle Generation Completed (Duration: ${Date.now() - subtitleStart}ms)`);

    // 6. NO RENDER DURING IMPORT. This used to burn the captions into a full
    // render here, before the editor could open — 13 of the 14 minutes a
    // 3.5-minute 4K iPhone clip took to import — and nothing used the result:
    // the editor draws captions live over the video, and Download always
    // renders the CURRENT edits fresh (/regenerate) before serving a file. A
    // render whose output was always thrown away is pure waiting, so it goes.
    activeProc = null;

    // Clean up large intermediate temporary files - only WAV audio (video is retained for re-rendering)
    if (process.env.KEEP_TEMP_FILES !== 'true') {
      try {
        if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
        console.log(`[Pipeline] [${baseName}] Cleaned up temporary audio file: ${audioFilename}`);
      } catch (err) {
        console.error(`[Pipeline] [${baseName}] Failed to delete audio file:`, err.message);
      }
    }

    // Mark completion to prevent client connection close handler from wiping files
    isRequestFinished = true;

    // Return localized relative paths for convenience
    const backendRoot = path.join(__dirname, '..');
    const relativeVideoPath = path.relative(backendRoot, videoPath);
    const relativeAudioPath = path.relative(backendRoot, audioPath);
    const relativeTranscriptPath = path.relative(backendRoot, transcriptPath);
    const relativeSubtitlePath = path.relative(backendRoot, subtitlePath);

    // Generate phrases from words for single source of truth captioning
    const phrases = groupWordsToPhrases(transcriptionJSON);

    const responsePayload = {
      success: true,
      message: 'Video processed, transcribing completed, subtitles compiled and burned successfully.',
      baseName,
      videoPath: relativeVideoPath.replace(/\\/g, '/'),
      audioPath: relativeAudioPath.replace(/\\/g, '/'),
      transcriptPath: relativeTranscriptPath.replace(/\\/g, '/'),
      subtitlePath: relativeSubtitlePath.replace(/\\/g, '/'),
      // Nothing is rendered during import (see step 6) — Download renders fresh.
      renderedVideoPath: null,
      // The editing proxy, if this video needs one — the editor polls for it.
      proxy: proxyStatusPayload(baseName),
      transcription: transcriptionJSON,
      words,
      phrases,
      // What the speech is DOING, as semantic moments with timestamps already
      // resolved from the word timings above (see analyzeTranscript). The
      // editor — not the model — decides which sound, if any, each of these
      // produces; see shared/soundProfiles.js.
      contentEvents,
      analysisError,
      // Moments a supporting image would help. Surfaced as empty slots for the
      // user to fill; nothing is ever placed into one automatically.
      visualSuggestions,
      // The render-outcome keys (renderedWithEffects, textElementsRendered,
      // graphicsFailureReason) are reported by /regenerate, which is where a
      // render now happens.
    };

    console.log(`[Pipeline] [${baseName}] Returning response payload keys:`, Object.keys(responsePayload));
    return res.status(200).json(responsePayload);

  } catch (error) {
    isRequestFinished = true;
    console.error(`[Pipeline] [${baseName}] Step Failure: Execution error in pipeline: ${error.message}`);
    
    // Immediate cleanup on error path
    cleanupJobAssets(baseName);
    next(error);
  } finally {
    activeJobIds.delete(baseName);
  }
}

/**
 * Receives one imported audio file (music, ambience, voiceover) and returns
 * the `assetId` the export pipeline will later resolve to a real path.
 *
 * WHY AN UPLOAD IS REQUIRED AT ALL. The preview decodes the file locally from
 * a blob URL and would work perfectly without ever contacting the server —
 * which is precisely the trap: the export runs server-side and cannot read a
 * blob URL, so a track that was never uploaded would sound correct in the
 * editor and be silently missing from the downloaded MP4. The client treats a
 * failure here as "the import failed" and creates no clip at all, rather than
 * leaving one that can only ever be heard in the preview.
 *
 * The duration is probed with the same FFmpeg banner read used for video, so
 * a browser that can't decode the format (FFmpeg's format support is much
 * broader than the Web Audio API's) still gets a usable clip length.
 */
export async function uploadAudioAsset(req, res) {
  const audioFile = req.file;

  if (!audioFile) {
    return res.status(400).json({
      success: false,
      message: 'No audio file provided or file rejected by validations.'
    });
  }

  let duration = null;
  try {
    ({ duration } = await getAudioInfo(audioFile.path));
  } catch (err) {
    // Not fatal: the client reads the decoded buffer's own duration too, and
    // an untrimmed clip exports correctly without a declared length.
    console.warn(`[AudioUpload] Could not probe duration for ${audioFile.filename}: ${err.message}`);
  }

  console.log(`[AudioUpload] Stored "${audioFile.originalname}" as ${audioFile.filename} (${(audioFile.size / 1024 / 1024).toFixed(2)} MB${duration ? `, ${duration.toFixed(2)}s` : ''}).`);

  return res.status(200).json({
    success: true,
    assetId: audioFile.filename,
    name: audioFile.originalname,
    duration
  });
}

/**
 * Re-runs the transcript content analysis on demand, without re-transcribing
 * or re-rendering.
 *
 * This is the SAME single analysis pass the upload pipeline runs (same
 * service, same prompt) — it exists because the user needs a way to ask for
 * automatic sound effects on a project where the analysis hadn't run, or
 * hadn't succeeded, without re-uploading the video. Keyword tags come back
 * too; the caller decides whether to use them.
 */
export async function analyzeContent(req, res) {
  const { words } = req.body;

  if (!Array.isArray(words) || words.length === 0) {
    return res.status(400).json({ success: false, message: 'words array is required and must not be empty.' });
  }

  const analysis = await analyzeTranscript(words);
  return res.status(200).json({
    success: true,
    words: analysis.words,
    contentEvents: analysis.contentEvents,
    visualSuggestions: analysis.visualSuggestions,
    analysisError: analysis.analysisError || null
  });
}

/**
 * Endpoint to explicitly trigger cleanup of the active workspace job.
 */
export async function workspaceCleanup(req, res) {
  const { baseName } = req.body;

  if (!isValidJobId(baseName)) {
    return res.status(400).json({ success: false, message: 'A valid job ID is required.' });
  }

  if (activeJobIds.has(baseName)) {
    return res.status(409).json({ success: false, message: 'The job is still processing and cannot be cleaned up.' });
  }

  cleanupJobAssets(baseName);
  return res.status(200).json({ success: true, message: 'Workspace cleaned up successfully.' });
}

/**
 * Handles transcript re-generation requests.
 * Accepts edited words array and style parameters, regenerates ASS subtitles,
 * and re-burns them into the original uploaded video without re-transcribing.
 */
export async function regenerateCaptions(req, res, next) {
  const { baseName, words, styles } = req.body;
  // The app's id for following this export's progress (exportProgress.js).
  const progressId = isValidProgressId(req.body.progressId) ? req.body.progressId : null;
  if (!progressId) return regenerateCaptionsWithProgress(req, res, next, null);
  await runWithProgress(progressId, () => regenerateCaptionsWithProgress(req, res, next, progressId));
  // Refused before it began (a bad request, the job already running): the
  // stream still ends, with the outcome. A no-op once the export reported it.
  finishProgress(progressId, { ok: res.statusCode < 400, error: 'The export could not start.' });
}

async function regenerateCaptionsWithProgress(req, res, next, progressId) {
  const { baseName, words, styles } = req.body;
  // 'hd' = 1080p (fast, what TikTok/Reels play), anything else = the original's own size.
  const exportSize = req.body.exportSize === 'hd' ? 'hd' : 'original';

  if (!baseName) {
    return res.status(400).json({ success: false, message: 'baseName is required.' });
  }

  if (!isValidJobId(baseName)) {
    return res.status(400).json({ success: false, message: 'baseName must be a valid job ID.' });
  }

  // An empty transcript is allowed when there is text to draw: a video with no
  // speech can still carry cinematic text and overlays (see graphicsExport.js).
  const hasTextElements = normalizeTextElementList(styles?.textElements).some(isTextElementRenderable)
    || normalizeImageLayerList(styles?.imageLayers).some((img) => img.enabled !== false)
    || normalizeShapeLayerList(styles?.shapeLayers).some((s) => s.enabled !== false)
    // ...or a graphic (V2.9.29).
    || normalizeGraphicLayerList(styles?.graphicLayers).some((g) => g.enabled !== false)
    // ...or a motion scene (V2.10).
    || normalizeMotionLayerList(styles?.motionLayers).some((m) => m.enabled !== false)
    // ...or object-aware effects (shared/objects/effects.js).
    || normalizeObjectEffectList(styles?.objectEffects).some((e) => e.enabled !== false)
    // ...or a reshaped canvas / decorated video (shared/composition.js).
    || compositionNeedsRender(styles);
  if (!words || !Array.isArray(words) || (words.length === 0 && !hasTextElements)) {
    return res.status(400).json({ success: false, message: 'words array is required and must not be empty.' });
  }

  const transcriptPath = path.join(transcriptsDir, `${baseName}.json`);
  const subtitlePath = path.join(subtitlesDir, `${baseName}.ass`);
  const renderedVideoPath = path.join(outputDir, `${baseName}_captioned.mp4`);

  // We need the original uploaded video to re-burn subtitles.
  // Check if it still exists in uploads, otherwise check if it was already cleaned up
  const uploadsDir = path.join(__dirname, '../uploads');
  let videoPath = path.join(uploadsDir, `${baseName}.mp4`);

  // If the original upload was cleaned, we cannot re-render
  if (!fs.existsSync(videoPath)) {
    // Try to find it with other extensions
    const extensions = ['.mov', '.webm'];
    let found = false;
    for (const ext of extensions) {
      const altPath = path.join(uploadsDir, `${baseName}${ext}`);
      if (fs.existsSync(altPath)) {
        videoPath = altPath;
        found = true;
        break;
      }
    }
    if (!found) {
      return res.status(400).json({
        success: false,
        message: 'Original video file not found. Please re-upload the video first.'
      });
    }
  }

  if (activeJobIds.has(baseName)) {
    return res.status(409).json({ success: false, message: 'This job is already being processed.' });
  }
  activeJobIds.add(baseName);

  console.log(`[Regenerate] Starting caption regeneration for job: ${baseName}`);

  let activeProc = null;
  let isRequestFinished = false;

  req.on('aborted', () => {
    if (!isRequestFinished) {
      console.log(`[Regenerate] [${baseName}] Client aborted regeneration request.`);
      if (progressId) cancelProgress(progressId);
      if (activeProc) {
        try { activeProc.kill('SIGKILL'); } catch (e) {}
      }
    }
  });
  const progressJob = currentProgressJob();
  const trackSpawn = (proc) => { activeProc = proc; trackFfmpeg(proc, null, 'encode', progressJob); };
  // Each render step below swallows its own failure to try the next one; a
  // cancel must stop them all instead.
  const stopIfCancelled = () => { if (progressJob?.cancelled) throw new ExportCancelled(); };

  try {
    // 1. Save the edited words back to the transcript file for persistence.
    // The content analysis (semantic events / visual suggestions) stored by
    // the original upload is carried across rather than overwritten — it
    // describes the same speech, it cost a model call to produce, and
    // re-rendering with a different font has no bearing on it.
    let previousAnalysis = {};
    try {
      const previous = JSON.parse(fs.readFileSync(transcriptPath, 'utf8'));
      if (previous.contentEvents) previousAnalysis.contentEvents = previous.contentEvents;
      if (previous.visualSuggestions) previousAnalysis.visualSuggestions = previous.visualSuggestions;
    } catch {
      // No prior transcript (or unreadable) — nothing to carry over.
    }
    const editedTranscript = { words, ...previousAnalysis };
    fs.writeFileSync(transcriptPath, JSON.stringify(editedTranscript, null, 2));
    console.log(`[Regenerate] [${baseName}] Updated transcript JSON with ${words.length} edited words.`);

    // 2. Regenerate ASS subtitles from edited words with style parameters
    console.log(`[Regenerate] [${baseName}] Stage: Subtitle Regeneration Started`);
    const subtitleStart = Date.now();
    await generateSubtitleFromTranscript(transcriptPath, subtitlePath, { words, styles });
    const shadowSubtitlePath = path.join(subtitlesDir, `${baseName}.shadow.ass`);
    await generateUnifiedShadowSubtitle(transcriptPath, shadowSubtitlePath, { words, styles });
    console.log(`[Regenerate] [${baseName}] Stage: Subtitle Regeneration Completed (Duration: ${Date.now() - subtitleStart}ms)`);

    // 3. Re-render into the original video. Same graphics-first, ASS-fallback
    // policy as the initial upload pipeline (see uploadAndExtractAudio).
    console.log(`[Regenerate] [${baseName}] Stage: Video Re-Rendering Started`);
    const renderStart = Date.now();
    const resolvedStyle = resolveASSStyle(styles || {});
    // From the background render's chunks when it can (renderCache.js) —
    // most of the work is usually done already — else in one pass, as before.
    let usedGraphicsRenderer = false;
    let editedFallback = null;
    try {
      usedGraphicsRenderer = await renderFromChunks(baseName, {
        videoPath, words, styles, exportSize: await effectiveExportSize(videoPath, exportSize), dir: renderCacheDirFor(outputDir, baseName), outputPath: renderedVideoPath
      });
    } catch (err) {
      stopIfCancelled();
      console.warn(`[Regenerate] [${baseName}] Rendering from the background chunks failed, rendering in one pass: ${err.message}`);
    }
    stopIfCancelled();
    if (!usedGraphicsRenderer) {
      usedGraphicsRenderer = await tryRenderCaptionsWithGraphics(
        videoPath, words, styles, renderedVideoPath, graphicsFramesDirFor(outputDir, baseName), { exportSize }
      );
    }
    stopIfCancelled();
    if (!usedGraphicsRenderer) {
      if (resolvedStyle.textBlendMode && resolvedStyle.textBlendMode !== 'normal') {
        console.warn(`[Regenerate] [${baseName}] Text Blend Mode '${resolvedStyle.textBlendMode}' requested but falling back to the ASS/libass pipeline, which does not support it — captions will render opaque.`);
      }
      // An EDITED video (V2.5.0, editedFallback.js): the burn runs on the edited
      // video, with the captions laid onto its timeline. Without
      // this the fallback, which knows nothing of cuts, burned the original.
      editedFallback = await prepareEditedFallback(videoPath, words, styles, graphicsFramesDirFor(outputDir, baseName) + '-edited', { onSpawn: trackSpawn });
      let burnSource = videoPath;
      let burnAss = subtitlePath;
      let burnShadow = shadowSubtitlePath;
      if (editedFallback) {
        burnSource = editedFallback.videoPath;
        burnAss = path.join(subtitlesDir, `${baseName}.edited.ass`);
        burnShadow = path.join(subtitlesDir, `${baseName}.edited.shadow.ass`);
        await generateSubtitleFromTranscript(transcriptPath, burnAss, { words, phrases: editedFallback.phrases, styles });
        await generateUnifiedShadowSubtitle(transcriptPath, burnShadow, { words, phrases: editedFallback.phrases, styles });
      }
      await burnSubtitles(burnSource, burnAss, renderedVideoPath, {
        onSpawn: trackSpawn,
        shadowAssPath: resolvedStyle.shadowMode === 'unified' && fs.existsSync(burnShadow) ? burnShadow : null,
        unifiedShadow: resolvedStyle.unifiedShadow,
        // See the matching call in uploadAndExtractAudio: the audio timeline
        // is mixed on the fallback path too, so a fallback can't silently
        // strip the sound effects out of the export.
        ...(await resolveFallbackAudioOptions(burnSource, styles))
      });
    }
    const textElementsRendered = usedGraphicsRenderer
      || await addTextElementsToFallbackRender(renderedVideoPath, styles, graphicsFramesDirFor(outputDir, baseName) + '-text', 'Regenerate] [' + baseName,
        editedFallback ? { segments: editedFallback.segments, sourceDuration: editedFallback.sourceDuration } : null);
    if (editedFallback) fs.rm(path.dirname(editedFallback.videoPath), { recursive: true, force: true }, () => {});
    console.log(`[Regenerate] [${baseName}] Stage: Video Re-Rendering Completed (${usedGraphicsRenderer ? 'graphics' : 'ass'} pipeline, Duration: ${Date.now() - renderStart}ms)`);
    activeProc = null;

    isRequestFinished = true;

    const backendRoot = path.join(__dirname, '..');
    const relativeRenderedVideoPath = `/${path.relative(backendRoot, renderedVideoPath).replace(/\\/g, '/')}`;

    // Generate updated phrases for the frontend single source of truth preview
    const phrases = groupWordsToPhrases(editedTranscript);

    const responsePayload = {
      success: true,
      message: 'Captions regenerated and video re-rendered successfully.',
      renderedVideoPath: relativeRenderedVideoPath,
      phrases,
      // See the matching field on the initial-upload response above —
      // false means caption transform keyframes/blend mode were silently
      // dropped this render (ASS fallback).
      renderedWithEffects: usedGraphicsRenderer,
      // Whether text overlays / cinematic interludes are in the file — true on
      // the graphics path, and on the fallback once they were composited on.
      textElementsRendered,
      // When the graphics renderer bailed, WHY — see graphicsExport.js's
      // recordFailure: the real cause used to reach the server console only.
      graphicsFailureReason: usedGraphicsRenderer ? null : getLastGraphicsFailure()
    };

    console.log(`[Regenerate] [${baseName}] Returning response payload keys:`, Object.keys(responsePayload));
    if (progressId) finishProgress(progressId, { ok: true });
    return res.status(200).json(responsePayload);

  } catch (error) {
    isRequestFinished = true;
    if (error instanceof ExportCancelled || progressJob?.cancelled) {
      console.log(`[Regenerate] [${baseName}] Cancelled.`);
      if (progressId) finishProgress(progressId, { ok: false, error: 'cancelled' });
      if (!res.headersSent) return res.status(499).json({ success: false, cancelled: true, message: 'The export was cancelled.' });
      return undefined;
    }
    console.error(`[Regenerate] [${baseName}] Error: ${error.message}`);
    if (progressId) finishProgress(progressId, { ok: false, error: 'The export failed on the server.' });
    next(error);
  } finally {
    activeJobIds.delete(baseName);
  }
}

// --- Reopening a saved project ---------------------------------------------
//
// The editor now keeps a project across a reload (src/js/projectPersistence.js)
// — including the original video and imported audio, as files in the browser.
// The server does NOT keep them: uploads are purged after 30 minutes, audio
// assets after 24 hours (utils/cleanup.js). So a project reopened later would
// fail to render. These three endpoints let the client ask what is missing and
// put it back under its ORIGINAL name, so nothing in the project has to change
// and no second transcription is ever needed.

const restoreUploadsDir = path.join(__dirname, '../uploads');
const VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm'];
const AUDIO_ASSET_ID = /^[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,5}$/;

function findUploadedVideo(baseName) {
  for (const ext of VIDEO_EXTENSIONS) {
    const p = path.join(restoreUploadsDir, `${baseName}${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** POST /api/upload/session-status — { baseName, assetIds, imageAssetIds, clipAssetIds } → { videoPresent, missingAssets, missingImages, missingClips } */
export async function sessionStatus(req, res) {
  const { baseName, assetIds, imageAssetIds, clipAssetIds } = req.body || {};
  const { IMAGE_ASSET_ID, resolveImageAssetPath } = await import('../utils/imageAssets.js');
  const { CLIP_ASSET_ID, resolveClipAssetPath } = await import('../utils/clipAssets.js');
  const imageIds = Array.isArray(imageAssetIds) ? imageAssetIds.filter((id) => typeof id === 'string' && IMAGE_ASSET_ID.test(id)) : [];
  const clipIds = Array.isArray(clipAssetIds) ? clipAssetIds.filter((id) => typeof id === 'string' && CLIP_ASSET_ID.test(id)) : [];
  // A project's pictures can be asked about on their own (the demo video
  // has no job of its own, but pictures placed on it do need restoring).
  const hasJob = isValidJobId(baseName);
  if (!hasJob && !imageIds.length && !clipIds.length) return res.status(400).json({ success: false, message: 'baseName must be a valid job ID.' });
  const ids = hasJob && Array.isArray(assetIds) ? assetIds.filter((id) => typeof id === 'string' && AUDIO_ASSET_ID.test(id)) : [];
  const { AUDIO_UPLOADS_DIR } = await import('../utils/audioMixFilter.js');
  const missingAssets = ids.filter((id) => !fs.existsSync(path.join(AUDIO_UPLOADS_DIR, id)));
  const missingImages = imageIds.filter((id) => !resolveImageAssetPath(id));
  const missingClips = clipIds.filter((id) => !resolveClipAssetPath(id));
  return res.json({ success: true, videoPresent: hasJob ? !!findUploadedVideo(baseName) : null, missingAssets, missingImages, missingClips });
}

/** POST /api/upload/restore-video — multipart { baseName, video } → stores it as <baseName><ext> if missing. */
export async function restoreVideo(req, res) {
  const baseName = req.body?.baseName;
  const file = req.file;
  const discard = () => { try { if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path); } catch { /* best effort */ } };
  if (!file) return res.status(400).json({ success: false, message: 'video file is required.' });
  if (!isValidJobId(baseName)) { discard(); return res.status(400).json({ success: false, message: 'baseName must be a valid job ID.' }); }
  const existing = findUploadedVideo(baseName);
  if (existing) {
    // Already there (another tab restored it first): keep it, and refresh
    // its age so the cleanup daemon doesn't take it mid-edit.
    discard();
    const now = new Date();
    try { fs.utimesSync(existing, now, now); } catch { /* best effort */ }
    return res.json({ success: true, restored: false });
  }
  const ext = VIDEO_EXTENSIONS.includes(path.extname(file.originalname).toLowerCase()) ? path.extname(file.originalname).toLowerCase() : '.mp4';
  fs.renameSync(file.path, path.join(restoreUploadsDir, `${baseName}${ext}`));
  console.log(`[Restore] [${baseName}] Original video restored from the client's saved copy.`);
  return res.json({ success: true, restored: true });
}

/** POST /api/upload/restore-audio — multipart { assetId, audio } → stores it under that exact assetId if missing. */
export async function restoreAudio(req, res) {
  const assetId = req.body?.assetId;
  const file = req.file;
  const discard = () => { try { if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path); } catch { /* best effort */ } };
  if (!file) return res.status(400).json({ success: false, message: 'audio file is required.' });
  if (typeof assetId !== 'string' || !AUDIO_ASSET_ID.test(assetId)) { discard(); return res.status(400).json({ success: false, message: 'assetId is invalid.' }); }
  const { AUDIO_UPLOADS_DIR } = await import('../utils/audioMixFilter.js');
  const target = path.join(AUDIO_UPLOADS_DIR, assetId);
  if (path.dirname(path.resolve(target)) !== path.resolve(AUDIO_UPLOADS_DIR)) { discard(); return res.status(400).json({ success: false, message: 'assetId is invalid.' }); }
  if (fs.existsSync(target)) { discard(); return res.json({ success: true, restored: false }); }
  fs.renameSync(file.path, target);
  console.log(`[Restore] Audio asset ${assetId} restored from the client's saved copy.`);
  return res.json({ success: true, restored: true });
}

/**
 * POST /api/upload/image — one picture for the Images lane. Returns the
 * assetId the exporter resolves it by (backend/utils/imageAssets.js), its
 * natural size, whether the stored picture was converted from the file sent
 * (the client then draws the server's copy — GET /api/upload/image/:assetId),
 * and a moving picture's frames and timing (backend/utils/imageNormalize.js).
 * Crop, size, corners and the rest are properties of the layer, applied
 * when it is drawn.
 */
export async function uploadImageAsset(req, res) {
  const file = req.file;
  if (!file) return res.status(400).json({ success: false, message: 'No picture was received. Choose a picture and try again.' });
  const { normalizeUploadedImage, ImageReadError } = await import('../utils/imageNormalize.js');
  try {
    const stored = await normalizeUploadedImage(file.path);
    const what = stored.animation ? `moving ${stored.format}, ${stored.animation.frameCount} frames` : stored.converted ? `converted from ${stored.format}` : stored.format;
    console.log(`[ImageUpload] Stored "${file.originalname}" as ${stored.assetId} (${what}, ${(file.size / 1024).toFixed(0)} KB).`);
    return res.status(200).json({ success: true, name: file.originalname, ...stored });
  } catch (err) {
    if (err instanceof ImageReadError) return res.status(err.status).json({ success: false, message: err.message });
    console.error('[ImageUpload] Storing the picture failed:', err);
    return res.status(500).json({ success: false, message: 'The picture could not be added just now. Please try again.' });
  }
}

/** GET /api/upload/image/:assetId — a stored picture, for the client to draw when it was converted on upload. */
export async function serveImageAsset(req, res) {
  const { resolveImageAssetPath } = await import('../utils/imageAssets.js');
  const file = resolveImageAssetPath(req.params.assetId);
  if (!file) return res.status(404).json({ success: false, message: 'That picture is no longer on the server.' });
  return res.sendFile(file, { maxAge: '1d' });
}

/** POST /api/upload/restore-image — multipart { assetId, image } → stores it under that exact assetId if missing. */
export async function restoreImage(req, res) {
  const assetId = req.body?.assetId;
  const file = req.file;
  const discard = () => { try { if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path); } catch { /* best effort */ } };
  if (!file) return res.status(400).json({ success: false, message: 'image file is required.' });
  const { IMAGE_ASSET_ID, IMAGE_UPLOADS_DIR, resolveImageAssetPath } = await import('../utils/imageAssets.js');
  if (typeof assetId !== 'string' || !IMAGE_ASSET_ID.test(assetId)) { discard(); return res.status(400).json({ success: false, message: 'assetId is invalid.' }); }
  if (resolveImageAssetPath(assetId)) { discard(); return res.json({ success: true, restored: false }); }
  const target = path.join(IMAGE_UPLOADS_DIR, assetId);
  if (path.dirname(path.resolve(target)) !== path.resolve(IMAGE_UPLOADS_DIR)) { discard(); return res.status(400).json({ success: false, message: 'assetId is invalid.' }); }
  fs.renameSync(file.path, target);
  console.log(`[Restore] Image asset ${assetId} restored from the client's saved copy.`);
  return res.json({ success: true, restored: true });
}

/** The proxy's state, as the editor sees it — the file's URL only once it is there. */
function proxyStatusPayload(baseName) {
  let job = getProxyJob(baseName);
  if (!job) {
    // The job list lives in memory, so a server restart forgets it — but not
    // the work. A proxy already on disk is simply ready; an upload still on
    // disk gets its proxy started again. Without this, refreshing the editor
    // after a restart would wait for a proxy forever.
    const proxyFile = path.join(outputDir, `${baseName}_proxy.mp4`);
    if (fs.existsSync(proxyFile)) return { status: 'ready', url: `/output/${baseName}_proxy.mp4` };
    const uploadsDir = path.join(__dirname, '../uploads');
    const original = ['.mp4', '.mov', '.webm'].map((ext) => path.join(uploadsDir, baseName + ext)).find((f) => fs.existsSync(f));
    if (!original) return { status: 'unavailable' };
    job = startProxyJob(baseName, original, proxyFile);
  }
  return {
    status: job.status,
    ...(job.status === 'ready' ? { url: `/output/${baseName}_proxy.mp4` } : {}),
    ...(job.status === 'failed' ? { error: job.error } : {})
  };
}

/**
 * GET /api/upload/info/:baseName — the ORIGINAL video's size (as displayed,
 * rotation applied) and length, measured from the uploaded file itself. The
 * editor asks before an export: whether there is a 1080p/original choice to
 * make at all, and how big each file will be. It cannot tell from its own
 * preview — that is often the 1080p proxy, under a blob: address once the
 * project has been reopened.
 */
export async function videoInfo(req, res) {
  const { baseName } = req.params;
  if (!isValidJobId(baseName)) {
    return res.status(400).json({ success: false, message: 'Not a valid job ID.' });
  }
  const uploadsDir = path.join(__dirname, '../uploads');
  const original = ['.mp4', '.mov', '.webm'].map((ext) => path.join(uploadsDir, baseName + ext)).find((f) => fs.existsSync(f));
  if (!original) return res.status(404).json({ success: false, message: 'The original video is not on the server right now.' });
  try {
    const info = await probeVideo(original);
    const sideways = info.rotation === 90 || info.rotation === 270;
    return res.status(200).json({
      success: true,
      width: sideways ? info.height : info.width,
      height: sideways ? info.width : info.height,
      duration: info.duration,
      // How far the background render has got (null before it starts).
      prerender: prerenderStatus(baseName)
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'The video could not be read.' });
  }
}

/**
 * GET /api/upload/energy/:baseName — the recording's loudness, 20 ms at a
 * time (backend/utils/audioEnergy.js), for silence detection
 * (shared/silence.js), which runs in the editor so its settings answer
 * instantly. Measured from the original upload once, then cached.
 */
export async function audioEnergy(req, res) {
  const { baseName } = req.params;
  if (!isValidJobId(baseName)) {
    return res.status(400).json({ success: false, message: 'Not a valid job ID.' });
  }
  const uploadsDir = path.join(__dirname, '../uploads');
  const original = ['.mp4', '.mov', '.webm'].map((ext) => path.join(uploadsDir, baseName + ext)).find((f) => fs.existsSync(f));
  if (!original) return res.status(404).json({ success: false, message: 'The original video is not on the server right now.' });
  try {
    const energy = await cachedEnergy(original, path.join(outputDir, `${baseName}_energy.json`));
    return res.status(200).json({ success: true, ...energy });
  } catch (err) {
    console.error(`[Energy] [${baseName}] ${err.message}`);
    return res.status(500).json({ success: false, message: 'The sound of this video could not be read.' });
  }
}

/**
 * The export size that actually differs: 'hd' of a video that is already
 * 1080p or smaller is the original — and must be named so, or the background
 * render (rendered as one) and the export (asked as the other) would never
 * match. The original's size is probed once per file.
 */
const longSides = new Map();
async function effectiveExportSize(videoPath, exportSize) {
  if (exportSize !== 'hd') return 'original';
  let long = longSides.get(videoPath);
  if (long === undefined) {
    try { const info = await probeVideo(videoPath); long = Math.max(info.width, info.height); } catch { long = Infinity; }
    longSides.set(videoPath, long);
  }
  return long > PROXY_LONG_SIDE ? 'hd' : 'original';
}

/**
 * POST /api/upload/prerender — { baseName, words, styles, exportSize }: the
 * project as it stands, sent by the editor when the edits settle. The export
 * is rendered from it in the background (renderCache.js); this returns at once.
 */
export async function prerender(req, res) {
  const { baseName, words, styles } = req.body || {};
  const exportSize = req.body?.exportSize === 'hd' ? 'hd' : 'original';
  if (!isValidJobId(baseName)) return res.status(400).json({ success: false, message: 'Not a valid job ID.' });
  if (!Array.isArray(words) || !styles || typeof styles !== 'object') return res.status(400).json({ success: false, message: 'words and styles are required.' });
  // An export is running for this job: it has the project already.
  if (activeJobIds.has(baseName)) return res.status(202).json({ success: true, status: prerenderStatus(baseName) });
  const videoPath = findUploadedVideo(baseName);
  if (!videoPath) return res.status(404).json({ success: false, message: 'The original video is not on the server right now.' });
  const size = await effectiveExportSize(videoPath, exportSize);
  // Still being edited: keep the original past the 30-minute sweep (cleanup.js),
  // which goes by the file's age — the background render and the export need it.
  try { const now = new Date(); fs.utimesSync(videoPath, now, now); } catch { /* best effort */ }
  requestPrerender(baseName, { videoPath, words, styles, exportSize: size, dir: renderCacheDirFor(outputDir, baseName) });
  return res.status(202).json({ success: true, status: prerenderStatus(baseName) });
}

/** GET /api/upload/proxy/:baseName — polled by the editor until the proxy is ready. */
export function proxyStatus(req, res) {
  const { baseName } = req.params;
  if (!isValidJobId(baseName)) {
    return res.status(400).json({ success: false, message: 'Not a valid job ID.' });
  }
  return res.status(200).json({ success: true, ...proxyStatusPayload(baseName) });
}

/**
 * POST /api/upload/clip — one video clip for a scene's background (b-roll,
 * shared/scene.js), re-encoded by utils/clipAssets.js. Returns
 * { assetId, width, height, duration, trimmed, name }.
 */
export async function uploadClipAsset(req, res) {
  const file = req.file;
  if (!file) return res.status(400).json({ success: false, message: 'No clip was received. Choose a video clip and try again.' });
  const { normalizeUploadedClip, ClipReadError } = await import('../utils/clipAssets.js');
  try {
    const stored = await normalizeUploadedClip(file.path);
    console.log(`[ClipUpload] Stored "${file.originalname}" as ${stored.assetId} (${stored.width}x${stored.height}, ${stored.duration?.toFixed(1)}s${stored.trimmed ? ', trimmed' : ''}).`);
    return res.status(200).json({ success: true, name: file.originalname, ...stored });
  } catch (err) {
    if (err instanceof ClipReadError) return res.status(err.status).json({ success: false, message: err.message });
    console.error('[ClipUpload] Storing the clip failed:', err);
    return res.status(500).json({ success: false, message: 'The clip could not be added just now. Please try again.' });
  }
}

/** GET /api/upload/clip/:assetId — a stored clip, for the editor to play. */
export async function serveClipAsset(req, res) {
  const { resolveClipAssetPath } = await import('../utils/clipAssets.js');
  const file = resolveClipAssetPath(req.params.assetId);
  if (!file) return res.status(404).json({ success: false, message: 'That clip is no longer on the server.' });
  return res.sendFile(file, { maxAge: '1d' });
}

/** POST /api/upload/restore-clip — multipart { assetId, clip } → stores the device's saved copy under that exact id if missing. */
export async function restoreClip(req, res) {
  const assetId = req.body?.assetId;
  const file = req.file;
  const discard = () => { try { if (file && fs.existsSync(file.path)) fs.unlinkSync(file.path); } catch { /* best effort */ } };
  if (!file) return res.status(400).json({ success: false, message: 'clip file is required.' });
  const { CLIP_ASSET_ID, CLIP_UPLOADS_DIR, resolveClipAssetPath } = await import('../utils/clipAssets.js');
  if (typeof assetId !== 'string' || !CLIP_ASSET_ID.test(assetId)) { discard(); return res.status(400).json({ success: false, message: 'assetId is invalid.' }); }
  if (resolveClipAssetPath(assetId)) { discard(); return res.json({ success: true, restored: false }); }
  const target = path.join(CLIP_UPLOADS_DIR, assetId);
  if (path.dirname(path.resolve(target)) !== path.resolve(CLIP_UPLOADS_DIR)) { discard(); return res.status(400).json({ success: false, message: 'assetId is invalid.' }); }
  // The saved copy is the server's own re-encoded file, so it goes back as it is.
  fs.renameSync(file.path, target);
  console.log(`[Restore] Clip ${assetId} restored from the client's saved copy.`);
  return res.json({ success: true, restored: true });
}
