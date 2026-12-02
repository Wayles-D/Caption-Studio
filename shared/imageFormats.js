/**
 * PICTURE FORMATS — what every picture picker accepts, read by both sides
 * (the browser's pickers and its check before uploading; the server's
 * upload filter), so the two can never disagree about what a picture is.
 *
 * Any still or moving image is accepted; the server turns the ones a
 * browser or the exporter cannot draw reliably into PNG/JPEG on upload
 * (backend/utils/imageNormalize.js), so the preview and the export always
 * draw the same pixels. Video is never a picture.
 */

/** Every extension accepted, lower case with the dot. */
export const IMAGE_EXTENSIONS = [
  '.png', '.apng', '.jpg', '.jpeg', '.jpe', '.jfif', '.pjpeg', '.pjp', '.webp', '.gif', '.avif',
  '.heic', '.heif', '.hif', '.bmp', '.dib', '.tif', '.tiff', '.svg', '.ico', '.cur',
  '.jp2', '.j2k', '.jpf', '.jpx', '.jpm', '.j2c'
];

/**
 * The pickers' `accept`: any image type, plus the extensions some systems
 * do not map to an image type (HEIC on Windows, JPEG 2000 almost anywhere).
 */
export const IMAGE_ACCEPT = ['image/*', ...IMAGE_EXTENSIONS].join(',');

/** 40MB — a large phone photo or a long GIF is well under this. */
export const MAX_IMAGE_UPLOAD_BYTES = 40 * 1024 * 1024;
export const MAX_IMAGE_UPLOAD_LABEL = '40MB';

const NOT_A_PICTURE = 'That file is not a picture. Choose a photo or image file, such as JPG, PNG, GIF, WebP or HEIC.';

function extensionOf(name) {
  const m = /\.[^./\\]+$/.exec(String(name || '').toLowerCase());
  return m ? m[0] : '';
}

/**
 * Whether a file looks like a picture by its name and type — the one rule
 * the browser checks before uploading and the server checks on arrival.
 * A known picture extension is enough (browsers label HEIC, JPEG 2000 and
 * ICO inconsistently, often as nothing at all); otherwise the type must say
 * image. Anything labelled video or audio is never a picture.
 */
export function looksLikeImageFile({ name, type } = {}) {
  const mime = String(type || '').toLowerCase();
  if (mime.startsWith('video/') || mime.startsWith('audio/')) return false;
  if (IMAGE_EXTENSIONS.includes(extensionOf(name))) return true;
  return mime.startsWith('image/');
}

/**
 * Why this file cannot be added as a picture, in words meant for the
 * person who chose it — or null when it is fine. Checked in the browser
 * BEFORE any request.
 */
export function imageUploadProblem(file) {
  if (!file) return 'No file was chosen.';
  if (!looksLikeImageFile(file)) return NOT_A_PICTURE;
  if (!file.size) return 'That picture is empty. Choose another file.';
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(0);
    return `That picture is ${mb}MB. The most that can be added is ${MAX_IMAGE_UPLOAD_LABEL}. Try a smaller copy of it.`;
  }
  return null;
}

/** The plain-language message for a file that is not a picture (the server's too). */
export const NOT_A_PICTURE_MESSAGE = NOT_A_PICTURE;
