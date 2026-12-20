import { getSettings, subscribeSettings } from './settings'

/**
 * Tone: the whole indigo family of the stock palette is re-hued towards one
 * picked colour. Lightness is kept, so contrast and hierarchy survive; only
 * hue (rotated) and chroma (scaled) follow the pick. Semantic accents (amber,
 * red, green, ...) are left alone.
 */

export interface Palette {
  name: string
  /** '' = stock indigo */
  tone: string
}

export const PALETTES: readonly Palette[] = [
  { name: 'Indigo', tone: '' },
  { name: 'Hot pink', tone: '#ff69b4' },
  { name: 'Crimson', tone: '#e5484d' },
  { name: 'Amber', tone: '#e8a030' },
  { name: 'Lime', tone: '#9acd32' },
  { name: 'Emerald', tone: '#2ecc71' },
  { name: 'Teal', tone: '#14b8a6' },
  { name: 'Sky', tone: '#22b8e6' },
  { name: 'Violet', tone: '#8b5cf6' },
  { name: 'Slate', tone: '#7a8699' },
]

/** the colour the stock palette is "about": --hi */
export const STOCK_TONE = '#3b3bd8'

/** CSS tokens that follow the tone, with their stock values (mirrors :root in index.css) */
const TOKENS: Readonly<Record<string, string>> = {
  '--black': '#03031a',
  '--navy': '#070724',
  '--navy-2': '#10103a',
  '--bar': '#1d2473',
  '--line': '#2c3690',
  '--blue': '#2c3690',
  '--hi': '#3b3bd8',
  '--hi-2': '#5656f0',
  '--hi-3': '#7474ff',
  '--trough': '#1c2266',
  '--white': '#e6ebff',
  '--gray': '#8fa6d8',
  '--dim': '#46529c',
  '--mute': '#6676c2',
  '--cyan': '#6f8fe0',
  '--digit': '#2f9fe8',
}

/** dither strips are SVG data URLs with the fill baked in: token -> the colour token it uses */
const DITHERS: Readonly<Record<string, string>> = {
  '--dither-line': '--line',
  '--dither-navy': '--navy-2',
  '--dither-black': '--black',
}

type Lch = { l: number; c: number; h: number }

const HEX = /^#[0-9a-f]{6}$/i

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value)
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

function hexToLch(hex: string): Lch {
  const n = parseInt(hex.slice(1), 16)
  const r = toLinear(((n >> 16) & 255) / 255)
  const g = toLinear(((n >> 8) & 255) / 255)
  const b = toLinear((n & 255) / 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) }
}

/** linear sRGB, possibly out of gamut */
function lchToLinear({ l: L, c, h }: Lch): [number, number, number] {
  const A = c * Math.cos(h)
  const B = c * Math.sin(h)
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

const inGamut = (rgb: readonly number[]) => rgb.every((v) => v >= -0.0005 && v <= 1.0005)

function lchToHex(lch: Lch): string {
  let rgb = lchToLinear(lch)
  if (!inGamut(rgb)) {
    // keep lightness and hue, give up chroma until it fits sRGB
    let lo = 0
    let hi = lch.c
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2
      if (inGamut(lchToLinear({ ...lch, c: mid }))) lo = mid
      else hi = mid
    }
    rgb = lchToLinear({ ...lch, c: lo })
  }
  return `#${rgb
    .map((v) =>
      Math.round(toGamma(Math.min(1, Math.max(0, v))) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

const STOCK = hexToLch(STOCK_TONE)

let tone = ''
let cache = new Map<string, string>()

/** a stock-palette colour, moved to the current tone */
export function tint(hex: string): string {
  if (!tone) return hex
  const hit = cache.get(hex)
  if (hit) return hit
  const pick = hexToLch(tone)
  const base = hexToLch(hex)
  const out = lchToHex({
    l: base.l,
    c: base.c * Math.min(1.25, pick.c / STOCK.c),
    h: base.h + (pick.h - STOCK.h),
  })
  cache.set(hex, out)
  return out
}

let stockDithers: Record<string, string> | null = null

function apply(next: string) {
  tone = isHexColor(next) && next.toLowerCase() !== STOCK_TONE ? next.toLowerCase() : ''
  cache = new Map()
  const root = document.documentElement
  if (!stockDithers) {
    const computed = getComputedStyle(root)
    stockDithers = {}
    for (const name of Object.keys(DITHERS)) stockDithers[name] = computed.getPropertyValue(name).trim()
  }
  for (const [name, hex] of Object.entries(TOKENS)) {
    if (tone) root.style.setProperty(name, tint(hex))
    else root.style.removeProperty(name)
  }
  for (const [name, token] of Object.entries(DITHERS)) {
    const stock = stockDithers[name]
    const hex = TOKENS[token]
    if (tone && stock && hex) root.style.setProperty(name, stock.replace(/fill='%23[0-9a-f]{6}'/i, `fill='%23${tint(hex).slice(1)}'`))
    else root.style.removeProperty(name)
  }
}

/** apply the saved tone and follow the setting from here on; call once, after the stylesheet is in */
export function initTheme() {
  let last = getSettings().tone
  apply(last)
  subscribeSettings(() => {
    const next = getSettings().tone
    if (next === last) return
    last = next
    apply(next)
  })
}
