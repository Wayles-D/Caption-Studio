/**
 * Giving the person a small file (V2.9.139): the phone's own share sheet where
 * there is one (a picture then goes to Photos), the Downloads elsewhere.
 * `canShareFile` first: sharing needs a tap, so a file that took a while to make
 * waits for one.
 */
const asFile = (blob, name) => new File([blob], name, { type: blob.type });

export function canShareFile(blob, name) {
  if (typeof navigator === 'undefined' || !navigator.canShare || !window.matchMedia?.('(pointer: coarse)').matches) return false;
  try { return navigator.canShare({ files: [asFile(blob, name)] }); } catch { return false; }
}
export function downloadFile(blob, name) {
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** From a tap. Resolves to 'shared', 'saved' or 'closed'. */
export async function giveFile(blob, name) {
  if (canShareFile(blob, name)) {
    try { await navigator.share({ files: [asFile(blob, name)] }); return 'shared'; } catch (err) { if (err?.name === 'AbortError') return 'closed'; }
  }
  downloadFile(blob, name); return 'saved';
}
/** The open video's name, for a file made from it. */
export const nameLike = (video, end) => `${String(video || 'video').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'video'}${end}`;
