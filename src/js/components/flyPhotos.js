/**
 * PHOTOS THAT FLY (V2.9.144): from Home, pick your photos and the flying
 * camera is built: every photo a stop, behind each its own colour, as long as
 * it needs, flown like a gimbal (V2.9.146). The flight itself: shared/motionStudio/flightScenes.js.
 */
import { appState, updateState } from '../state.js';
import { importMediaFiles } from './mediaLibrary.js';
import { toneOfPicture } from './pictureTone.js';
import { motionGlyphs, selectMotionLayer } from './motionLayers.js';
import { seekTimeline } from '../timelineClock.js';
import { createMotionLayer, prepareMotionLayer, motionPictureSource } from '../../../shared/motionLayer.js';
import { MAX_STOPS } from '../../../shared/motionStudio/flightScenes.js';

/** Long enough to look at each, and at all of them together at the end. */
export const flightSeconds = (count) => Math.round(Math.max(1, Math.min(MAX_STOPS, count)) * 1.6 + 3);

/** The photos as they will fly: by name, so a set numbered 1, 2, 3 stays in order. */
export const photosToFly = (files) => [...files].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).slice(0, MAX_STOPS);

/** Puts them in Media and the flight on the timeline. The photo that could not be read is left out (Media says why). */
export async function flyPhotos(photos) {
  const items = (await importMediaFiles(photos)).filter((i) => i.kind === 'image');
  if (!items.length) return null;
  const stops = await Promise.all(items.map(async (i) => ({ source: motionPictureSource(i.assetId), ratio: i.width > 0 && i.height > 0 ? i.width / i.height : 1, text: '', word: '', stay: 'normal', tone: await toneOfPicture(i.assetId), front: '', lift: 0 })));
  const layer = createMotionLayer({ recipe: 'flight', params: { stops, style: 'gimbal', behind: 'own' }, start: 0, duration: flightSeconds(photos.length) });
  await prepareMotionLayer(layer, motionGlyphs);
  updateState({ motionLayers: [...(appState.motionLayers || []), layer] }, { recordHistory: false });
  seekTimeline(0); selectMotionLayer(layer.id);
  document.getElementById('preview-video')?.play?.()?.catch?.(() => {});
  return layer;
}
