/**
 * THE WORLD ON A FLAT MAP (V2.9.92): land to draw, and where places are, by
 * name. Kept in the app, so a map works with no account and no internet.
 */
import { LAND, CITIES, COUNTRIES } from './worldMap.data.js';

const plain = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ALSO = { 'new york': 'New York City', nyc: 'New York City', 'washington dc': 'Washington', 'los angeles california': 'Los Angeles', usa: 'United States of America', us: 'United States of America', america: 'United States of America', 'united states': 'United States of America', uk: 'United Kingdom', england: 'London', britain: 'United Kingdom', bombay: 'Mumbai', canton: 'Guangzhou', ceylon: 'Sri Lanka', saigon: 'Ho Chi Minh City', constantinople: 'Istanbul', penang: 'George Town', ghent: 'Gent', galway: 'Gaillimh' };
let places = null;
function load() {
  places = new Map();
  // Cities last: a name that is both (Singapore, Luxembourg) means the city.
  [COUNTRIES, CITIES].forEach((all) => all.split(';').forEach((row) => { const [name, lat, lon] = row.split(':'); places.set(plain(name), { lat: Number(lat), lon: Number(lon) }); }));
}

/** Where a place is ({ name as typed, lat, lon }), or null when it is not known. */
export function placeAt(name) {
  if (!places) load();
  const key = plain(name); const hit = places.get(key) || places.get(plain(ALSO[key])) || places.get(plain(String(name).split(/\bin\b/)[0]));
  return hit && key ? { name: String(name).trim(), ...hit } : null;
}
/** The names in a list ("New York, London"), and which of them the map does not know. */
export function placesIn(list) {
  const names = String(list || '').split(/[,;.\n]+/).map((s) => s.trim()).filter(Boolean).slice(0, 14);
  const known = names.map(placeAt).filter(Boolean);
  return { known, unknown: names.filter((n) => !placeAt(n)) };
}

/** A flat map with the far north not blown up (Miller): degrees in, map units out (360 across). */
export const flat = (lon, lat) => [lon, -(180 / Math.PI) * 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (Math.max(-80, Math.min(84, lat)) * Math.PI) / 180))];

const paths = new Map();
/** Every coast as one path at `k` pixels a degree, with the world drawn again to each side as asked: a route may cross the edge of the map. */
export function landPath(k, copies = [0]) {
  const key = `${k}|${copies}`; if (paths.has(key)) return paths.get(key);
  const d = copies.flatMap((c) => LAND.split('|').map((shape) => {
    const v = shape.split(' '); let out = '';
    // A coast that crosses the date line may be written a whole world over: brought back to its own place.
    let lo = Infinity; let hi = -Infinity; for (let i = 0; i < v.length; i += 2) { lo = Math.min(lo, v[i] / 10); hi = Math.max(hi, v[i] / 10); } const home = -Math.round((lo + hi) / 720) * 360;
    for (let i = 0; i + 1 < v.length; i += 2) { const [x, y] = flat(v[i] / 10 + home + c * 360, v[i + 1] / 10); out += `${i ? 'L' : 'M'}${Math.round(x * k * 10) / 10},${Math.round(y * k * 10) / 10}`; }
    return `${out}Z`;
  })).join('');
  if (paths.size > 12) paths.clear();
  paths.set(key, d); return d;
}
