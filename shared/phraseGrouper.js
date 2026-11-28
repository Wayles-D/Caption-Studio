/**
 * Groups raw Word-level Whisper timestamps into coherent phrases (2-5 words).
 * Implements splits based on sentence punctuation, audio pauses, word targets, and character lengths.
 * Includes a robust fallback that synthesizes word-level timings from Segment-only payloads.
 * 
 * LENGTH (V2.5.1): 'short' (the default, above) or 'sentence' — Build up's
 * captions, which are meant to grow word by word over 2–3 lines, so they run
 * to the end of a sentence (or a clause, once it has a few words), a real
 * pause, or ~10 words, never 3 words in half a second (see SENTENCE below).
 * A word may carry its own `wordIndex` (the editor regrouping its live
 * captions); a jump in it — a caption deleted between — always splits.
 *
 * @param {object} whisperData - The JSON response parsed from the Whisper transcription.
 * @param {{ length?: 'short'|'sentence', lines?: 1|2|3 }} [options] - `lines`: Build up's line count.
 * @returns {Array<object>} Returns an array of phrase objects with text, start, end, and word items.
 */
export function groupWordsToPhrases(whisperData, { length = 'short', lines = 2 } = {}) {
  if (!whisperData || (!whisperData.text && !whisperData.segments && !Array.isArray(whisperData.words))) {
    throw new Error('Invalid Whisper response format: missing transcript, segments, or words.');
  }

  let words = [];

  // 1. Gather all words with timestamps
  if (Array.isArray(whisperData.words) && whisperData.words.length > 0) {
    words = whisperData.words;
  } else if (Array.isArray(whisperData.segments)) {
    const hasWordTimestamps = whisperData.segments.some(s => Array.isArray(s.words) && s.words.length > 0);
    
    if (hasWordTimestamps) {
      // Flatten words inside segments
      words = whisperData.segments.flatMap(s => s.words || []);
    } else {
      // FALLBACK: Segment-level timestamps only
      console.warn('[PhraseGrouper] Word-level timestamps missing. Synthesizing timings from segment intervals.');
      words = whisperData.segments.flatMap((segment) => {
        const segText = segment.text ? segment.text.trim() : '';
        if (!segText) return [];

        // Split on whitespace to get individual words
        const segmentWords = segText.split(/\s+/);
        const segmentStart = typeof segment.start === 'number' ? segment.start : 0;
        const segmentEnd = typeof segment.end === 'number' ? segment.end : segmentStart;
        const segmentDuration = Math.max(0, segmentEnd - segmentStart);
        
        const count = segmentWords.length;
        const wordDuration = count > 0 ? segmentDuration / count : 0;

        return segmentWords.map((wordStr, index) => ({
          word: wordStr,
          start: segmentStart + index * wordDuration,
          end: segmentStart + (index + 1) * wordDuration
        }));
      });
    }
  }

  if (words.length === 0) {
    console.warn('[PhraseGrouper] No word entries could be parsed from transcription.');
    return [];
  }

  const phrases = [];
  let currentPhraseWords = [];
  const indexOf = (w, i) => (Number.isInteger(w.wordIndex) ? w.wordIndex : i);
  if (length === 'sentence') return sanitizePhraseTimings(groupSentences(words, indexOf, linesOf(lines)));

  for (let i = 0; i < words.length; i++) {
    const w = words[i];

    const text = w.word || w.text || '';
    const start = typeof w.start === 'number' ? w.start : 0;
    // Ensure word duration sits above 0
    const end = typeof w.end === 'number' ? Math.max(w.end, start + 0.05) : start + 0.05;

    // Carry through AI keyword emphasis metadata (if present) so both the
    // frontend preview and the ASS writer can render it identically.
    currentPhraseWords.push({
      text,
      start,
      end,
      wordIndex: indexOf(w, i),
      isKeyword: !!w.isKeyword,
      confidence: w.confidence ?? null,
      source: w.source || null
    });

    const trimmedText = text.trim();
    // Check for terminal punctuation at the end of the word: . , ! ? ; : -
    const hasTerminalPunctuation = /[.,!?;:\-–—]$/.test(trimmedText);

    // Check for silent pauses between words (typically >0.25 seconds for creator rhythm)
    let hasSignificantPause = false;
    if (i < words.length - 1) {
      const nextWord = words[i + 1];
      const nextStart = typeof nextWord.start === 'number' ? nextWord.start : 0;
      if (nextStart - end > 0.25) {
        hasSignificantPause = true;
      }
    }

    // Smart line balancing: Max 3 words per phrase, but avoid 1-word orphan phrases if possible
    const limitReached = currentPhraseWords.length >= 3;

    // Character length rule: Target ~22 characters limit per phrase for mobile screen width
    const currentTextLength = currentPhraseWords.map(item => item.text.trim()).join(' ').length;
    const charLimitExceeded = currentTextLength >= 22;

    // Look-ahead check: If adding 1 more word creates an awkward 1-word orphan before a major break, adjust break
    const remainingWords = words.length - (i + 1);
    const isOrphanImpending = remainingWords === 1;

    const notNext = i < words.length - 1 && indexOf(words[i + 1], i + 1) !== indexOf(w, i) + 1;

    let shouldSplit = (
      hasTerminalPunctuation ||
      hasSignificantPause ||
      limitReached ||
      charLimitExceeded ||
      notNext ||
      i === words.length - 1
    );

    // Prevent orphan single-word phrase if we can absorb it into current phrase (when <= 4 words total)
    if (shouldSplit && !notNext && isOrphanImpending && currentPhraseWords.length === 2 && !hasTerminalPunctuation && !hasSignificantPause) {
      shouldSplit = false; // Hold split to absorb final 3rd word smoothly
    }

    // Trigger phrase split if boundary conditions are satisfied
    if (shouldSplit) {
      const phraseText = currentPhraseWords.map(item => item.text.trim()).join(' ');

      // Compute phrase start as minimum word start and end as maximum word end
      const wordStarts = currentPhraseWords.map(w => w.start).filter(s => typeof s === 'number' && !isNaN(s));
      const wordEnds = currentPhraseWords.map(w => w.end).filter(e => typeof e === 'number' && !isNaN(e));

      const calcStart = wordStarts.length > 0 ? Math.min(...wordStarts) : currentPhraseWords[0].start;
      const calcEnd = wordEnds.length > 0 ? Math.max(...wordEnds) : currentPhraseWords[currentPhraseWords.length - 1].end;

      // Apply automatic line balancing algorithm
      const lineBalancing = balancePhraseLines(currentPhraseWords);

      phrases.push({
        text: phraseText,
        start: calcStart,
        end: calcEnd,
        words: [...currentPhraseWords],
        lines: lineBalancing.lines,
        breakAfterIndices: lineBalancing.breakAfterIndices
      });
      currentPhraseWords = [];
    }
  }

  // Sanitize all phrases to guarantee strictly chronological, non-overlapping, and positive-duration events
  return sanitizePhraseTimings(phrases);
}

