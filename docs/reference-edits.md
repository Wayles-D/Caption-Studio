# What edited reels do, and where BHYND stands

From 16 finished edits collected as inspiration (December 2026), looked at frame
by frame. Their sound was not reviewed. A 17th, sent later, is about sound: it
recommends Epidemic Sound, which is free to search but needs a paid plan to use.
Four kinds: talking-head reels (4), podcast clips (2), documentary stories (3), and motion design, ads and tutorials (7).

## Already easy

| Seen in the references | In BHYND |
| --- | --- |
| Small plain words, big serif italic keyword | Editorial template |
| Words blur, rise or type in | Motion |
| Black and white or dimmed picture on a keyword | Focus flash |
| Highlighter, underline, circled word, icon by a word | Keyword marks and icons |
| Flash, blur, glitch, push, peel, wipe at a cut | Cut effects |
| Counters, charts, photo card, logo ending | Graphics |
| Closer shot on a keyword, a slow push, opening close | Camera moves (V2.9.46) |
| Captions, camera and cuts that belong together | Edit styles (V2.9.46) |
| Full-screen word card between shots | Word cards (V2.9.48) |
| Pictures thrown out round a word, or ringed about it | Picture burst (V2.9.51) |
| Video shrinks to a rounded card; split screen; small in the corner | Layouts (V2.9.52) |
| A real sound that matches the word (camera, cash, typing) | Automatic sounds, chosen from the whole library by what is said; the Free library tab for the rest (V2.9.56) |

## Possible, but too many steps

| Seen in the references | What it takes today |
| --- | --- |
| Word behind the speaker's head | One tap on the word (V2.9.54); it asks who only when several people are in the shot |
| Curved words round the speaker | Placing and curving each text |

## Not possible yet

A sticker outline round a person in the video (a picture can have one: Motion Studio, V2.9.85).

## Build order

By how many of the talking-head and podcast references use it, then by how much
work it saves:

1. Camera moves and edit styles. **Done, V2.9.46.**
2. Word cards: one tap turns a sentence into a full-screen card. **Done, V2.9.48.**
3. Picture burst: pick pictures, they fan out or ring round a word.
   **Done, V2.9.51.**
4. Layouts: video as a card, and split screen, one tap each. **Done, V2.9.52.**
5. Word behind the head without marking the person first. **Done, V2.9.54.**
6. Headline card with a highlighted line (**done, V2.9.87**); sticker outline (pictures: V2.9.85).
7. Motion blur, cursor and app window, grain and halftone. **Done in Motion Studio.**

Full ad-style motion design is left to Motion Studio: each piece is made by hand
for one product, so there is little for one click to repeat.

## Story edits (second batch, 15 videos, late December 2026)

Six are from one maker of story edits (a ship mystery, the first toothbrush, hand
washing, a car launch, a trial, a game release); nine are from others. Looked at
frame by frame; their sound was not reviewed. They are mostly still pictures made to
feel filmed, by the same few habits in all six:

| What they do | In BHYND |
| --- | --- |
| Cut-out people and things at different depths, the camera moving in, near things out of focus first | "Step into a picture" (V2.9.87) |
| A date, then a photo with a name thrown on a desk, sun through a window | "Date and photo" (V2.9.87) |
| A newspaper or a book page, the line highlighted as it is said | "Newspaper headline" (V2.9.87) |
| One word at a time, left hanging in space as the camera backs away | "Floating words" (V2.9.87) |
| One word on torn paper over a picture, circled or underlined by hand | "Torn paper word" (V2.9.87) |
| The footage on an old television or computer | "Old TV" (V2.9.87) |
| Colour drains from everything but the subject | In "Step into a picture"; Focus flash for the video |
| Darker edges, dust, texture on every surface | In every story scene |
| A line chart that draws itself, a counter | Graphics |

Still missing, in the order that would help most:

1. **Cutting the background out of a picture** in the app. Almost every shot in these
   edits is a cut-out; today the picture has to be cut out somewhere else first. The
   models that cut a person out of the video are already here.
2. **Moving from scene to scene**: the end of one flows into the next (a fast zoom, a
   spin, a circle opening, paper torn away). Today a story scene swings in, but the one
   before it just ends.
3. **Words that wait for the voice**: these scenes play at their own speed; the edits
   land each word as it is said. A voice made with ElevenLabs (V2.9.88) already
   comes with the time of every word, kept in Media as `voiceWords` for this.
4. **From a script to a set of scenes** ("Describe it" for a whole story).
5. Paper that crumples and unfolds; a camera that travels through one big set.

**Sound (V2.9.88).** A voice-over, sound effects and music are made from plain words on
the person's own ElevenLabs account ("Make it with ElevenLabs" in the Audio panel, "Make
one" in the sound library). Requests go from the browser straight to ElevenLabs, so a key
never reaches BHYND's server; it is kept for the visit, or on the device if asked. Rules:
`shared/elevenLabs.js`. Proof: `backend/test_elevenlabs.js`, `tests/e2e/elevenlabs.spec.js`.
