const GLYPHS: Record<string, string[]> = {
  K: ['1...1', '1..1.', '1.1..', '11...', '1.1..', '1..1.', '1...1'],
  T: ['11111', '..1..', '..1..', '..1..', '..1..', '..1..', '..1..'],
  R: ['1111.', '1...1', '1...1', '1111.', '1.1..', '1..1.', '1...1'],
  A: ['.111.', '1...1', '1...1', '11111', '1...1', '1...1', '1...1'],
  C: ['.1111', '1....', '1....', '1....', '1....', '1....', '.1111'],
  E: ['11111', '1....', '1....', '1111.', '1....', '1....', '11111'],
  I: ['11111', '..1..', '..1..', '..1..', '..1..', '..1..', '11111'],
  L: ['1....', '1....', '1....', '1....', '1....', '1....', '11111'],
  N: ['1...1', '11..1', '1.1.1', '1.1.1', '1..11', '1...1', '1...1'],
  '9': ['.111.', '1...1', '1...1', '.1111', '....1', '....1', '.111.'],
  '8': ['.111.', '1...1', '1...1', '.111.', '1...1', '1...1', '.111.'],
}

const CELL_W = 5
const CELL_H = 4
const GAP = 6
/** cells are drawn wider than their pitch, which fattens the vertical strokes */
const BOLD = 4

function cells(text: string): { x: number; y: number; accent: boolean }[] {
  const out: { x: number; y: number; accent: boolean }[] = []
  let offset = 0
  for (const char of text) {
    const glyph = GLYPHS[char]
    if (!glyph) continue
    glyph.forEach((line, row) => {
      for (let col = 0; col < line.length; col++) {
        if (line[col] === '1') out.push({ x: offset + col * CELL_W, y: row * CELL_H, accent: /\d/.test(char) })
      }
    })
    offset += 5 * CELL_W + BOLD + GAP
  }
  return out
}

export const APP_NAME = 'NIN8TRACKER'
/** the logo's big word, and the smaller one after it */
const MAIN = 'NIN8'
const SUB = 'TRACKER'
const SUB_SCALE = 0.56
const widthOf = (text: string) => text.length * (5 * CELL_W + BOLD + GAP) - GAP

function Word({ text }: { text: string }) {
  const blocks = cells(text)
  return (
    <>
      {/* hard shadow */}
      {blocks.map((b, i) => (
        <rect key={`s${i}`} x={b.x + 3} y={b.y + 3} width={CELL_W + BOLD} height={CELL_H} className="logo-shadow" />
      ))}
      {/* letter bodies: each cell is shorter than its row, which leaves the scanlines */}
      {blocks.map((b, i) => (
        <rect key={`b${i}`} x={b.x} y={b.y} width={CELL_W + BOLD} height={CELL_H - 1} className={b.accent ? 'logo-accent' : 'logo-body'} />
      ))}
      {/* top highlight */}
      {blocks.map((b, i) => (
        <rect key={`h${i}`} x={b.x} y={b.y} width={CELL_W + BOLD} height={1} className="logo-shine" />
      ))}
    </>
  )
}

/** scanline block-letter logo: slanted, striped, with a hard drop shadow; the second word sits smaller on the baseline */
export function Logo({ height = 32 }: { height?: number }) {
  const h = 7 * CELL_H
  const slant = 8
  const subX = widthOf(MAIN) + GAP * 1.5
  const width = subX + widthOf(SUB) * SUB_SCALE
  return (
    <svg className="logo" role="img" aria-label={APP_NAME} height={height} viewBox={`-2 -2 ${width + slant + 8} ${h + 7}`} shapeRendering="crispEdges">
      <g transform={`translate(${slant} 0) skewX(-14)`}>
        <Word text={MAIN} />
        <g transform={`translate(${subX} ${h * (1 - SUB_SCALE)}) scale(${SUB_SCALE})`}>
          <Word text={SUB} />
        </g>
      </g>
    </svg>
  )
}
