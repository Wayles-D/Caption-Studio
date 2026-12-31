import express, { Router } from 'express';
import path from 'path';
import { uploadVideo, uploadAudio, uploadImage, uploadClip } from '../utils/multerConfig.js';
import { analyzeLists } from '../services/listAnalysisService.js';
import { uploadAndExtractAudio, transcribeVideo, workspaceCleanup, regenerateCaptions, uploadAudioAsset, analyzeContent, sessionStatus, restoreVideo, restoreAudio, uploadImageAsset, serveImageAsset, restoreImage, uploadClipAsset, serveClipAsset, restoreClip, proxyStatus, videoInfo, prerender, coverPicture, audioEnergy, cutJoins, analysisSound } from '../controllers/uploadController.js';
import { storeSolid, hasSolid } from '../utils/solidFrames.js';
import { blankCanvas } from '../utils/blankCanvas.js';
import { streamProgress, cancelExport } from '../utils/exportProgress.js';

import { startJoin, joinStatus, stopJoin, joinedFile } from '../controllers/joinController.js';
import { MAX_JOINED_VIDEOS } from '../../shared/uploadLimits.js';
import { videoVoice, trackVoice, syncMic, voiceSound } from '../controllers/voiceController.js';

const router = Router();

// The voice (V2.9.128): cleaned and brought close, and a separate mic
// recording lined up with the video (controllers/voiceController.js).
router.post('/voice', videoVoice);
router.post('/voice/track', trackVoice);
router.post('/voice/sync', syncMic);
router.get('/voice/sound/:name', voiceSound);

// Several videos into one (V2.9.139, controllers/joinController.js).
router.post('/join', uploadVideo.array('videos', MAX_JOINED_VIDEOS), startJoin);
router.get('/join/:baseName', joinStatus);
router.post('/join/:baseName/stop', stopJoin);
router.get('/join/:baseName/file', joinedFile);

/**
 * @route   POST /api/upload
 * @desc    Upload video file (MP4, MOV, WebM; max 1.5GB — shared/uploadLimits.js) and extract its audio to WAV
 * @access  Public
 */
router.post(
  '/',
  // Middleware 1: Log upload starts
  (req, res, next) => {
    req.uploadStartTime = Date.now();
    console.log(`[Pipeline] Stage: Video Upload Started...`);
    next();
  },
  // Multer middleware handles file upload, validation, and naming
  uploadVideo.single('video'),
  // Middleware 2: Log upload finishes
  (req, res, next) => {
    if (req.file) {
      const duration = Date.now() - req.uploadStartTime;
      console.log(`[Pipeline] [${path.parse(req.file.filename).name}] Stage: Video Upload Completed (Duration: ${duration}ms, Size: ${(req.file.size / 1024 / 1024).toFixed(2)} MB)`);
    }
    next();
  },
  // Controller handles the FFmpeg audio extraction and cleanup
  uploadAndExtractAudio
);

/**
 * @route   POST /api/upload/cleanup
 * @desc    Explicitly purge the active workspace job files
 * @access  Public
 */
router.post('/cleanup', workspaceCleanup);

/**
 * @route   POST /api/upload/transcribe
 * @desc    Make captions for a video already imported: { baseName, styles } -> words, phrases, content events (V2.9.36)
 * @access  Public
 */
router.post('/transcribe', transcribeVideo);

/**
 * @route   POST /api/upload/lists
 * @desc    The AI's list pass (V2.8.6): spoken lists in a transcript — where
 *          each is announced, its count, and where each item starts, with a
 *          card title. Body: { words: [{ word, start, end }] }.
 * @access  Public
 */
router.post('/lists', async (req, res) => {
  const words = Array.isArray(req.body?.words) ? req.body.words.slice(0, 20000) : [];
  try {
    res.json({ success: true, lists: await analyzeLists(words) });
  } catch (err) {
    console.warn('[ListAnalysis]', err.message);
    res.status(err.code === 'not_configured' ? 503 : 502).json({ success: false, code: err.code || null, message: err.message });
  }
});

// The editing proxy's status (utils/proxyVideo.js) — polled by the editor after an upload.
router.get('/proxy/:baseName', proxyStatus);
// The original's size and length, for the export's 1080p/original choice.
router.get('/info/:baseName', videoInfo);
// The recording's loudness, for silence detection (V2.5.0).
router.get('/energy/:baseName', audioEnergy);
// Where cuts in talking fall so they do not show (V2.9.137, utils/joinFrames.js).
router.post('/joins/:baseName', cutJoins);
// The recording's sound on the file's own clock, for beats and sound motion (V2.9.79).
router.get('/sound/:baseName', analysisSound);
// The project as it stands, rendered in the background so Export only joins.
router.post('/prerender', prerender);
// One frame of the finished video, as a cover picture (V2.9.139).
router.post('/cover', coverPicture);

