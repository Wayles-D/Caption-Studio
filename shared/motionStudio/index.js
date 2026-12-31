/**
 * MOTION STUDIO (V2.10) — the scene engine behind high-end motion in BHYND:
 * a tree of nodes (shapes, text, letters, pictures, the video), every
 * property keyframable with any curve, shapes that morph, nodes that follow
 * paths, roll, mask and matte each other. One pure renderer, the same in the
 * preview and the export. See docs/motion-studio-plan.md.
 */
export { normalizeScene, evaluateScene, sceneMotionSpans, pointAlong, pathLength, NODE_KINDS } from './scene.js';
export { drawMotionScene } from './render.js';
export { normalizeMotionBlur, blurMoments, blurNeeded, blurSteps, BLUR_AMOUNTS, BLUR_QUALITIES, MOTION_BLUR_DEFAULTS } from './motionBlur.js';
export { normalizeParticles, particlesFromLook, liveParticles, particleState, particleSpan, PARTICLE_LOOKS, PARTICLE_SHAPES, PARTICLE_LIMITS } from './particles.js';
export { LOOKS, LOOK_DEFAULTS, looksAt } from './looks.js';
export { SHATTER_STYLES, SHATTER_DEFAULTS, SHATTER_LOOKS, shatterAt } from './shatter.js';
export { normalizeTextAnim, textUnits, unitStates, unitDelays, entryLength, textAnimSpans, TEXT_ANIM_STYLES, TEXT_ANIM_ORDERS, TEXT_ANIM_BY, TEXT_ANIM_DEFAULTS, TEXT_ANIM_GAPS } from './textAnim.js';
export { WORD_MOVES, ALL_WORDS, normalizeWordMoves } from './wordMoves.js';
export { evaluateProp, keys, isKeyframed, normalizeKeys, DEFAULT_KEY_EASING } from './props.js';
export { pathData, morphPath, specSize, boundsOfD } from './paths.js';
export { BLOCKS, addPiece, takePiece, readPiece } from './pieces.js';
export { createGlyphSource } from './glyphs.js';
export { fullStopToBall, shapeReveal, appWindowClicks } from './recipes.js';
export { EFFECT_SCENES } from './effectScenes.js';
export { FULL_SCENES, FULL_SCENE_FONT } from './fullScenes.js';
export { SPACE_SCENES, SPACE_SCENE_FONT, ROOMS } from './spaceScenes.js';
export { TABLE_SCENES, TABLE_SCENE_FONT } from './tableScenes.js';
export { ALIVE_SCENES } from './aliveScenes.js';
export { FILM_SCENES, FILM_SCENE_FONT } from './filmScenes.js';
export { AD_SCENES } from './adScenes.js';
export { COLLAGE_SCENES, COLLAGE_FONT, COLLAGE_COLOURS, ARRIVALS, ARRIVE } from './collageScenes.js';
export { placesIn, placeAt } from './worldMap.js';
export { followVoice, timesFor, cue, heardDuring, cleanHeard, plainWord, numbersIn, numberCue } from './voice.js';
export { STORY_SCENES, STORY_SCENE_FONT } from './storyScenes.js';
export { EXPLAINER_SCENES, EXPLAINER_FONT } from './explainerScenes.js';
export { IDEA_SCENES, IDEA_FONT } from './ideaScenes.js';
export { FLIGHT_SCENES, FLIGHT_FONT } from './flightScenes.js';
export { HANDMADE_DEFAULTS, normalizeHandmade, handmadeTime, handmadeShift } from './handmade.js';
export { gradientFor, GRADIENT_LOOKS, GRADIENT_DEFAULTS } from './gradient.js';
export { loadMotionCode, motionCodeReady, onMotionCodeReady, runExpression, checkExpression, runSceneScript, codeProblem, onCodeProblems } from './code.js';
export { MOTION_CODE_API, SCRIPT_EXAMPLES, EXPRESSION_EXAMPLES } from './codeApi.js';
