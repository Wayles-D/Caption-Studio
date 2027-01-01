/**
 * BHYND Font Registry — the single source of truth for every font
 * bundled with the project. Both the HTML/CSS preview and the ASS/FFmpeg
 * export resolve fonts exclusively through this registry; neither renderer
 * hardcodes a font name or depends on a font already installed on the OS or
 * production server.
 *
 * The actual font files live flat inside backend/fonts/ (served statically
 * to the browser at /fonts/*, and pointed at by libass via the ASS
 * `fontsdir` option — see backend/utils/ffmpeg.js and backend/server.js).
 * Files MUST stay flat (no subdirectories): empirically verified that
 * libass's `fontsdir` loader does not recurse into subdirectories — it
 * calls fopen() directly on each directory entry, so a font placed in a
 * subfolder is silently never loaded. Per-family license/provenance docs can
 * still live in their own subfolder (backend/fonts/licences/);
 * only the font binaries themselves must be flat.
 *
 * `familyName` is the exact name that must resolve via the font's own
 * internal name-table metadata (verified per-file, not assumed from
 * filename) — this is what both the ASS `Fontname`/`\fn` value and the CSS
 * `font-family` value must be, with NO fallback list appended on either
 * side: ASS only supports a single family name, and preview must match
 * export exactly for WYSIWYG, so CSS intentionally does not append a
 * generic fallback stack either (a silent CSS-only substitution would look
 * like it "still works" while quietly breaking parity with the export).
 * "Never fail" is guaranteed by this registry's OWN resolution/fallback
 * logic always returning a bundled, real font — not by leaning on the
 * browser's or libass's own fallback behavior.
 *
 * To add a new font: drop the file flat into backend/fonts/ and add one
 * entry below. No renderer code needs to change.
 */

export const FONT_CATEGORY = {
  SANS: 'sans',
  SERIF: 'serif',
  DISPLAY: 'display',
  SCRIPT: 'script'
};

