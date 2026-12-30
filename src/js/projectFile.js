/**
 * A PROJECT AS ONE FILE (V2.9.129): everything a project is (its edits, its
 * video, sounds, pictures and cut-out people) in one .bhynd file, to open on
 * another computer or hand to someone.
 *
 *   "BHYND1\n"   8 bytes with a trailing zero
 *   length        4 bytes, little-endian: how long the contents list is
 *   contents      JSON: { version, card, doc, files: [{ key, type, size, name? }] }
 *   files         their bytes, one after another, in that order
 *
 * Pure: src/js/projectPersistence.js reads and writes the library. Built from
 * Blobs, so a large video is never held in memory whole.
 */
const MAGIC = 'BHYND1\n\0';
const HEAD = 12;
const MAX_CONTENTS = 200 * 1024 * 1024;
export const PROJECT_FILE_EXTENSION = '.bhynd';
export const PROJECT_FILE_VERSION = 1;

export const isProjectFile = (file) => /\.bhynd$/i.test(file?.name || '');

/** One file out of a project's parts: `files` is [[key, Blob]]. */
export function packProject({ card, doc, files }) {
  const list = files.map(([key, blob]) => ({ key, type: blob.type || '', size: blob.size, ...(blob.name ? { name: blob.name } : {}) }));
  const contents = new TextEncoder().encode(JSON.stringify({ version: PROJECT_FILE_VERSION, card, doc, files: list }));
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, contents.length, true);
  return new Blob([MAGIC, length.buffer, contents, ...files.map(([, blob]) => blob)], { type: 'application/octet-stream' });
}

/** The parts of a project file, or an Error whose message can be shown as it is. */
export async function unpackProject(file) {
  const head = await file.slice(0, HEAD).arrayBuffer();
  if (head.byteLength < HEAD || new TextDecoder().decode(head.slice(0, 8)) !== MAGIC) throw new Error('That is not a bhYnd project file.');
  const length = new DataView(head).getUint32(8, true);
  const damaged = () => new Error('This project file is incomplete. Copy it across again.');
  if (length > MAX_CONTENTS || HEAD + length > file.size) throw damaged();
  let contents;
  try { contents = JSON.parse(await file.slice(HEAD, HEAD + length).text()); } catch { throw damaged(); }
  if (Number(contents?.version) > PROJECT_FILE_VERSION) throw new Error('This project was saved by a newer version of bhYnd. Reload the app to update it, then try again.');
  if (!contents?.doc?.baseName || typeof contents.doc.baseName !== 'string' || !Array.isArray(contents.files)) throw damaged();
  let at = HEAD + length;
  const files = contents.files.map((f) => {
    const size = Number(f?.size);
    if (typeof f?.key !== 'string' || !f.key || !Number.isInteger(size) || size < 0 || at + size > file.size) throw damaged();
    const bytes = file.slice(at, at + size, typeof f.type === 'string' ? f.type : '');
    at += size;
    return [f.key, typeof f.name === 'string' ? new File([bytes], f.name, { type: bytes.type }) : bytes];
  });
  return { card: contents.card || {}, doc: contents.doc, files };
}
