/**
 * HOW A FINISHED VIDEO'S SOUND IS WRITTEN (V2.9.83), the same everywhere the
 * app writes one. FFmpeg's default AAC coder ('twoloop') overshoots on a
 * sharp hit out of near silence: a mix peaking at -1.9 dB came out at +3.8,
 * which crackles on a phone. The 'fast' coder keeps the peaks where they
 * were; the higher bitrate gives back what it saves elsewhere.
 */
export const EXPORT_AUDIO = ['-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '256k'];