// Each font's supported "faces" (regular/italic/bold/...). Every face maps to
// one real bundled file and the exact family name that file's own metadata
// resolves under. A face's family name is NOT always the same as the font's
// displayName: some weight files register their OWN distinct legacy family
// (verified per-file via each file's name table), which is why every face
// needs its own explicit familyName rather than assuming one for the whole font.
export const FONT_REGISTRY = {
  poppins: {
    displayName: 'Poppins',
    category: FONT_CATEGORY.SANS,
    faces: {
      regular: { file: 'Poppins-Regular.ttf', familyName: 'Poppins' },
      italic: { file: 'Poppins-Italic.ttf', familyName: 'Poppins', italic: true },
      bold: { file: 'Poppins-Bold.ttf', familyName: 'Poppins', bold: true },
      medium: { file: 'Poppins-Medium.ttf', familyName: 'Poppins Medium' },
      semibold: { file: 'Poppins-SemiBold.ttf', familyName: 'Poppins SemiBold' }
    }
  },
  // Newsreader at its heaviest display cut (V2.9.141, OFL): the serif of the
  // Pen, Editorial and Chrome looks. One still cut of each, made from its
  // variable files, under a name of its own.
  newsreader: {
    displayName: 'Newsreader',
    heavy: true,
    category: FONT_CATEGORY.SERIF,
    faces: {
      regular: { file: 'NewsreaderHeavy-Regular.ttf', familyName: 'Newsreader Heavy' },
      italic: { file: 'NewsreaderHeavy-Italic.ttf', familyName: 'Newsreader Heavy', italic: true },
      bold: { file: 'NewsreaderHeavy-Regular.ttf', familyName: 'Newsreader Heavy' },
      ultraboldItalic: { file: 'NewsreaderHeavy-Italic.ttf', familyName: 'Newsreader Heavy', italic: true }
    }
  },
  montserrat: {
    displayName: 'Montserrat',
    category: FONT_CATEGORY.SANS,
    faces: { regular: { file: 'Montserrat.ttf', familyName: 'Montserrat' } }
  },
  bebasNeue: {
    displayName: 'Bebas Neue',
    category: FONT_CATEGORY.DISPLAY,
    faces: { regular: { file: 'BebasNeue-Regular.ttf', familyName: 'Bebas Neue' } }
  },
  inter: {
    displayName: 'Inter',
    category: FONT_CATEGORY.SANS,
    faces: { regular: { file: 'Inter.ttf', familyName: 'Inter' } }
  },
  // Instrument Sans (SIL Open Font License), a little narrow: what the 3D scenes are set in (V2.9.91).
  // Two still cuts made from its variable file, so its letters measure the same in the preview and the export.
  instrumentSansNarrow: {
    displayName: 'Instrument Sans Narrow',
    category: FONT_CATEGORY.SANS,
    faces: {
      regular: { file: 'InstrumentSansNarrow-Regular.ttf', familyName: 'Instrument Sans Narrow' },
      bold: { file: 'InstrumentSansNarrow-Bold.ttf', familyName: 'Instrument Sans Narrow', bold: true }
    }
  },
  outfit: {
    displayName: 'Outfit',
    category: FONT_CATEGORY.SANS,
    faces: { regular: { file: 'Outfit.ttf', familyName: 'Outfit' } }
  },
  plusJakartaSans: {
    displayName: 'Plus Jakarta Sans',
    category: FONT_CATEGORY.SANS,
    faces: { regular: { file: 'PlusJakartaSans.ttf', familyName: 'Plus Jakarta Sans' } }
  },
  spaceGrotesk: {
    displayName: 'Space Grotesk',
    category: FONT_CATEGORY.SANS,
    faces: { regular: { file: 'SpaceGrotesk.ttf', familyName: 'Space Grotesk' } }
  },
  anton: {
    displayName: 'Anton',
    heavy: true,
    category: FONT_CATEGORY.DISPLAY,
    faces: { regular: { file: 'Anton-Regular.ttf', familyName: 'Anton' } }
  },
  leagueSpartan: {
    displayName: 'League Spartan',
    category: FONT_CATEGORY.DISPLAY,
    faces: { regular: { file: 'LeagueSpartan.ttf', familyName: 'League Spartan' } }
  },
  archivoBlack: {
    displayName: 'Archivo Black',
    heavy: true,
    category: FONT_CATEGORY.DISPLAY,
    faces: { regular: { file: 'ArchivoBlack-Regular.ttf', familyName: 'Archivo Black' } }
  },
  lilitaOne: {
    displayName: 'Lilita One',
    category: FONT_CATEGORY.DISPLAY,
    faces: { regular: { file: 'LilitaOne-Regular.ttf', familyName: 'Lilita One' } }
  },
  lexend: {
    displayName: 'Lexend',
    category: FONT_CATEGORY.SANS,
    faces: { regular: { file: 'Lexend.ttf', familyName: 'Lexend' } }
  },
  rubik: {
    displayName: 'Rubik',
    category: FONT_CATEGORY.SANS,
    faces: { regular: { file: 'Rubik.ttf', familyName: 'Rubik' } }
  },
  caveat: {
    displayName: 'Caveat',
    category: FONT_CATEGORY.SCRIPT,
    faces: { regular: { file: 'Caveat.ttf', familyName: 'Caveat' } }
  },
  kalam: {
    displayName: 'Kalam',
    category: FONT_CATEGORY.SCRIPT,
    faces: { regular: { file: 'Kalam-Regular.ttf', familyName: 'Kalam' } }
  },
  pacifico: {
    displayName: 'Pacifico',
    category: FONT_CATEGORY.SCRIPT,
    faces: { regular: { file: 'Pacifico-Regular.ttf', familyName: 'Pacifico' } }
  },
  greatVibes: {
    displayName: 'Great Vibes',
    category: FONT_CATEGORY.SCRIPT,
    faces: { regular: { file: 'GreatVibes-Regular.ttf', familyName: 'Great Vibes' } }
  },

  // V2.9.141: free to use in a paid app (SIL Open Font or Apache licence; the
  // licence texts are in backend/fonts/licences/, which must travel with them).
  leagueGothic: { displayName: 'League Gothic', category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'LeagueGothic.ttf', familyName: 'League Gothic' } } },
  barlowCondensed: { displayName: 'Barlow Condensed', heavy: true, category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'BarlowCondensed-ExtraBold.ttf', familyName: 'Barlow Condensed ExtraBold' }, italic: { file: 'BarlowCondensed-ExtraBoldItalic.ttf', familyName: 'Barlow Condensed ExtraBold', italic: true } } },
  bigShoulders: { displayName: 'Big Shoulders', heavy: true, category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'BigShoulders-Black.ttf', familyName: 'Big Shoulders Black' } } },
  oswald: { displayName: 'Oswald', category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'Oswald.ttf', familyName: 'Oswald' } } },
  archivoWide: { displayName: 'Archivo Wide', heavy: true, category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'ArchivoWide-Black.ttf', familyName: 'Archivo Wide' } } },
  unbounded: { displayName: 'Unbounded', category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'Unbounded.ttf', familyName: 'Unbounded' } } },
  syne: { displayName: 'Syne', category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'Syne.ttf', familyName: 'Syne' } } },
  urbanist: { displayName: 'Urbanist', category: FONT_CATEGORY.SANS, faces: { regular: { file: 'Urbanist.ttf', familyName: 'Urbanist' }, italic: { file: 'Urbanist-Italic.ttf', familyName: 'Urbanist', italic: true } } },
  sora: { displayName: 'Sora', category: FONT_CATEGORY.SANS, faces: { regular: { file: 'Sora.ttf', familyName: 'Sora' } } },
  hankenGrotesk: { displayName: 'Hanken Grotesk', category: FONT_CATEGORY.SANS, faces: { regular: { file: 'HankenGrotesk.ttf', familyName: 'Hanken Grotesk' } } },
  bricolage: { displayName: 'Bricolage Grotesque', heavy: true, category: FONT_CATEGORY.SANS, faces: { regular: { file: 'BricolageGrotesque-ExtraBold.ttf', familyName: 'Bricolage Grotesque Heavy' } } },
  instrumentSerif: { displayName: 'Instrument Serif', category: FONT_CATEGORY.SERIF, faces: { regular: { file: 'InstrumentSerif-Regular.ttf', familyName: 'Instrument Serif' }, italic: { file: 'InstrumentSerif-Italic.ttf', familyName: 'Instrument Serif', italic: true } } },
  gloock: { displayName: 'Gloock', category: FONT_CATEGORY.SERIF, faces: { regular: { file: 'Gloock-Regular.ttf', familyName: 'Gloock' } } },
  frauncesSoft: { displayName: 'Fraunces Soft', heavy: true, category: FONT_CATEGORY.SERIF, faces: { regular: { file: 'FrauncesSoft-Black.ttf', familyName: 'Fraunces Soft' } } },
  luckiestGuy: { displayName: 'Luckiest Guy', heavy: true, category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'LuckiestGuy-Regular.ttf', familyName: 'Luckiest Guy' } } },
  bangers: { displayName: 'Bangers', heavy: true, category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'Bangers-Regular.ttf', familyName: 'Bangers' } } },
  titanOne: { displayName: 'Titan One', heavy: true, category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'TitanOne-Regular.ttf', familyName: 'Titan One' } } },
  shrikhand: { displayName: 'Shrikhand', heavy: true, category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'Shrikhand-Regular.ttf', familyName: 'Shrikhand' } } },
  permanentMarker: { displayName: 'Permanent Marker', heavy: true, category: FONT_CATEGORY.SCRIPT, faces: { regular: { file: 'PermanentMarker-Regular.ttf', familyName: 'Permanent Marker' } } },
  satisfy: { displayName: 'Satisfy', category: FONT_CATEGORY.SCRIPT, faces: { regular: { file: 'Satisfy-Regular.ttf', familyName: 'Satisfy' } } },
  homemadeApple: { displayName: 'Homemade Apple', category: FONT_CATEGORY.SCRIPT, faces: { regular: { file: 'HomemadeApple-Regular.ttf', familyName: 'Homemade Apple' } } },
  reenieBeanie: { displayName: 'Reenie Beanie', category: FONT_CATEGORY.SCRIPT, faces: { regular: { file: 'ReenieBeanie.ttf', familyName: 'Reenie Beanie' } } },
  specialElite: { displayName: 'Special Elite', category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'SpecialElite-Regular.ttf', familyName: 'Special Elite' } } },
  spaceMono: { displayName: 'Space Mono', category: FONT_CATEGORY.DISPLAY, faces: { regular: { file: 'SpaceMono-Regular.ttf', familyName: 'Space Mono' }, bold: { file: 'SpaceMono-Bold.ttf', familyName: 'Space Mono', bold: true } } }
};

