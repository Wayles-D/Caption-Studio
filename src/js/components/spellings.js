/**
 * WORDS SPELLED YOUR WAY, in the editor (V2.9.139, rules in shared/spelling.js).
 * Correct a word in the transcript as always: if it is said elsewhere, or could
 * be misheard again, the transcript offers to fix it everywhere and remember it.
 * The remembered words are kept on this device, for every project.
 */
import { create } from 'zustand';
import { appState, updateState } from '../state.js';
import { deviceCollection } from '../deviceLibrary.js';
import { cleanSpellings, respell, spellingFrom, spellWords, wordsToFix, MAX_SPELLINGS } from '../../../shared/spelling.js';

const readRule = (r) => { const [rule] = cleanSpellings([r]); return rule ? { ...rule, id: String(r.id), savedAt: Number(r.savedAt) || 0 } : null; };
export const spellings = deviceCollection('spelling', readRule);
const inOrder = () => spellings.list().slice().sort((a, b) => a.savedAt - b.savedAt);

/** The change just made by hand: { from, to, others } or null. */
export const useSpellingStore = create(() => ({ offer: null }));

/** A word was corrected in the transcript (transcriptEditorState.js). */
export function wordCorrected(before, after) {
  const rule = spellingFrom(before, after);
  if (!rule) return;
  // Corrected back, or again: only the newest is offered.
  useSpellingStore.setState({ offer: { ...rule, others: wordsToFix(appState.words, rule).length } });
}
export const dismissSpelling = () => useSpellingStore.setState({ offer: null });

/** Changes the word everywhere in this video (one Undo). Returns how many. */
export function fixEverywhere(rule) {
  const at = new Set(wordsToFix(appState.words, rule));
  if (!at.size) return 0;
  const fixed = (text) => respell(text, rule.to);
  updateState({
    words: appState.words.map((w, i) => (at.has(i) ? { ...w, word: fixed(w.word), originalWord: w.originalWord ?? w.word } : w)),
    phrases: (appState.phrases || []).map((p) => (p.words?.some((w) => at.has(w.wordIndex)) ? { ...p, words: p.words.map((w) => (at.has(w.wordIndex) ? { ...w, word: fixed(w.word ?? w.text), text: fixed(w.word ?? w.text) } : w)) } : p))
  }, { recordHistory: true });
  return at.size;
}

/** Remembers it for every video after this one. Resolves to whether the device kept it. */
export async function rememberSpelling({ from, to }) {
  const same = spellings.list().filter((r) => r.from.toLowerCase() === from.toLowerCase());
  const kept = await spellings.put({ id: same[0]?.id || `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, from, to, savedAt: Date.now() });
  for (const extra of [...same.slice(1), ...inOrder().slice(0, Math.max(0, spellings.list().length - MAX_SPELLINGS))]) await spellings.remove(extra.id);
  return kept;
}

/** The rules to send with a request for captions, read from the device first. */
export async function rememberedSpellings() {
  await spellings.ready();
  return inOrder().map(({ from, to }) => ({ from, to }));
}
/** New words, and the phrases made of them, spelled your way. */
export const spellNew = (words, phrases, rules) => ({ words: spellWords(words, rules), phrases: (phrases || []).map((p) => { const w = spellWords(p.words, rules); return w === p.words ? p : { ...p, words: w }; }) });
