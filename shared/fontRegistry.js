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
 * still live in their own subfolder (see backend/fonts/PP-Editorial-New/);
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
  ppEditorialNew: {
    displayName: 'PP Editorial New',
    category: FONT_CATEGORY.SERIF,
    faces: {
      regular: { file: 'PPEditorialNew-Ultrabold-BF644b21500840c.otf', familyName: 'PP Editorial New Ultrabold' },
      italic: { file: 'PPEditorialNew-UltraboldItalic-BF644b214faef01.otf', familyName: 'PP Editorial New', italic: true },
      // No true Bold face is bundled for this family (only Ultrabold/Ultralight
      // weights exist) — Ultrabold is the closest heavier weight and, per its
      // own metadata, is a DISTINCT family ("PP Editorial New Ultrabold"), not
      // a Bold sub-style of "PP Editorial New", so it needs its own familyName
      // rather than a bold:true flag on the base family.
      bold: { file: 'PPEditorialNew-Ultrabold-BF644b21500840c.otf', familyName: 'PP Editorial New Ultrabold' },
      // Verified via the file's own 'name' table (nameID 1/2, not the
      // typographic nameID 16/17): this file's Family is "PP Editorial New
      // Ultrabold" with Subfamily "Italic" — the SAME Family the plain
      // Ultrabold file above registers (Subfamily "Regular"), just a
      // different style within it. Registering it that way (rather than
      // reusing the unrelated 'italic' face's family above, which is a
      // different family altogether and already used by WAYLES PEN's medium
      // keyword tier — left untouched) lets libass/fontconfig resolve
      // `\fn PP Editorial New Ultrabold \i1` to this exact file via normal
      // family+style matching, for presets that need a genuine "Ultra Bold
      // Italic" face distinct from the existing 'italic' face.
      ultraboldItalic: { file: 'PPEditorialNew-UltraboldItalic-BF644b214faef01.otf', familyName: 'PP Editorial New Ultrabold', italic: true }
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

  // Word Mode font curation: bold/tall single-word caption fonts. familyName
  // below is each file's OWN name-table Family record (verified per-file via
  // a binary 'name' table read — never assumed from the filename), per this
  // module's rule that the resolved family must be what the file itself
  // actually registers as.
  goldnic: {
    displayName: 'Goldnic',
    category: FONT_CATEGORY.DISPLAY,
    faces: { regular: { file: 'Goldnic-Regular.otf', familyName: 'Goldnic' } }
  },
  dominates: {
    displayName: 'Dominates',
    category: FONT_CATEGORY.DISPLAY,
    faces: { regular: { file: 'Dominates-Regular.otf', familyName: 'Dominates' } }
  },
  pocity: {
    displayName: 'Pocity',
    category: FONT_CATEGORY.DISPLAY,
    faces: { regular: { file: 'Pocity-Regular.otf', familyName: 'Pocity' } }
  },
  // NOTE: the only file added for this one is explicitly a TRIAL cut
  // ("DrukWide-Bold-Trial.otf") — its own name-table Family record is "Druk
  // Bold Trial" (Typographic Family "Druk Trial"), not "Druk Wide"; that's
  // the actual family baked into the file, so it's what familyName must be
  // (see the module-level rule above) even though the UI displayName below
  // reads "Druk Wide" per the original request. Trial cuts from foundries
  // are commonly restricted (limited weights/characters, evaluation-only
  // licensing) — swap in the licensed Druk Wide Bold file when available by
  // replacing the file and updating familyName/file below; no other code
  // needs to change.
  drukWide: {
    displayName: 'Druk Wide',
    category: FONT_CATEGORY.DISPLAY,
    licence: 'trial cut — licence before shipping',
    faces: { regular: { file: 'DrukWide-Bold-Trial.otf', familyName: 'Druk Bold Trial' } }
  },
  // All three Avant Garde cuts register under ONE legacy family name,
  // "AvantGarde Bk BT", and are told apart only by their subfamily (Book /
  // Demi / Demi Oblique) — verified from each file's own name table, which is
  // exactly the case the rule at the top of this file warns about. So the
  // faces share a familyName and differ by the bold/italic flags, which is
  // what both CSS and ASS select on.
  avantGarde: {
    displayName: 'Avant Garde',
    category: FONT_CATEGORY.SANS,
    licence: 'commercial face — licence before shipping',
    faces: {
      regular: { file: 'AvantGardeBkBT-Book.ttf', familyName: 'AvantGarde Bk BT' },
      bold: { file: 'AvantGardeBkBT-Demi.ttf', familyName: 'AvantGarde Bk BT', bold: true },
      italic: { file: 'AvantGardeBkBT-DemiOblique.ttf', familyName: 'AvantGarde Bk BT', bold: true, italic: true }
    }
  },
  // LICENCE: a DEMO cut. Fine to design with; check the full licence before
  // shipping work that uses it commercially.
  ketchupManis: {
    displayName: 'Ketchup Manis',
    category: FONT_CATEGORY.DISPLAY,
    licence: 'demo — personal use; no digits or punctuation',
    faces: { regular: { file: 'KetchupManisDemo-Regular.ttf', familyName: 'Ketchup Manis Demo' } }
  },
  // LICENCE: the downloaded file is marked PERSONAL USE ONLY. Same caveat,
  // more strongly — a commercial licence is needed before shipping with it.
  tempting: {
    displayName: 'Tempting',
    category: FONT_CATEGORY.SCRIPT,
    licence: 'personal use only',
    faces: { regular: { file: 'Tempting-Regular.ttf', familyName: 'Tempting' } }
  }
};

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
  const clean = normalizeDisplayName(name);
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
 * Every registered font as {value, label} pairs, in display order — the
 * single source the UI's font-family `<select>`s should be built from
 * instead of hardcoding `<option>` lists.
 */
export function listFontOptions(category) {
  return Object.entries(FONT_REGISTRY)
    .filter(([, entry]) => !category || entry.category === category)
    .map(([key, entry]) => ({
      value: entry.displayName,
      // A restricted font says so where it is CHOSEN, not in a file nobody
      // reads: a demo or personal-use face is fine to design with and a
      // problem to ship, and that is worth knowing at the moment of picking.
      label: entry.licence ? `${entry.displayName} · ${entry.licence}` : entry.displayName,
      licence: entry.licence || null,
      key
    }));
}