/**
 * The picker's groups, and which fonts are in each, best first. A font that is
 * in none is under "More".
 */
const FONT_GROUPS = [
  ['Clean', ['montserrat', 'poppins', 'inter', 'outfit', 'plusJakartaSans', 'urbanist', 'sora', 'hankenGrotesk', 'lexend', 'rubik', 'spaceGrotesk', 'instrumentSansNarrow']],
  ['Bold', ['archivoBlack', 'bricolage', 'leagueSpartan', 'archivoWide', 'unbounded', 'syne']],
  ['Tall', ['anton', 'bebasNeue', 'oswald', 'barlowCondensed', 'bigShoulders', 'leagueGothic']],
  ['Serif', ['newsreader', 'instrumentSerif', 'gloock', 'frauncesSoft']],
  ['Handwritten', ['caveat', 'permanentMarker', 'satisfy', 'homemadeApple', 'reenieBeanie', 'kalam', 'pacifico', 'greatVibes']],
  ['Fun and retro', ['lilitaOne', 'luckiestGuy', 'titanOne', 'bangers', 'shrikhand', 'specialElite', 'spaceMono']]
];

/**
 * FONTS TAKEN OUT (V2.9.141): trial, demo, personal-use and unlicensed files,
 * which an app people pay for cannot give out. A project that used one is
 * drawn in the closest free font: its name here, as chosen or as the file
 * called itself.
 */