// Build up's captions (length 'sentence'): long enough to be seen growing,
// never crowded. How many LINES a caption may take is the creator's choice
// (Animate → Build up → Lines: 1, 2 or 3; 2 by default) — a 9-word, 4-line
// block at a creator's font size read as a wall of text.
const SENTENCE = {
  // Per line of a phone-width caption at a creator's usual size.
  lineChars: 19,
  lineWords: 3.5,
  // A comma, semicolon, colon or dash ends a caption only once it has this
  // many words — "Recently or previously," is a caption; "So," is not.
  clauseWords: 3,
  // A pause this long ends a caption (the short captions split at 0.25s:
  // a breath mid-sentence must not cut a growing line in two).
  pauseSeconds: 0.7
};
export const BUILD_UP_LINES = [1, 2, 3];
const linesOf = (n) => (BUILD_UP_LINES.includes(Number(n)) ? Number(n) : 2);

/**
 * Build up's grouping: first into natural units — a sentence, a clause once
 * it has a few words, up to a real pause or a deleted caption — then any unit
 * too long for its lines is cut into EVEN chunks (9 words on two lines:
 * 5 + 4, never 7 + a stray 2-word caption that flashes by).
 */
function groupSentences(rawWords, indexOf, lineCount) {
  const maxWords = Math.max(2, Math.round(SENTENCE.lineWords * lineCount));
  const maxChars = SENTENCE.lineChars * lineCount;
  const words = rawWords.map((w, i) => {
    const start = typeof w.start === 'number' ? w.start : 0;
    return {
      text: w.word || w.text || '',
      start,
      end: typeof w.end === 'number' ? Math.max(w.end, start + 0.05) : start + 0.05,
      wordIndex: indexOf(w, i),
      isKeyword: !!w.isKeyword,
      confidence: w.confidence ?? null,
      source: w.source || null
    };
  });
  const units = [];
  let unit = [];
  words.forEach((w, i) => {
    unit.push(w);
    const next = words[i + 1];
    const t = w.text.trim();
    const ends = !next
      || /[.!?…]["')\]]*$/.test(t)
      || (unit.length >= SENTENCE.clauseWords && /[,;:\-–—]$/.test(t))
      || next.start - w.end > SENTENCE.pauseSeconds
      || next.wordIndex !== w.wordIndex + 1;
    if (ends) { units.push(unit); unit = []; }
  });

  const phrases = [];
  units.forEach((u) => {
    const chars = u.map((w) => w.text.trim()).join(' ').length;
    const pieces = Math.max(1, Math.ceil(u.length / maxWords), Math.ceil(chars / maxChars));
    const size = Math.ceil(u.length / pieces);
    for (let k = 0; k < u.length; k += size) {
      const chunk = u.slice(k, k + size);
      const { lines, breakAfterIndices } = wrapSentenceLines(chunk, lineCount);
      phrases.push({
        text: chunk.map((w) => w.text.trim()).join(' '),
        start: Math.min(...chunk.map((w) => w.start)),
        end: Math.max(...chunk.map((w) => w.end)),
        words: chunk,
        lines,
        breakAfterIndices
      });
    }
  });
  return phrases;
}

/**
 * Line breaks for a sentence-length caption: as few lines as it needs, up to
 * `maxLines`, as EVEN as the words allow (the split whose longest line is
 * shortest) — a tidy block, never a long first line and a stray last word.
 */
export function wrapSentenceLines(words, maxLines = 2) {
  const texts = (words || []).map((w) => (w.text || w.word || '').trim());
  const full = texts.join(' ');
  const count = Math.min(linesOf(maxLines), texts.length, Math.max(1, Math.ceil(full.length / SENTENCE.lineChars)));
  if (count <= 1) return { lines: [full], breakAfterIndices: [] };
  const len = (from, to) => texts.slice(from, to).join(' ').length;
  // best[k][i]: the shortest possible longest line, words i.. on k lines.
  const n = texts.length;
  const best = Array.from({ length: count + 1 }, () => new Array(n + 1).fill(Infinity));
  const cut = Array.from({ length: count + 1 }, () => new Array(n + 1).fill(-1));
  best[0][n] = 0;
  for (let k = 1; k <= count; k++) {
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j <= n - (k - 1); j++) {
        const worst = Math.max(len(i, j), best[k - 1][j]);
        if (worst < best[k][i]) { best[k][i] = worst; cut[k][i] = j; }
      }
    }
  }
  const breakAfterIndices = [];
  const lines = [];
  for (let k = count, i = 0; k > 0; k--) {
    const j = cut[k][i];
    lines.push(texts.slice(i, j).join(' '));
    if (j < n) breakAfterIndices.push(j - 1);
    i = j;
  }
  return { lines, breakAfterIndices };
}

