/**
 * EDIT STYLES (V2.9.46): a whole edit in one click. Where a caption template
 * (shared/captionTemplates.js) dresses the captions, a style also moves the
 * camera on what is said (shared/cameraMoves.js) and dresses the cuts
 * (shared/cutEffects.js), as the kinds of reels creators copy do together.
 *
 * Each is a caption template plus the settings it changes. All of it is
 * ordinary settings, changed afterwards in the usual tools.
 */
export const EDIT_STYLES = [
  {
    id: 'creator', label: 'Creator',
    description: 'Serif italic keywords in the middle, punch-ins on them, a flash at every cut.',
    template: 'editorial',
    settings: { position: 'center', emphasisSize: 'medium', textMotion: 'pop', focusFlash: 'none', cameraMove: 'punch', cameraStrength: 'medium' },
    cut: { type: 'flash', duration: 0.2 }
  },
  {
    id: 'cinematic', label: 'Cinematic',
    description: 'Big serif words come into focus; each thought opens close and eases out.',
    template: 'editorial',
    settings: { position: 'top', focusFlash: 'none', cameraMove: 'settle', cameraStrength: 'medium' },
    cut: { type: 'blur', duration: 0.3 }
  },
  {
    id: 'podcast', label: 'Podcast',
    description: 'One huge orange keyword, a slow push through each sentence, shots that slide.',
    template: 'spotlight',
    settings: { keywordColor: '#FF6A2B', emphasisSize: 'large', textMotion: 'rise', focusFlash: 'none', cameraMove: 'drift', cameraStrength: 'medium' },
    cut: { type: 'tr-push-left', duration: 0.4 }
  },
  {
    id: 'documentary', label: 'Documentary',
    description: 'Tall red headlines; the picture drops to black and white on them; glitch cuts.',
    template: 'headline',
    settings: { keywordColor: '#FF3B30', focusFlash: 'mono', cameraMove: 'drift', cameraStrength: 'subtle' },
    cut: { type: 'glitch', duration: 0.3 }
  }
];

export function getEditStyle(id) {
  return EDIT_STYLES.find((s) => s.id === id) || null;
}