const RETIRED_FONTS = {
  'pp editorial new': 'Newsreader', 'pp editorial new ultrabold': 'Newsreader', 'druk wide': 'Anton', 'druk bold trial': 'Anton',
  'avant garde': 'Urbanist', 'avantgarde bk bt': 'Urbanist', 'ketchup manis': 'Fraunces Soft', 'ketchup manis demo': 'Fraunces Soft',
  tempting: 'Great Vibes', dominates: 'League Gothic', goldnic: 'League Gothic', pocity: 'Barlow Condensed'
};
/** A font's name today: itself, or what a retired one became. */
export function currentFontName(name) {
  return RETIRED_FONTS[normalizeDisplayName(name)] || name;
}

// Fallback order when a requested font isn't registered: Poppins is the true
// always-bundled terminal fallback. Export never fails and never silently
// substitutes an arbitrary system font.
export const DEFAULT_FONT_KEY = 'poppins';

function normalizeDisplayName(name) {
  if (!name || typeof name !== 'string') return '';
  return name.replace(/['"]/g, '').split(',')[0].trim().toLowerCase();
}

/**
 * Finds a registry entry by its display name (case-insensitive, tolerant of
 * quoted/CSS-fallback-list strings — but the resolved value itself is always
 * a single bare name, never a list). Returns null if not registered.
 */
export function findFontByDisplayName(name) {
  const clean = normalizeDisplayName(currentFontName(name));
  if (!clean) return null;
  const key = Object.keys(FONT_REGISTRY).find((k) => FONT_REGISTRY[k].displayName.toLowerCase() === clean);
  return key ? { key, ...FONT_REGISTRY[key] } : null;
}

/**
 * Whether a font's one weight is already as heavy as it gets (`heavy` above).
 * Asked for bold, it is drawn as it is: thickened further, its letters close
 * up and run together (V2.9.46).
 */
export function isHeavyFont(name) {
  return !!findFontByDisplayName(name)?.heavy;
}

/**
 * Resolves a requested font-family display name + desired face ('regular',
 * 'italic', 'bold', 'medium', 'semibold', ...) to the exact bundled file and
 * resolvable family name, with graceful multi-level fallback:
 *   1. requested font's requested face
 *   2. requested font's 'regular' face (if the specific face isn't bundled)
 *   3. the default font's (Poppins) requested face
 *   4. the default font's 'regular' face
 * This never returns null and never points at a system font — the single
 * place both the CSS preview and ASS export resolve a font face from, so
 * they can never disagree.
 *
 * @param {string} requestedName - Display name as typed/selected by the user.
 * @param {string} [face='regular'] - Desired face key.
 * @returns {{key: string, displayName: string, familyName: string, file: string, italic: boolean, bold: boolean, usedFallback: boolean}}
 */
export function resolveFontFace(requestedName, face = 'regular') {
  const requested = findFontByDisplayName(requestedName);
  const fallbackFont = { key: DEFAULT_FONT_KEY, ...FONT_REGISTRY[DEFAULT_FONT_KEY] };

  const attempt = (fontEntry, faceKey) => (fontEntry?.faces ? fontEntry.faces[faceKey] : null);

  let fontEntry = requested;
  let usedFallback = !requested;
  let faceEntry = attempt(fontEntry, face);

  if (!faceEntry && fontEntry) {
    faceEntry = attempt(fontEntry, 'regular');
    usedFallback = usedFallback || face !== 'regular';
  }
  if (!faceEntry) {
    fontEntry = fallbackFont;
    usedFallback = true;
    faceEntry = attempt(fontEntry, face) || attempt(fontEntry, 'regular');
  }

  return {
    key: fontEntry.key,
    displayName: fontEntry.displayName,
    familyName: faceEntry.familyName,
    file: faceEntry.file,
    italic: !!faceEntry.italic,
    bold: !!faceEntry.bold,
    usedFallback
  };
}

/**
 * Resolves a requested font-family string to the exact CSS font-family value
 * to use — the bare registered family name only, deliberately with NO
 * fallback list appended (see module doc comment for why).
 */
export function resolveCssFontFamily(requestedName, face = 'regular') {
  const resolved = resolveFontFace(requestedName, face);
  return `'${resolved.familyName}'`;
}

/**
 * Every registered font as {value, label} pairs, in the picker's order — the
 * single source the UI's font `<select>`s are built from.
 */
export function listFontOptions(category) {
  return listFontGroups(category).flatMap((g) => g.fonts);
}

/** The same, in groups: [{ label, fonts: [{ value, label, key }] }]. */
export function listFontGroups(category) {
  const placed = new Set(FONT_GROUPS.flatMap(([, keys]) => keys));
  const rest = Object.keys(FONT_REGISTRY).filter((key) => !placed.has(key));
  return [...FONT_GROUPS, ['More', rest]]
    .map(([label, keys]) => ({ label, fonts: keys.filter((key) => !category || FONT_REGISTRY[key].category === category).map((key) => ({ value: FONT_REGISTRY[key].displayName, label: FONT_REGISTRY[key].displayName, key })) }))
    .filter((g) => g.fonts.length);
}
