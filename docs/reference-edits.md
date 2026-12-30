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
| Pictures cut out of their background, with or without a paper edge | "Cut out the background", on any picture (V2.9.90) |
| Darker edges, dust, texture on every surface | In every story scene |
| A line chart that draws itself, a counter | Graphics |

What was missing after that batch, and where it stands:

1. **Moving from scene to scene**: the 3D scenes hand over to each other, the camera
   leaving one as it arrives in the next (V2.9.91). The older story scenes still just end.
2. **Words that wait for the voice**: done (V2.9.91), below.
3. **From a script to a set of scenes**: done (V2.9.91), below.
4. Paper that crumples and unfolds; a camera that travels through one big set. Not yet.

**A story from a script (V2.9.91).** "Make a story" (Home, or the Studio panel) takes a
script, a voice (ElevenLabs, a recording, or none) and pictures. It splits the script into
scenes, chooses a few words of each for the screen, puts a picture where its file name is
said, and shows the list so any of it can be changed before it is built. One Undo takes it
all back. It can start with no video at all, wide, tall or square. Rules: `shared/story.js`.

**Following the voice (V2.9.91).** A scene with "Follow the voice" on brings each word in as
it is said, and stays with the voice when either is moved. Times come from the voice
service, the captions, or, for a plain recording, its pauses (then they are close, not
exact). Rules: `shared/motionStudio/voice.js`.

**3D scenes (V2.9.91).** Pictures that stand on a floor and turn as they slide in, with a
reflection; a walk past a row of them; a still that starts to move; a cut-out in front of a
big word; words standing in the room; a screen; a wall of pictures; a quiet ending. Flat
pictures in a real 3D space with a real camera: the back of a person in a photo cannot be
shown. `shared/motionStudio/spaceScenes.js`.

**Moving collage (V2.9.92).** The other way to tell a story, and the first one offered: flat
colour, big words, cut-out pictures, and no movement twice in a row. Ten scenes: dive through
a word into a picture; a travel map; words the camera turns to read; words that stack up like
a poster; a cut-out beside slamming words; things pointed out on a picture; a rolling number;
pictures thrown on a pile; a picture made of strips or spinning in; a full stop to end on.
Each has a colour and a way to take over from the scene before (torn, a circle, a swing, a
side); the scene before stays under it for that half second. "Make a story" chooses them from
the script: places become one journey, a number (figures or words) rolls, "one coat, one
dress" is pointed out, "by ship, by train" gets a picture each. Rules:
`shared/motionStudio/collageScenes.js`, `shared/story.js`.

The map is inside the app, so it needs no service: coasts from Natural Earth (public domain),
1,110 places from GeoNames (CC BY 4.0, https://www.geonames.org). A place it does not know is
said under the box, never guessed. `shared/motionStudio/worldMap.js`.

Proof: `backend/test_story.js`, `backend/test_collage.js`, `tests/e2e/story.spec.js`.

**Sound (V2.9.88).** A voice-over, sound effects and music are made from plain words on
the person's own ElevenLabs account ("Make it with ElevenLabs" in the Audio panel, "Make
one" in the sound library). Requests go from the browser straight to ElevenLabs, so a key
never reaches BHYND's server; it is kept for the visit, or on the device if asked. Rules:
`shared/elevenLabs.js`. Proof: `backend/test_elevenlabs.js`, `tests/e2e/elevenlabs.spec.js`.

**Text that knows its size (V2.9.116).** In Motion Studio a text part can now have words that
look different (tap a word: colour, gradient, font, size, marker pen), a gradient across all
of it, a curve, or run along any shape's outline. Coming in can keep the line centred as it
grows and bring words in another colour. A square or circle can fit round its words or another
part, and a group can lay its parts out in a row or a column by their real size, so a chat
bubble, a button or a typed box never needs its width guessed. The same settings work in code:
`styles`, `gradient`, `bend`, `onPath`, `hug`, `row()`, `column()`. Rules:
`shared/motionStudio/typeset.js`, `shared/motionStudio/fit.js`. Proof:
`backend/test_motion_typeset.js`, `tests/e2e/motion-text-styles.spec.js`.

**Colour, glass and lines (V2.9.117).** A gradient can be a swirl round any middle, its colours
coming round up to eight times. A shape can be frosted glass: it softens the video and every part
under it, with a tint and a light on its rim, without the browser's own blur (Safari has none on a
canvas). An outline can carry a gradient along its length and thin to a point at either end, and
keeps both as it draws itself on. "Two colours" turns any picture, video or part into a dark and a
light colour of your choosing. In code: `type: "conic"`, `glass`, `stroke.gradient`,
`stroke.taperStart/End`, `looks.duotone`. Rules: `shared/motionStudio/glass.js`, `line.js`,
`gradient.js`, `looks.js`. Proof: `backend/test_motion_paint.js`, `tests/e2e/motion-paint.spec.js`.

**Several parts, pieces and curves (V2.9.118).** On the Motion Studio page a part is picked by
pressing it on the video, and several with Shift, a box dragged across them, or "Select several"
on a phone. Together they can be moved, lined up with each other or the frame, spaced evenly,
grouped, coloured, or given one animation a moment apart; a part being dragged catches on the
frame's and its neighbours' edges and middles. "Ready-made pieces" (chat bubble, conversation,
button, pointer, phone, card, search bar) go in with one press and stay editable; a pointer can be
told what to click; any picked parts can be kept as a piece of your own, on the device, for every
project. "Curves" on the timeline shows a setting as a line and shapes its speed by its handles.
Rules: `shared/motionStudio/arrange.js`, `pieces.js`, `graph.js`. Proof:
`backend/test_motion_arrange.js`, `tests/e2e/motion-arrange.spec.js`.