/**
 * Computes optimal line breaks for a phrase to balance line character lengths visually.
 * Prevents orphan short words on separate lines (e.g. balances "This is a very long sentence" to 2 balanced lines).
 * 
 * @param {Array<object>} words - Array of word objects in the phrase.
 * @returns {object} { lines: Array<string>, breakAfterIndices: Array<number> }
 */
export function balancePhraseLines(words) {
  if (!Array.isArray(words) || words.length === 0) {
    return { lines: [''], breakAfterIndices: [] };
  }

  const wordTexts = words.map(w => (w.text || w.word || '').trim());
  
  // Single word or short phrase fits on 1 line
  if (words.length <= 3) {
    const fullText = wordTexts.join(' ');
    if (fullText.length < 24) {
      return { lines: [fullText], breakAfterIndices: [] };
    }
  }

  // Multi-word phrase requiring balanced line split
  let bestSplitIndex = -1;
  let minDiff = Infinity;

  // Try split points between index 0 and words.length - 2
  for (let i = 0; i < wordTexts.length - 1; i++) {
    const line1 = wordTexts.slice(0, i + 1).join(' ');
    const line2 = wordTexts.slice(i + 1).join(' ');
    const diff = Math.abs(line1.length - line2.length);

    if (diff < minDiff) {
      minDiff = diff;
      bestSplitIndex = i;
    }
  }

  if (bestSplitIndex !== -1 && wordTexts.length > 2 && minDiff < 15) {
    const line1 = wordTexts.slice(0, bestSplitIndex + 1).join(' ');
    const line2 = wordTexts.slice(bestSplitIndex + 1).join(' ');
    return {
      lines: [line1, line2],
      breakAfterIndices: [bestSplitIndex]
    };
  }

  return {
    lines: [wordTexts.join(' ')],
    breakAfterIndices: []
  };
}