/**
 * @route   POST /api/upload/regenerate
 * @desc    Regenerate ASS subtitles from edited words/styles and re-burn into video
 * @access  Public
 */
router.post('/regenerate', regenerateCaptions);
// An export's live progress, and stopping it (V2.9.16, utils/exportProgress.js).
router.get('/progress/:id', streamProgress);
router.post('/cancel/:id', cancelExport);

/**
 * @route   POST /api/upload/session-status, /restore-video, /restore-audio
 * @desc    Reopening a saved project (src/js/projectPersistence.js): which of the
 *          project's server files were purged, and putting them back under
 *          their original names from the browser's saved copies.
 * @access  Public
 */
router.post('/session-status', sessionStatus);
router.post('/restore-video', uploadVideo.single('video'), restoreVideo);
router.post('/restore-audio', uploadAudio.single('audio'), restoreAudio);
router.post('/restore-image', uploadImage.single('image'), restoreImage);
router.post('/restore-clip', uploadClip.single('clip'), restoreClip);

/**
 * @route   POST /api/upload/image
 * @desc    Upload one picture (any image format — shared/imageFormats.js;
 *          max 40MB) for the timeline's Images lane and every other picture
 *          picker, returning the assetId the exporter resolves it by, its
 *          size, and a moving picture's frames (utils/imageNormalize.js).
 * @access  Public
 */
router.post('/image', uploadImage.single('image'), uploadImageAsset);

/**
 * @route   GET /api/upload/image/:assetId
 * @desc    A stored picture — what the editor draws when the server converted
 *          the file it sent, so preview and export draw the same pixels.
 * @access  Public
 */
router.get('/image/:assetId', serveImageAsset);

/**
 * @route   POST /api/upload/clip, GET /api/upload/clip/:assetId
 * @desc    A short video clip behind a scene (b-roll, shared/scene.js; max
 *          500MB, the first 60 s kept, muted), re-encoded so the editor and
 *          the exporter use the same frames (utils/clipAssets.js); and the
 *          stored clip, for the editor to play.
 * @access  Public
 */
router.post('/clip', uploadClip.single('clip'), uploadClipAsset);
router.get('/clip/:assetId', serveClipAsset);

/**
 * @route   POST /api/upload/solid, GET /api/upload/solid/:id
 * @desc    The pictures of the project's 3D things, drawn on the person's own
 *          device for the export (utils/solidFrames.js; max 120MB) → { id };
 *          and whether they are still here.
 * @access  Public
 */
router.post('/solid', express.raw({ type: 'application/octet-stream', limit: '120mb' }), async (req, res) => {
  try { res.status(200).json({ success: true, id: await storeSolid(req.body) }); } catch (err) {
    if (!err.status) console.error('[Solid]', err);
    res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'The 3D could not be stored on the server. Try again.' });
  }
});
router.get('/solid/:id', (req, res) => (hasSolid(req.params.id) ? res.status(200).json({ success: true }) : res.status(404).json({ success: false, message: 'Not on the server.' })));

/**
 * @route   POST /api/upload/audio
 * @desc    Upload one audio file (MP3/WAV/M4A/AAC/OGG/FLAC; max 100MB) for the
 *          timeline's Audio lane, returning the assetId the export pipeline
 *          resolves it by. Required for a track to reach the exported video at
 *          all — the preview can play a local blob URL, the server-side mix
 *          cannot (see the controller's own doc comment).
 * @access  Public
 */
router.post('/audio', uploadAudio.single('audio'), uploadAudioAsset);

/**
 * @route   POST /api/upload/analyze-content
 * @desc    Re-run the transcript content analysis (the SAME single pass the
 *          upload pipeline runs) on demand, returning keyword tags, semantic
 *          events and visual suggestions. Lets a user ask for automatic sound
 *          effects on a project where the analysis had not run or had failed,
 *          without re-uploading the video.
 * @access  Public
 */
router.post('/analyze-content', analyzeContent);

/**
 * @route   POST /api/upload/blank
 * @desc    An empty canvas to start on with no video of your own (V2.9.91): { width, height, seconds } -> a plain black MP4
 * @access  Public
 */
router.post('/blank', blankCanvas);

export default router;