**What one word does (V2.9.120).** "Move a word" on a text part: tap a word, tap Stretch, Slice, Turn
into, Wave, Float, Shake, Beat or Colours; each choice plays the word itself. Stretch fills the room
the frame has, Turn into slides the letters both words share to their new places. When someone is
speaking, a move starts as its word is said, and one switch brings all the words in with the voice.
Rules: `shared/motionStudio/wordMoves.js`, `voice.js`. Proof: `backend/test_motion_word_moves.js`,
`tests/e2e/motion-word-moves.spec.js`.

**Explainer look (V2.9.122).** Five scenes in one paper look: a cut-out person, a photo on paper, a
picture gone from the wall (with a crowd, if wanted), a paper map, a chart. A scene can be moved by
hand: `scene.handmade = { fps, wobble }` shows a dozen pictures a second, each part shifted a hair
between them; `still: true` keeps a part out of it. Rules: `shared/motionStudio/handmade.js`,
`explainerScenes.js`. Proof: `backend/test_explainer.js`.

**Paper collage (V2.9.123).** From seven more references: newsprint wall, a torn strip (or round) of colour that can carry
a photo, one huge word wiped on, a full-colour cut-out in front of it, a line on a slip of paper. Three layers move at
their own depth and glide (`smooth`) while the paper moves in steps. Pen lines are drawn afresh all the time (`boil`).

**Pieces land, Pin board, Light (V2.9.124).** Up to eight cut-outs drop onto old paper with the camera close, then it pulls back
to all of them, a note on each. Photos taped to a wall and joined with string. Window light or one beam over any Explainer scene.
Inside a photo (V2.9.127): someone stands in a photo that fills the frame, they leave, the camera glides to one place and a
pen rings it. The second line is the turn: everything lands on it.
With a voice (V2.9.125) the highlighter waits until its words have been said, and a bar grows when its number is.
Camera (V2.9.126): two pictures to a shot, one to one and a half seconds a move, easing at both ends and drifting between, as measured in the references;
pictures are lowered on in half a second with their shadow closing under them.

## A teaching video with a talking head (one reference, late December 2026)

74 seconds, a new picture every 2 to 6 seconds, always one of two: his face filling the frame, or his
face in a rounded card along the bottom with a graphic above. One or two words of caption at a time,
between the two.

| What they do | In BHYND |
| --- | --- |
| Captions one or two words at a time, an italic serif for the key phrase | Yes |
| Face in a rounded card under a graphic | Yes, "Layouts" |
| Head and hands reaching out over the card's top edge | Not yet |
| Going back and forth between the face and the card by itself, at the right sentences | Not yet: each is placed by hand |
| A glowing curve that draws itself, dots on it, each named as it is said, the camera moving along it | Line chart only |
| Title in two faces, the second line in colour or on a block | By hand |
| Pages laid out in a grid, one after another; pictures shuffling round each other | Partly |
| Pale grid paper, black with a faint glow | By hand |

How it holds attention, in its own words: open in the middle of something, bring a contrast or a
shocking fact within ten seconds, then release and peak again, over and over, to the end.

## Nine short videos, frame by frame and word by word (end of December 2026)

Each was brought into BHYND, captioned there, and measured from its words and its cuts. Nothing of theirs is kept here.

| What they do | In BHYND |
| --- | --- |
| A list as labelled 3D blocks that fly in and stack as each is said | "Blocks stack up" (V2.9.133) |
| Labels joined by lines that draw themselves | "Ideas joined up" (V2.9.133) |
| Rings of pictures turning round a word, then the light goes out | "Pictures spin round" (V2.9.133) |
| Bands in the shape of a cut-out head, filling the frame | "Outlines spread out", and "Echo rings" on any part (V2.9.133) |
| Numbered points in an old computer window, diving from one to the next | "Points in a window" (V2.9.133) |
| A photo gets a drawn edge, then pieces arrive round it | "Photo grows" (V2.9.133) |
| A picture turned into a blueprint | "Line drawing" on any part (V2.9.133) |
| Pen marks that never sit still; paper and red tape | Yes, Explainer |
| A card over a blurred copy of the same video | Yes, Layouts |
| Small pictures or pills inside a line of words | "Words and pictures" (V2.9.134) |
| A logo drawn as an outline, then filled | "Logo draws itself", and "Draw its edge" on any part (V2.9.134) |
| A funnel, dominoes, a magnet, a ring that closes: 3D objects standing for an idea | Not yet |
| Round spots that melt into each other | "Melt into one", and "Melt together" on any group (V2.9.134) |

### How the nine hold people

- The first word is at 0.0 seconds in all nine, and the hook is over by about 3.
- Hooks used: a contradiction; "everyone can do this, few can do that"; "stop thinking..."; "look at this"; a question; a problem nobody tells you about.
- Sentences of 6 to 9 words, mostly; 145 to 195 words a minute (one fast tutorial: 237).
- A new picture every 2 to 5 seconds, and one thing on screen for one thing said.
- Something is left open before each part ends ("but that is not the craziest part"), so the next one matters.
- Threes ("rhythm, detail, taste"). Half a second to a second of quiet after the line that matters.
- One colour family from start to finish.
- One thing to do at the end.
- Weak spots: a sudden sell at the end, a last line that trails off, a list of thirteen that sags in the middle.

"Will people stay?" in "Make a story" checks a script for these (`shared/scriptCheck.js`): rules, not AI, and only advice.
Rules for the scenes: `shared/motionStudio/ideaScenes.js`, `looks.js`. Proof: `backend/test_ideas.js`, `tests/e2e/motion-ideas.spec.js`.