/**
 * Sanitizes phrase and word timestamps to ensure fault tolerance.
 * Automatically repairs inverted, NaN, overlapping, or zero-duration phrase bounds without throwing errors.
 * 
 * @param {Array<object>} phrases - Array of phrase objects.
 * @param {number} minDuration - Minimum phrase duration in seconds (default: 0.15s = 150ms).
 * @returns {Array<object>} Sanitized phrase objects.
 */
export function sanitizePhraseTimings(phrases, minDuration = 0.15) {
  if (!Array.isArray(phrases) || phrases.length === 0) {
    return [];
  }

  let prevEnd = 0;

  phrases.forEach((phrase, idx) => {
    const origStart = phrase.start;
    const origEnd = phrase.end;
    let repaired = false;
    const reasons = [];

    // 1. Sanitize base start / end numerical validity
    let start = typeof phrase.start === 'number' && !isNaN(phrase.start) && phrase.start >= 0 ? phrase.start : prevEnd;
    let end = typeof phrase.end === 'number' && !isNaN(phrase.end) ? phrase.end : start + minDuration;

    if (start !== origStart || end !== origEnd) {
      repaired = true;
      reasons.push(`Non-numerical or negative bounds (${origStart}, ${origEnd})`);
    }

    // 2. Compute minimum start and maximum end from inner words array
    if (Array.isArray(phrase.words) && phrase.words.length > 0) {
      const validWordStarts = phrase.words.map(w => w.start).filter(s => typeof s === 'number' && !isNaN(s));
      const validWordEnds = phrase.words.map(w => w.end).filter(e => typeof e === 'number' && !isNaN(e));

      if (validWordStarts.length > 0) {
        const minWordStart = Math.min(...validWordStarts);
        if (minWordStart < start) {
          repaired = true;
          reasons.push(`Adjusted start to minimum word start (${minWordStart.toFixed(3)}s)`);
          start = minWordStart;
        }
      }
      if (validWordEnds.length > 0) {
        const maxWordEnd = Math.max(...validWordEnds);
        if (maxWordEnd > end) {
          repaired = true;
          reasons.push(`Adjusted end to maximum word end (${maxWordEnd.toFixed(3)}s)`);
          end = maxWordEnd;
        }
      }
    }

    // 3. Prevent overlapping with preceding phrase
    if (idx > 0 && start < prevEnd) {
      repaired = true;
      reasons.push(`Overlapped with previous phrase end (${prevEnd.toFixed(3)}s); start shifted forward`);
      start = prevEnd;
    }

    // 4. Auto-extend end if end <= start
    if (end <= start) {
      repaired = true;
      const calcNewEnd = start + minDuration;
      reasons.push(`End time (${end.toFixed(3)}s) <= start time (${start.toFixed(3)}s); auto-extended to ${calcNewEnd.toFixed(3)}s`);
      end = calcNewEnd;
    }

    // Assign sanitized bounds
    phrase.start = start;
    phrase.end = end;
    prevEnd = end;

    // 5. Sanitize internal word timestamps to stay within phrase bounds and prevent negative karaoke durations
    if (Array.isArray(phrase.words) && phrase.words.length > 0) {
      let wordCursor = start;
      const totalWords = phrase.words.length;
      const totalDur = Math.max(minDuration, end - start);
      const defaultWordDur = totalDur / totalWords;

      phrase.words.forEach((w) => {
        let wStart = typeof w.start === 'number' && !isNaN(w.start) ? w.start : wordCursor;
        let wEnd = typeof w.end === 'number' && !isNaN(w.end) ? w.end : wStart + defaultWordDur;

        // Clamp word to phrase bounds
        if (wStart < wordCursor) wStart = wordCursor;
        if (wStart >= end) wStart = Math.max(start, end - 0.05);

        if (wEnd <= wStart) wEnd = wStart + 0.05;
        if (wEnd > end) wEnd = end;

        w.start = wStart;
        w.end = wEnd;
        wordCursor = wEnd;
      });
    }

    // Log detailed warning whenever a timing repair is performed
    if (repaired) {
      console.warn(
        `[SubtitleSanitizer] WARNING: Repaired timeline bounds for phrase "${phrase.text}" (Index ${idx}): ` +
        `original [${typeof origStart === 'number' ? origStart.toFixed(3) : origStart}s, ${typeof origEnd === 'number' ? origEnd.toFixed(3) : origEnd}s] -> ` +
        `corrected [${start.toFixed(3)}s, ${end.toFixed(3)}s]. Repair Reasons: ${reasons.join('; ')}`
      );
    }
  });

  return phrases;
}

