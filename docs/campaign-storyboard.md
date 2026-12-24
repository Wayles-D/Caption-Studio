# BHYND campaign video: storyboard and motion gap list

Stage 1 of the motion work (24/12/2026). The goal: one campaign video for
BHYND, made by hand in BHYND itself (no AI), at the level of the motion edits
people see online. Every shot was checked against what the app can do today.
What it cannot do, or only in too many steps, becomes the motion work list.

## The footage

Your capture `VID_20260730_132313~2.mp4` (35 s, you talking to camera) holds
the whole story. The ad uses three lines from it:

| Line | Where in the capture |
| --- | --- |
| "...it's eating your time, and time is money" | 20.8 s to 22.95 s |
| "But then I also find myself doing the same, which is editing captions." | 25.95 s to 28.95 s |
| "Like I have to manually edit them, give it some sort of styles" | 29.0 s to 33.95 s |

Your other capture (`VID_20260728_165542.mp4`, "I hate the fact that I have to
waste time... when editing videos") is not used. A project can have only one
main video today (see gap 9).

## The video, shot by shot

9:16, about 20 seconds. A beat-driven music bed from the free library runs
throughout (it may need a credit line; we pick one before the final render).
Tagline: **"Edit less. Post more."** is a placeholder for you to replace.

**Status** says how each shot can be built today:
- **Ready:** it can be built today.
- **Too many steps:** possible, but a person would give up.
- **Not possible:** the app cannot do it yet.

| # | Time | What you see and hear | How it is built | Today |
| --- | --- | --- | --- | --- |
| 1 | 0.0 to 2.5 s | Black. A white dot pulses on a heartbeat thud, stretches into **BHYND**, and the letters land one after another with a little overshoot. They streak out with motion blur on a whoosh. | A scene at the start, a Motion Studio layer, sounds | **Too many steps** (letters one after another), **Not possible** (motion blur) |
| 2 | 2.5 to 4.65 s | You: "it's eating your time, and time is money". Words punch in one by one. A clock beside your head spins its hands fast on "time". **TIME IS MONEY** sits big behind your head. A cash register sound on "money". A slow camera push-in. | Captions, big word behind you, a Motion Studio clock, automatic sounds, camera move | **Ready** |
| 3 | 4.65 to 7.65 s | A glitch flash at the cut. "But then I also find myself doing the same, which is editing captions." **editing captions** turns red and is struck through. | Cut effect, keyword marks | **Ready** |
| 4 | 7.65 to 12.6 s | "Like I have to manually edit them, give it some sort of styles". Your video shrinks into a rounded card on the left. On the right, an editing window: a mouse pointer clicks style after style while a stopwatch races up. | Layouts, a Motion Studio window, the Counter graphic | **Not possible** (pointer, app window, icons as parts) |
| 5 | 12.6 to 13.6 s | The beat drops. A page peel, then four words slam in on four beats: **Captions. Motion. Sound. Colour.** | Transition, word cards | **Ready** (placed on the beats by hand) |
| 6 | 13.6 to 16.6 s | A circle becomes a play button, then a phone frame with your video playing inside. A colour sweep turns the flat picture into a graded look. Twelve sound-wave bars round the phone pump with the sound. | Motion Studio morph with the video inside, colour keyframes, sound bars | **Ready** (morph, checked in the app), **Not possible** (colour inside the frame, bars that follow the sound), **Too many steps** (twelve bars by hand) |
| 7 | 16.6 to 20.0 s | The BHYND logo builds in 3D, letters flipping as the camera glides past. The tagline types on under it. | Motion Studio | **Not possible** (3D), **Too many steps** (typing letter by letter) |

### What today's tools already give

A rough cut was built and exported in the real app on 24/12/2026: your clip
cut to the three lines, captions with coloured keywords, a Motion Studio
morph (circle, then play button, then phone frame), and the logo ending.

It is in `Downloads\BHYND campaign - rough cut with today's tools.mp4`. It
plays and exports without errors, and it looks like an ordinary captioned
clip, not an ad. The gaps below are the difference.

## The motion gap list

Ranked by how many shots need it, and how often the edits people share online
use it.

| # | What is missing | Needed in shots | Why it matters |
| --- | --- | --- | --- |
| 1 | **Text animator:** animate a word letter by letter or word by word, one after another, from the middle, at random, or typed on, with one setting instead of keys on every letter | 1, 7 | The base of most kinetic text online. Today each letter is its own part with its own keyframes (about 40 actions for one word). |
| 2 | **Repeater:** many copies of a part, each turned, moved, sized or delayed a little more (rings, bursts, bars, trails) | 6 | Twelve bars today means twelve parts keyed by hand. |
| 3 | **Motion blur** on fast moves | 1, 5, 7 | What makes motion look expensive rather than cheap. |
| 4 | **3D in Motion Studio:** parts at different depths, turned in 3D, and a camera that moves | 7 | Logo builds, card flips and fly-throughs. Captions have 3D; Motion Studio does not. |
| 5 | **Motion that follows the sound:** a size, height or brightness driven by how loud the sound is, or by the beats | 6 | Pulsing bars and words that hit with the music are everywhere online. |
| 6 | **Icons, pictures and drawn shapes as parts** (a mouse pointer, app icons, any shape from the icon library), plus a ready-made pointer-and-window piece | 4 | Tutorials and ads show an app being used. |
| 7 | **The video's colour inside Motion Studio:** the video in a shape shows raw, without the colour grade | 6 | It looks inconsistent next to the graded video around it. |
| 8 | **"Animate this":** turn any caption word, shape, picture or graphic into Motion Studio parts that keep their look | 1, 2 | Saves rebuilding something that is already on screen. |
| 9 | **More than one main video:** join clips one after another, each with its own sound (CapCut's main track) | none in this ad | A basic editing feature in its own right. Larger work: it changes how the export reads the source. Needs its own plan. |

Already good enough, so not on the list:
- curves (every easing, springs and custom curves exist);
- morphing;
- video inside shapes;
- masks;
- motion paths;
- word cards;
- big word behind you;
- camera moves;
- transitions;
- layouts;
- the Counter graphic.

## Proposed order (Stage 2)

One release each. Each one is checked by building the shot it was missing
for, in the real app.

| Release | What | Unblocks |
| --- | --- | --- |
| V2.9.62 | Text animator (gap 1) | Shots 1 and 7 (typing) |
| V2.9.63 | Repeater and motion that follows the sound (gaps 2 and 5) | Shot 6 bars |
| V2.9.64 | Motion blur, and the video's colour inside Motion Studio (gaps 3 and 7) | Shots 1, 5 and 6 |
| V2.9.65 | 3D parts and a moving camera in Motion Studio (gap 4) | Shot 7 |
| V2.9.66 | Icons, pictures and drawn shapes as parts, and a pointer-and-window piece; "Animate this" (gaps 6 and 8) | Shot 4 |

Then **Stage 3** builds the full video in the app and exports it. The project
is kept so it can be reopened and changed. Its best shots become ready-made
motions in the library.

Gap 9 (more than one main video) stays out of this series and gets its own
plan when you want it.

After that come the roadmap items you chose, in order:
1. beat-assisted editing;
2. subject flicker reveal;
3. text match cut;
4. surface tracking.

## Open questions

- **Tagline:** keep "Edit less. Post more." or give your own.
- **Music:** pick from the free library (credit line if its licence asks), or
  BHYND's own sounds only.
- **Gap 9:** the order above leaves more than one main video for later. Say if
  you want it sooner.
