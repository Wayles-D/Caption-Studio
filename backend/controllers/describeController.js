/** DESCRIBE IT's two requests (services/describeService.js): how many are left, and a motion from words. */
import { describeConfigured, describeLeft, describeMotion, DescribeError } from '../services/describeService.js';
import { checkDescription, normalizePlan } from '../../shared/motionStudio/ai/plan.js';

/**
 * Who is asking, for the daily limit: their address. BHYND's accounts live in
 * the browser, so a name sent by the page would prove nothing. Behind the
 * host's proxy the address is the first one it was forwarded for; that can be
 * made up, which is why the whole app has a limit of its own too.
 */
const personOf = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim().slice(0, 64) || req.ip || req.socket?.remoteAddress || 'unknown';
const size = (v) => (Number(v) >= 16 && Number(v) <= 20000 ? Number(v) : null);

export function describeStatus(req, res) {
  const available = describeConfigured();
  res.set('Cache-Control', 'no-store');
  res.json({ available, left: available ? describeLeft(personOf(req)) : 0 });
}

export async function describe(req, res) {
  const { request, width, height, pictures, room, plan } = req.body || {};
  const problem = checkDescription(request);
  if (problem) return res.status(400).json({ code: 'bad_request', message: problem });
  if (!size(width) || !size(height)) return res.status(400).json({ code: 'bad_request', message: 'The request was not complete. Refresh the page and try again.' });
  const controller = new AbortController();
  // They pressed Stop, or closed the page.
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    const made = await describeMotion({
      person: personOf(req), request, width: size(width), height: size(height),
      pictures: Math.max(0, Math.min(8, Math.round(Number(pictures)) || 0)), room: Number(room) || null,
      plan: plan ? normalizePlan(plan) : null, signal: controller.signal
    });
    return res.json(made);
  } catch (err) {
    if (res.destroyed) return undefined;
    if (err instanceof DescribeError) return res.status(err.status).json({ code: err.code, message: err.message, left: describeLeft(personOf(req)) });
    console.error('[Describe]', err);
    return res.status(500).json({ code: 'failed', message: 'Something went wrong. Try again in a moment.' });
  }
}
