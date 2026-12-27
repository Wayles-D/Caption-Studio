/**
 * AN ANSWER THAT TAKES MINUTES (V2.9.91): some proxies in front of a server
 * give up on a request that says nothing for a few minutes, and a long export
 * would be finished and never fetched. (Chrome itself waits: checked to 330
 * seconds.) While it is being made, a space is sent now and then; JSON allows spaces before it, so the answer reads the
 * same. The status has gone out by then, so a late failure says its own in
 * `lateStatus` (read in src/js/utils/apiRequest.js fetchJson).
 */
export const HEARTBEAT_MS = 20000;

export function keepAnswering(res, next, every = HEARTBEAT_MS) {
  let began = false; let code = null;
  const status = res.status.bind(res);
  const timer = setInterval(() => {
    if (res.writableEnded || res.destroyed) { clearInterval(timer); return; }
    if (!began) {
      if (res.headersSent) { clearInterval(timer); return; }
      began = true;
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      res.status = (c) => { code = c; return res; };
      res.json = (body) => { clearInterval(timer); res.end(JSON.stringify(code >= 400 ? { ...body, lateStatus: code } : body)); return res; };
    }
    res.write(' ');
  }, every);
  res.once('close', () => clearInterval(timer));
  return {
    /** The status that was really answered, late or not. */
    status: () => code ?? res.statusCode,
    next: (err) => {
      clearInterval(timer);
      if (!began || !err) { res.status = status; next(err); return; }
      if (!res.writableEnded) { console.error('[Late failure]', err); res.end(JSON.stringify({ success: false, message: 'The video could not be made. Please try again.', lateStatus: err.status || 500 })); }
    }
  };
}
