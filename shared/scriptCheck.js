/**
 * WILL PEOPLE STAY? (V2.9.133): reads a script the way someone scrolling would
 * hear it, and says what is likely to lose them. Rules, not AI: they come from
 * measuring short videos that hold people (docs/reference-edits.md, "How the
 * nine hold people"), and each says why, so it can be ignored on purpose.
 *
 * Pure. scriptCheck(text) → { words, seconds, notes: [{ id, good, say, quote? }] }.
 */
import { scriptWords } from './story.js';
import { plainWord } from './motionStudio/voice.js';

/** Words a minute people talk at in short videos: 145 to 195 in the ones measured. */
const PACE = 165;
export const LONG_SENTENCE = 18;
const HELLO = /^(hi|hey|hello|yo|welcome|good (morning|evening|afternoon)|what'?s up|what is up)\b/;
const THROAT = /^(so )?(in (this|today'?s) video|today,? (i|we)|my name is|i'?m going to (show|talk|tell|teach)|let me (introduce|start)|before (i|we) (start|begin))\b/;
// What makes the next sentence matter: a turn, a question, or something held back.
const TURN = /\b(but|except|until|instead|yet|however|turns out|here'?s (the|what|why|how)|that'?s (when|why|not)|the (problem|catch|truth|worst|best|craziest|strangest) \w+|then one)\b/;
// Only where a request can stand: at the start of a sentence, or after a comma or a joining word ("get it wrong" is not one).
const ASK = /(?<=^|[.!?,;:]\s+|\b(?:and|then|so|or|just|now|please|to)\s+)(follow|subscribe|save (this|it)|share (this|it)|comment|send (this|it)|tell me|try (it|this)|download|sign up|click|tap|link in|get (it now|yours)|start (free|today|now)|join|book|order|buy|visit|dm)\b/g;
const ENGLISH = new Set('the a an is are was were and of to in it that you i we he she they for on with this not but'.split(' '));

/** The script a sentence at a time: [{ text, words }]. */
export function sentencesOf(script) {
  const out = []; let now = []; let para = 0;
  const shut = () => { if (now.length) out.push({ text: now.join(' '), words: now.length }); now = []; };
  scriptWords(script).forEach(({ word, para: p }) => { if (p !== para) { shut(); para = p; } now.push(word); if (/[.?!…]["')\]”’]*$/.test(word)) shut(); });
  shut(); return out;
}
const plain = (s) => s.toLowerCase().replace(/[’‘]/g, "'");
const short = (s) => (s.length > 72 ? `${s.slice(0, 70).trimEnd()}…` : s);
const secondsOf = (words) => (words * 60) / PACE;
const clock = (s) => (s < 60 ? `${Math.round(s)} seconds` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);

export function scriptCheck(script) {
  const all = sentencesOf(script); const words = all.reduce((n, s) => n + s.words, 0); const seconds = secondsOf(words); const notes = [];
  if (words < 12) return { words, seconds, notes };
  const bad = (id, say, quote) => notes.push({ id, good: false, say, ...(quote ? { quote: short(quote) } : {}) }); const good = (id, say) => notes.push({ id, good: true, say });
  const said = scriptWords(script).map((w) => plainWord(w.word)); const english = said.filter((w) => ENGLISH.has(w)).length / said.length > 0.12;
  const first = all[0]; const open = plain(first.text);
  if (english && (HELLO.test(open) || THROAT.test(open))) bad('open', 'It opens with a greeting or an introduction. Open with the surprising part: people decide in the first 3 seconds.', first.text);
  else if (first.words > 13) bad('open', `Your first sentence takes about ${Math.round(secondsOf(first.words))} seconds to say. Say the surprising part in 3.`, first.text);
  else good('open', 'It starts straight away, in one short sentence.');
  const long = all.filter((s, i) => s.words > LONG_SENTENCE && !(i === 0 && notes[0]?.id === 'open' && !notes[0].good));
  if (long.length) bad('long', `${long.length === 1 ? 'One sentence is' : `${long.length} sentences are`} hard to follow by ear. Cut ${long.length === 1 ? 'it' : 'them'} in two: 6 to 13 words is easiest.`, [...long].sort((a, b) => b.words - a.words)[0].text);
  else good('long', 'Every sentence can be said in one breath.');
  if (english && words >= 60) {
    // The longest stretch with nothing that makes what comes next matter.
    let run = 0; let worst = 0; let at = 0; let from = 0; all.forEach((s, i) => { if (TURN.test(plain(s.text)) || /\?["')\]”’]*$/.test(s.text)) { run = 0; from = i + 1; } else { run += s.words; if (run > worst) { worst = run; at = from; } } });
    if (secondsOf(worst) > 18) bad('turn', `About ${Math.round(secondsOf(worst))} seconds go by with nothing left open. Add a question or a turn, like "But that is not the strange part".`, all[at]?.text);
    else good('turn', 'Something keeps pulling them to the next part.');
  }
  if (english) {
    const end = all.slice(-2).map((s) => plain(s.text)).join(' '); const asks = new Set(end.match(ASK) || []).size;
    if (!asks) bad('ask', 'It ends without asking for anything. Fine for a story. For a post, end with one thing to do.');
    else if (asks > 1) bad('ask', `It asks for ${asks} things at the end. People do one: keep the one you want most.`, all.at(-1).text);
    else good('ask', 'It ends with one clear thing to do.');
  }
  if (seconds > 90) bad('time', `It runs about ${clock(seconds)}. The short videos we measured ran 20 to 75 seconds. Could it be two videos?`);
  return { words, seconds, notes: [...notes.filter((n) => !n.good), ...notes.filter((n) => n.good)] };
}
export const sayTime = clock;
