/**
 * YOUR THINGS, KEPT ON THIS DEVICE (V2.9.59): one way to keep what a person
 * saves for every project (their styles, their motions), beside their colour
 * looks and LUTs, in the app's IndexedDB library (projectPersistence.js
 * listLibraryItems / putLibraryItem / deleteLibraryItem: no size limit worth
 * worrying about, never uploaded, untouched when a project is deleted).
 *
 * A collection is read once and kept in memory, so screens read it at once
 * (useSyncExternalStore). Writes go to the device in the background and say
 * whether they were kept. Another tab that saves or deletes something tells
 * this one, which reads the collection again.
 *
 *   const styles = deviceCollection('style', readStyle);
 *   styles.list()            what there is now ([] until read)
 *   styles.subscribe(fn)     told of every change
 *   await styles.ready()     read from the device
 *   await styles.put(item)   true when the device kept it
 *   await styles.remove(id)
 */

// The device's store, swappable for tests (Node has no IndexedDB).
let storage = null;
async function deviceStorage() {
  if (!storage) {
    const { listLibraryItems, putLibraryItem, deleteLibraryItem } = await import('./projectPersistence.js');
    storage = { list: listLibraryItems, put: putLibraryItem, remove: deleteLibraryItem };
  }
  return storage;
}
export function setDeviceStorage(next) {
  storage = next;
}

const CHANNEL = 'bhynd-device-library';
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null;
// Node (tests) would otherwise stay open for it.
channel?.unref?.();
const collections = new Map();
channel?.addEventListener('message', (e) => collections.get(e.data?.kind)?.reload());

/**
 * The collection of things of one `kind`. `read(raw)` makes one stored item
 * safe to use, or null to leave it out (damaged, or from a later version).
 */
export function deviceCollection(kind, read = (x) => x) {
  if (collections.has(kind)) return collections.get(kind);
  let items = [];
  let loading = null;
  const listeners = new Set();
  const tell = () => listeners.forEach((fn) => fn());
  const set = (next) => { items = next; tell(); };

  async function fetchAll() {
    try {
      const raw = await (await deviceStorage()).list(kind);
      set((raw || []).map((r) => { try { return read(r); } catch { return null; } }).filter(Boolean));
    } catch {
      // Storage refused: what is in memory is all there is this visit.
    }
  }

  const collection = {
    kind,
    list: () => {
      if (!loading) collection.ready();
      return items;
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    ready: () => {
      if (!loading) loading = fetchAll();
      return loading;
    },
    reload: () => {
      loading = fetchAll();
      return loading;
    },
    /** Keeps `item` (replacing one with its id); resolves true when the device kept it. */
    async put(item) {
      const at = items.findIndex((i) => i.id === item.id);
      set(at >= 0 ? items.map((i, n) => (n === at ? item : i)) : [...items, item]);
      let kept = false;
      try { kept = !!(await (await deviceStorage()).put(kind, item)); } catch { kept = false; }
      channel?.postMessage({ kind });
      return kept;
    },
    async remove(id) {
      set(items.filter((i) => i.id !== id));
      try { await (await deviceStorage()).remove(kind, id); } catch { /* gone from this visit at least */ }
      channel?.postMessage({ kind });
    }
  };
  collections.set(kind, collection);
  return collection;
}

/** Forgets every collection read so far (tests). */
export function resetDeviceCollections() {
  collections.clear();
}
