/**
 * REAL 3D THINGS in the editor (V2.9.121): the pictures ./preview.js lays on
 * the frame. The 3D library is fetched the first time a project needs it.
 */
import { getImagePicture } from './imageLayers.js';
import { motionPictureId } from '../../../shared/motionLayer.js';

let loading = null;
let renderer = null;
let problem = null;
const waiting = new Set();

/** Why this device cannot draw 3D, in plain words, or null. */
export const solidProblem = () => problem;

/** The drawing engine, once it is in; null when this device cannot run it. */
export async function loadSolidRenderer() {
  if (renderer && !renderer.lost()) return renderer;
  renderer = null;
  loading ||= import('../three/solidScene.js').catch(() => { loading = null; throw new Error('load'); });
  try {
    const { createSolidRenderer } = await loading;
    renderer ||= createSolidRenderer(); problem = null;
    return renderer;
  } catch (err) {
    problem = err.message === 'load' ? 'The 3D part of the app could not be loaded. Check your connection, then open the project again.' : 'This device cannot draw 3D. Open the project on a newer phone or a laptop.';
    return null;
  }
}

export function solidPicture(source) {
  const id = motionPictureId(source); const img = id ? getImagePicture(id) : null;
  return img?.naturalWidth ? { image: img, width: img.naturalWidth, height: img.naturalHeight } : null;
}

/** sources.solid for a drawing on this device; `redraw` is called when what it waited for is in. */
export function liveSolids(redraw) {
  return (ask) => {
    if (!renderer || renderer.lost()) {
      if (problem) return null;
      waiting.add(redraw);
      loadSolidRenderer().then((r) => { if (!r) return; const all = [...waiting]; waiting.clear(); all.forEach((fn) => fn()); });
      return null;
    }
    return renderer.draw({ ...ask, picture: ask.solid.source ? solidPicture(ask.solid.source) : null, pictureKey: ask.solid.source });
  };
}
