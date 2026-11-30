/**
 * THE AI'S LIST PASS (V2.8.6) — "here are five home office hacks… the first
 * one… my next one… another one is… and the last one": where each list is
 * announced, how many it promises, where each item starts and a short title
 * for its card. A language model reads MEANING, so an item said with no
 * marker at all, or a marker no rule lists ("my next one"), is still found;
 * and talk that only elaborates on an item is not mistaken for a new one.
 *
 * Same provider, key and model as the import's content analysis
 * (keywordAnalysisService.js: WHISPER_API_KEY, CAPTION_ANALYSIS_MODEL), the
 * same strict-schema request, the same index-only addressing (the model never
 * sees or returns a time). One small request per video, on demand.
 */
import { encodeTranscriptForModel } from './keywordAnalysisService.js';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';

const SYSTEM_PROMPT = `You find SPOKEN LISTS in a video transcript, for an editor that shows one card per list item.

You receive the transcript as "index:word" pairs in speaking order. Refer to words ONLY by these indexes.

A list is announced with a count — "here are 5 home office hacks", "three things you need", "two mistakes". For each announced list:
- "announceWordIndex": the index of the count word ("5", "three").
- "count": the number announced (2 to 10).
- "items": each item IN ORDER, at most "count" of them:
  - "wordIndex": the index where that item STARTS being said — its marker if it has one ("First", "Next", "My next one", "Another one", "Number three", "The last one") or the first word of the item itself when it has none.
  - "title": a short card title for the item, 1 to 3 words, taken from what is said ("Monitor stand", "Good lighting"). No numbers, no punctuation.
  - "position": which card the item is, 1 to "count". A number said decides it ("Fourth is…" is 4); "last", "finally" or "the last one" is "count"; an item with no number is the one after the previous item.

Rules:
- Talk that only explains or expands on the current item is NOT a new item. A new item starts where the speaker moves on to the next thing in the list.
- Find every item that is actually said, even with no marker ("My favourite is this…" can be an item); never invent items that are not said.
- A number that is not announcing a list ("I bought three chairs") is not a list.
- If there is no announced list, return {"lists": []}.

Output JSON only: {"lists":[{"announceWordIndex":<int>,"count":<int>,"items":[{"wordIndex":<int>,"title":"<string>","position":<int>}]}]}`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lists'],
  properties: {
    lists: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['announceWordIndex', 'count', 'items'],
        properties: {
          announceWordIndex: { type: 'integer' },
          count: { type: 'integer' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['wordIndex', 'title', 'position'],
              properties: { wordIndex: { type: 'integer' }, title: { type: 'string' }, position: { type: 'integer' } }
            }
          }
        }
      }
    }
  }
};

/**
 * Turns the model's answer into lists the editor can use — every index
 * checked against THIS transcript, items kept in speaking order and after
 * their announcement, titles trimmed to three words. Exported for tests.
 * @returns {{start:number, count:number, announce:string, items:{at:number,title:string,wordIndex:number}[], source:'ai'}[]}
 */
export function resolveAiLists(parsed, words) {
  const ws = Array.isArray(words) ? words : [];
  const ok = (i) => Number.isInteger(i) && i >= 0 && i < ws.length && Number.isFinite(Number(ws[i]?.start));
  return (Array.isArray(parsed?.lists) ? parsed.lists : [])
    .filter((l) => ok(l?.announceWordIndex) && Number.isInteger(l?.count) && l.count >= 2 && l.count <= 10)
    .map((l) => {
      let last = l.announceWordIndex;
      const items = (Array.isArray(l.items) ? l.items : [])
        .filter((it) => ok(it?.wordIndex) && it.wordIndex > l.announceWordIndex)
        .sort((a, b) => a.wordIndex - b.wordIndex)
        .filter((it) => { if (it.wordIndex <= last && it !== l.items[0]) return false; last = it.wordIndex; return true; })
        .slice(0, l.count)
        .map((it) => ({
          at: Number(ws[it.wordIndex].start),
          wordIndex: it.wordIndex,
          position: it.position,
          title: String(it.title || '').replace(/[^\p{L}\p{N}'\- ]/gu, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 3).join(' ').toUpperCase()
        }));
      // Each item on its card: the position the model gave ("the last one" is
      // the final card) while positions keep rising and leave room for the
      // items still to place; otherwise the card after the previous one.
      const slots = new Array(l.count).fill(null);
      let prev = 0;
      items.forEach(({ position, ...item }, k) => {
        const left = items.length - k - 1;
        const card = Number.isInteger(position) && position > prev && position <= l.count - left ? position : prev + 1;
        slots[card - 1] = item;
        prev = card;
      });
      const announce = ws.slice(l.announceWordIndex, l.announceWordIndex + 5).map((w) => w.word ?? w.text).join(' ');
      return { start: Number(ws[l.announceWordIndex].start), count: l.count, announce, items: slots, source: 'ai' };
    })
    .filter((l) => l.items.some(Boolean));
}

/** Asks the model. Resolves to the lists, or throws (no key, the provider failing). */
export async function analyzeLists(words) {
  const apiKey = process.env.WHISPER_API_KEY;
  const modelName = process.env.CAPTION_ANALYSIS_MODEL;
  if (!apiKey || !modelName) {
    const err = new Error('List analysis needs the analysis model to be configured on the server.');
    err.code = 'not_configured';
    throw err;
  }
  if (!Array.isArray(words) || words.length < 4) return [];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 40000);
  const request = (structured) => fetch(GROQ_CHAT_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: modelName,
      temperature: 0,
      response_format: structured ? { type: 'json_schema', json_schema: { name: 'spoken_lists', strict: true, schema: SCHEMA } } : { type: 'json_object' },
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: encodeTranscriptForModel(words) }]
    }),
    signal: controller.signal
  });
  try {
    let response = await request(true);
    if (!response.ok && response.status === 400) {
      const body = await response.text().catch(() => '');
      // A model without strict schemas: plain JSON mode, once.
      if (/response_format|json_schema|structured/i.test(body)) response = await request(false);
      else throw new Error(`The list analysis failed (${response.status}).`);
    }
    if (!response.ok) {
      const err = new Error(`The list analysis failed (${response.status}).`);
      if (response.status === 429) err.code = 'rate_limited';
      throw err;
    }
    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    return resolveAiLists(JSON.parse(content || '{}'), words);
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('The list analysis took too long.');
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
