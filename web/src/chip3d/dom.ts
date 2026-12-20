/** Helpers of the 3D chip view (from opna-3d), with the unit colours in the NIN8TRACKER palette. */

export const esc = (s: unknown): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** prefers-reduced-motion */
export const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Unit or pin-group key. */
export type Unit = 'fm' | 'ssg' | 'rhy' | 'adp' | 'bus' | 'ana' | 'clk' | 'pwr' | 'cpu' | 'io' | 'mem';

/** Unit → hex colour for the 3D scene: same colours as the instrument badges. */
export const UH: Record<Unit, number> = {
  fm: 0x6f8fe0,
  ssg: 0xb6f032,
  rhy: 0xf07838,
  adp: 0xc070f0,
  bus: 0xe6ebff,
  ana: 0x2f9fe8,
  clk: 0x8fa6d8,
  pwr: 0x46529c,
  cpu: 0xe6ebff,
  io: 0xb6f032,
  mem: 0xc070f0,
};
/** Die unit names. */
export const UN: Partial<Record<Unit, string>> = {
  fm: 'FM unit',
  ssg: 'SSG unit',
  rhy: 'Rhythm unit',
  adp: 'ADPCM unit',
  bus: 'Bus and control',
  ana: 'Analog',
  clk: 'Clock and DAC serial',
};
/** Pin group names. */
export const GN: Partial<Record<Unit, string>> = {
  cpu: 'CPU bus',
  io: 'I/O ports',
  mem: 'External memory',
  ana: 'Analog',
  clk: 'Clock and DAC serial',
  pwr: 'Power',
};
