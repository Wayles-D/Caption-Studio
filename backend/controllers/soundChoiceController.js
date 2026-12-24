/**
 * POST /api/sounds/choose (V2.9.57): sounds for the moments the page is about
 * to place, from the free library alone or with BHYND's (services/soundChoiceService.js).
 * Body: { source: 'free' | 'both', moments: [...] } (shared/soundSource.js).
 */
import { chooseFromSource } from '../services/soundChoiceService.js';

const RATE_WINDOW_MS = 60000;
const RATE_MAX = 12;
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > RATE_MAX;
}

const MESSAGES = {
  no_key: [503, 'The free library is not set up on this server yet, so it cannot choose free sounds.'],
  not_configured: [503, 'Choosing sounds is not set up on this server yet.'],
  rate_limited: [429, 'Too many sounds were asked for at once. Wait a minute and try again.']
};

export async function chooseSounds(req, res, _next, choose = chooseFromSource) {
  const { source, moments } = req.body || {};
  if (!['free', 'both'].includes(source) || !Array.isArray(moments)) {
    return res.status(400).json({ message: 'Something went wrong asking for sounds. Please try again.' });
  }
  if (rateLimited(req.ip || 'unknown')) return res.status(429).json({ message: MESSAGES.rate_limited[1] });
  try {
    return res.json(await choose(source, moments));
  } catch (err) {
    const [status, message] = MESSAGES[err.code] || [502, 'Free sounds could not be chosen just now. Try again in a moment.'];
    console.warn(`[SoundChoice] ${source}: ${err.message}`);
    return res.status(status).json({ message });
  }
}
