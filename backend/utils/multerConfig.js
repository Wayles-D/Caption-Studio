import multer from 'multer';
import { MAX_VIDEO_UPLOAD_BYTES, MAX_CLIP_UPLOAD_BYTES, clipUploadProblem } from '../../shared/uploadLimits.js';
import { looksLikeImageFile, MAX_IMAGE_UPLOAD_BYTES, NOT_A_PICTURE_MESSAGE } from '../../shared/imageFormats.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure the uploads directory exists
const uploadsDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Storage configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    // Generate a unique filename using uuid v4 and maintain the original extension
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueName = `${uuidv4()}${ext}`;
    cb(null, uniqueName);
  }
});

// File filter validation
const fileFilter = (req, file, cb) => {
  // Allowed extensions
  const allowedExtensions = ['.mp4', '.mov', '.webm'];
  // Allowed mimetypes
  const allowedMimeTypes = ['video/mp4', 'video/quicktime', 'video/webm'];

  const fileExt = path.extname(file.originalname).toLowerCase();
  const fileMime = file.mimetype.toLowerCase();

  const isExtensionValid = allowedExtensions.includes(fileExt);
  const isMimeTypeValid = allowedMimeTypes.includes(fileMime);

  if (isExtensionValid && isMimeTypeValid) {
    // Accept the file
    cb(null, true);
  } else {
    // Reject the file with a helpful error
    const errorMsg = `Invalid file type. Only MP4, MOV, and WebM video formats are allowed. Received: extension "${fileExt}", mimetype "${fileMime}"`;
    cb(new Error(errorMsg), false);
  }
};

// The one video size limit (shared/uploadLimits.js) — the browser checks a
// file against the same number before sending anything, so this is the
// backstop, not the first line of defence.
const limits = {
  fileSize: MAX_VIDEO_UPLOAD_BYTES
};

// Configure Multer middleware instance
export const uploadVideo = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: limits
});

// --- Imported audio tracks --------------------------------------------------
// Music/ambience/voiceover files the user drops onto the Audio lane. Stored in
// their own directory rather than alongside uploaded videos so the cleanup
// daemon's video-job sweep (which keys off a job's baseName — see
// backend/utils/cleanup.js) can never mistake one for an orphaned render
// intermediate and delete a track that is still on the timeline.
const audioDir = path.join(__dirname, '../audio');
if (!fs.existsSync(audioDir)) {
  fs.mkdirSync(audioDir, { recursive: true });
}

const audioStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, audioDir),
  filename: (req, file, cb) => {
    // A UUID name, never the user's own: the stored name is what the export
    // pipeline later resolves to a path (see audioMixFilter.js's
    // resolveAudioAssetPath), so it must not be attacker-influenced, and
    // uploading two files called "music.mp3" must not clobber the first.
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${uuidv4()}${ext}`);
  }
});

// Kept in sync with the client's own file-picker filter (see
// src/js/components/audioImport.js's AUDIO_ACCEPT).
// (.opus, .3gp, .amr and a video's own .mp4/.mov: what another phone saves a mic as, V2.9.128, src/js/components/voice.js's MIC_ACCEPT.)
const allowedAudioExtensions = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.webm', '.flac', '.opus', '.3gp', '.amr', '.mp4', '.mov'];

const audioFileFilter = (req, file, cb) => {
  const fileExt = path.extname(file.originalname).toLowerCase();
  const fileMime = (file.mimetype || '').toLowerCase();

  // Extension AND a plausible audio mimetype. Browsers are inconsistent about
  // the mimetype they attach to .m4a/.aac in particular (several report
  // `application/octet-stream`), so the extension is the load-bearing check
  // and the mimetype only has to not contradict it.
  const isExtensionValid = allowedAudioExtensions.includes(fileExt);
  const isMimePlausible = fileMime.startsWith('audio/')
    || fileMime === 'application/octet-stream'
    || ['video/webm', 'video/mp4', 'video/quicktime', 'video/3gpp'].includes(fileMime) // how some browsers label sound in these files
    || fileMime === '';

  if (isExtensionValid && isMimePlausible) {
    cb(null, true);
  } else {
    cb(new Error(`Invalid file type. Supported audio formats: ${allowedAudioExtensions.join(', ')}. Received: extension "${fileExt}", mimetype "${fileMime}"`), false);
  }
};

export const uploadAudio = multer({
  storage: audioStorage,
  fileFilter: audioFileFilter,
  // 100MB — far more than any realistic music bed or voiceover for short-form
  // video, and a fifth of the video limit so a stray large file can't fill the
  // disk as easily.
  limits: { fileSize: 100 * 1024 * 1024 }
});

// --- Imported images ----------------------------------------------------------
// Pictures placed on the timeline's Images lane (see shared/imageLayer.js).
// Their own directory, UUID names — the same arrangement as imported audio
// above, for the same reasons. Resolved back to a path by
// backend/utils/imageAssets.js's resolveImageAssetPath.
const imageDir = path.join(__dirname, '../images');
if (!fs.existsSync(imageDir)) {
  fs.mkdirSync(imageDir, { recursive: true });
}

// The one picture rule, shared with the browser's pickers and its own
// pre-upload check (shared/imageFormats.js). Any image format is let in; the
// upload controller then decodes it and keeps or converts it
// (backend/utils/imageNormalize.js), so a file that only CLAIMS to be a
// picture is still turned away there, in plain words.
export const uploadImage = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, imageDir),
    // The original extension (sanitised) — the decoders that need a hint
    // (JPEG 2000, ICO) read it. Never a stored asset's name: those are
    // written by the controller.
    filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')}`)
  }),
  fileFilter: (req, file, cb) => {
    if (looksLikeImageFile({ name: file.originalname, type: file.mimetype })) {
      cb(null, true);
    } else {
      // `expose`: the message is written for the person, and sent as is (server.js).
      cb(Object.assign(new Error(NOT_A_PICTURE_MESSAGE), { status: 415, expose: true }), false);
    }
  },
  limits: { fileSize: MAX_IMAGE_UPLOAD_BYTES }
});

// --- Scene clips (b-roll) ---------------------------------------------------
// A short video behind a scene (shared/scene.js). Uploaded to a holding name
// here; the controller re-encodes it into the clips directory
// (backend/utils/clipAssets.js) and removes the upload.
const clipUploadDir = path.join(__dirname, '../clips/incoming');
if (!fs.existsSync(clipUploadDir)) {
  fs.mkdirSync(clipUploadDir, { recursive: true });
}

export const uploadClip = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, clipUploadDir),
    filename: (req, file, cb) => cb(null, `${uuidv4()}${path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '')}`)
  }),
  fileFilter: (req, file, cb) => {
    if (!clipUploadProblem({ name: file.originalname, type: file.mimetype, size: 0 })) {
      cb(null, true);
    } else {
      // `expose`: the message is written for the person, and sent as is (server.js).
      cb(Object.assign(new Error('That file is not a video. Choose a video clip, such as an MP4 or MOV.'), { status: 415, expose: true }), false);
    }
  },
  limits: { fileSize: MAX_CLIP_UPLOAD_BYTES }
});
