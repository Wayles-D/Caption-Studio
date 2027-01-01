/** The colour a picture in Media is remembered by (shared/motionStudio/mainColour.js), read from its small copy once. */
import { mainColour } from '../../../shared/motionStudio/mainColour.js';
import { getMediaItems, ensureMediaThumb, useMediaThumbs } from './mediaLibrary.js';

const known = new Map();

function thumbUrl(item) {
  ensureMediaThumb(item);
  const now = useMediaThumbs.getState().thumbs[item.assetId]?.url;
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    const stop = useMediaThumbs.subscribe((s) => { const url = s.thumbs[item.assetId]?.url; if (url) done(url); });
    const late = setTimeout(() => done(null), 10000);
    function done(url) { clearTimeout(late); stop(); resolve(url); }
  });
}

/** A picture in Media as 64 x 64 RGBA bytes, or null when it cannot be read here. */
async function smallCopy(assetId) {
  const item = getMediaItems().find((i) => i.assetId === assetId); const url = item && await thumbUrl(item);
  if (!url) return null;
  const image = new Image(); image.src = url; await image.decode();
  const ctx = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, 64, 64);
  return ctx.getImageData(0, 0, 64, 64).data;
}

/** '#RRGGBB', or '' when the picture cannot be read here. */
export function toneOfPicture(assetId) {
  if (!known.has(assetId)) known.set(assetId, smallCopy(assetId).then((data) => (data ? mainColour(data) : '')).catch(() => '').then((tone) => { if (!tone) known.delete(assetId); return tone; }));
  return known.get(assetId);
}

/** How far down a cut-out picture what is in it begins: 0 = at the top edge. */
export async function topOfCutout(assetId) {
  const data = await smallCopy(assetId).catch(() => null);
  if (!data) return 0;
  for (let y = 0; y < 64; y += 1) { let n = 0; for (let x = 0; x < 64; x += 1) if (data[(y * 64 + x) * 4 + 3] > 128) n += 1; if (n >= 2) return y / 64; }
  return 0;
}
