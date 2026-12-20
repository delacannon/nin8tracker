import { CATEGORY_LABEL, insCategory, type InsCategory } from '../engine/insCategory'

const SHAPES: Record<InsCategory, string> = {
  // sine
  fm: 'M1 8 C3 1 6 1 8 8 S13 15 15 8',
  // square
  ssg: 'M1 12 V4 H6 V12 H11 V4 H15',
  // stepped wavetable
  wave: 'M1 12 V9 H4 V5 H7 V3 H10 V8 H13 V12 H15',
  // saw
  sid: 'M1 12 L7 3 V12 L14 3 V12',
  // sample
  pcm: 'M2 7 V9 M4 4 V12 M6 6 V10 M8 2 V14 M10 5 V11 M12 7 V9 M14 6 V10',
}

/** coloured icon + short label for the kind of chip an instrument is made for */
export function InsBadge({ type }: { type: number }) {
  const category = insCategory(type)
  return (
    <span className={`ins-badge cat-${category}`}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={SHAPES[category]} />
      </svg>
      {CATEGORY_LABEL[category]}
    </span>
  )
}
