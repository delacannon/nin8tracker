export type InsCategory = 'fm' | 'ssg' | 'wave' | 'sid' | 'pcm'

const FM = [1, 13, 14, 19, 32, 33, 55]
const WAVE = [2, 5, 15, 16, 17, 18, 22, 23, 24, 25, 30, 31, 48]
const SID = [3, 63, 66]
const PCM = [4, 27, 28, 29, 35, 36, 37, 38, 39, 40, 41, 42, 45, 46, 50, 53, 54, 59, 60, 61]

export const CATEGORY_LABEL: Record<InsCategory, string> = {
  fm: 'FM',
  ssg: 'SSG',
  wave: 'WAV',
  sid: 'SID',
  pcm: 'PCM',
}

/** broad family of an instrument type: FM synthesis, PSG/SSG, wavetable, SID, or sample based */
export function insCategory(type: number): InsCategory {
  if (FM.includes(type)) return 'fm'
  if (WAVE.includes(type)) return 'wave'
  if (SID.includes(type)) return 'sid'
  if (PCM.includes(type)) return 'pcm'
  return 'ssg'
}

/**
 * instrument types of the Yamaha OPN (YM2203) and OPNA (YM2608) chips:
 * FM, SSG (AY-3-8910 compatible), ADPCM-A (rhythm) and ADPCM-B.
 * the other types still work; they are only left out of pickers unless "all chips" is on.
 */
export const OPN_INS_TYPES: readonly number[] = [1, 6, 37, 38]
