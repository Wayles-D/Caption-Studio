/**
 * The sound panel's "Free library" tab (V2.9.56): search thousands of free
 * recordings by what they are, starting from the words being said. Opened
 * from a word, it has already searched for that word.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { searchFreeSounds, hearFreeSound, wordsToSearch } from '../js/components/freeSounds.js';

const CHIP = `px-2.5 h-7 rounded-full border border-[var(--border-color)] bg-transparent text-[12px] text-[var(--text-secondary)] cursor-pointer
  hover:border-[var(--accent-color)] hover:text-[var(--accent-color)] aria-pressed:border-[var(--accent-color)] aria-pressed:text-[var(--accent-color)]`;
const NOTE = 'text-[12px] text-[var(--text-muted)] m-0 pt-3';

export function FreeSounds({ query, onQuery, word = null, onUse }) {
  const [words] = useState(() => wordsToSearch(word));
  const [answer, setAnswer] = useState({ state: 'idle', sounds: [], for: '' });
  const [busy, setBusy] = useState(null); // the sound being fetched, to hear or to use
  const [problem, setProblem] = useState(null);
  const asking = useRef(null);

  const search = useCallback(async (text) => {
    asking.current?.abort();
    const q = text.trim();
    setProblem(null);
    if (!q) { setAnswer({ state: 'idle', sounds: [], for: '' }); return; }
    const controller = new AbortController();
    asking.current = controller;
    setAnswer({ state: 'searching', sounds: [], for: q });
    try {
      const sounds = await searchFreeSounds(q, { signal: controller.signal });
      if (asking.current === controller) setAnswer({ state: 'done', sounds, for: q });
    } catch (err) {
      if (asking.current !== controller || err.name === 'AbortError') return;
      setAnswer({ state: 'idle', sounds: [], for: q });
      setProblem(err.message);
    }
  }, []);

  // Straight to an answer: what was typed, else the word this was opened from.
  useEffect(() => {
    const first = query.trim() || (word ? words[0] : '') || '';
    if (first) { onQuery(first); search(first); }
    return () => asking.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const act = async (sound, what) => {
    if (busy) return;
    setBusy(sound.id);
    setProblem(null);
    try {
      if (what === 'use') await onUse(sound);
      else if (!(await hearFreeSound(sound))) setProblem('That sound could not be played. Try another one.');
    } catch (err) {
      setProblem(err.message);
    }
    setBusy(null);
  };

  return (
    <>
      <form className="px-3 pt-2 shrink-0 flex gap-2" onSubmit={(e) => { e.preventDefault(); search(query); }}>
        <input
          id="free-sound-search" type="search" value={query} onChange={(e) => onQuery(e.target.value)}
          placeholder="What should it sound like?" aria-label="Search the free library" autoComplete="off" maxLength={100}
          className="flex-1 min-w-0 h-8 px-2.5 text-[12px] bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-sm)]
            text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-color)]"
        />
        <button
          type="submit" id="free-sound-go"
          className="h-8 px-3 text-[12px] font-bold rounded-[var(--radius-sm)] border border-[var(--accent-color)] bg-transparent text-[var(--accent-color)] cursor-pointer"
        >Search</button>
      </form>
      <div id="free-sound-list" className="flex-1 min-h-0 overflow-y-auto px-3 pb-3" aria-busy={answer.state === 'searching'}>
        {words.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-3" id="free-sound-words">
            <span className="text-[12px] text-[var(--text-muted)]">You say:</span>
            {words.map((w) => (
              <button key={w} type="button" className={CHIP} data-free-word={w} aria-pressed={answer.for === w} onClick={() => { onQuery(w); search(w); }}>{w}</button>
            ))}
          </div>
        )}
        {problem && <p role="alert" id="free-sound-problem" className="text-[12px] text-[var(--text-primary)] m-0 pt-3">{problem}</p>}
        {answer.state === 'searching' && <p className={NOTE} role="status">Searching for “{answer.for}”…</p>}
        {answer.state === 'done' && !answer.sounds.length && (
          <p className={NOTE} id="free-sound-none">Nothing free for “{answer.for}”. Try the thing that makes the noise: “cash register” rather than “money”.</p>
        )}
        {answer.sounds.length > 0 && (
          <ul className="list-none m-0 mt-3 p-1 flex flex-col gap-0.5 bg-[var(--bg-card)] border border-[var(--border-color)] rounded-[var(--radius-md)]">
            {answer.sounds.map((sound) => (
              <li key={sound.id} data-free-sound={sound.id} className="flex items-center gap-2 px-2 py-1.5 rounded-[var(--radius-sm)] hover:bg-[var(--bg-hover)]">
                <button
                  type="button" aria-label={`Play ${sound.name}`} data-free-hear={sound.id} disabled={!!busy} onClick={() => act(sound, 'hear')}
                  className="shrink-0 size-ctl-sm flex items-center justify-center rounded-full border border-[var(--border-color)] text-[var(--text-secondary)] bg-transparent cursor-pointer
                    hover:border-[var(--accent-color)] hover:text-[var(--accent-color)] disabled:opacity-50"
                >
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="5,3 19,12 5,21" /></svg>
                </button>
                <button
                  type="button" data-free-use={sound.id} disabled={!!busy} onClick={() => act(sound, 'use')} title={sound.by ? `${sound.name}, by ${sound.by}` : sound.name}
                  className="flex-1 min-w-0 text-left bg-transparent border-0 cursor-pointer p-0 text-[12px] text-[var(--text-primary)] truncate"
                >{sound.name}</button>
                <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
                  {busy === sound.id ? 'Getting it…' : sound.seconds != null ? `${sound.seconds.toFixed(1)}s` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
        {/* Under the results: on a phone the panel is short, and they come first. */}
        <p className={NOTE}>Real recordings, free to use in any video, paid ones too. No credit needed.</p>
      </div>
    </>
  );
}
