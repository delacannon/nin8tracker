/**
 * Lookup tables and constants for the YM2608 emulator.
 *
 * The manual does not document the internal tables (log-sine, envelope increments,
 * LFO step lengths, ADPCM-A steps); these follow MAME's published OPN research.
 */
/** Default YM2608 master clock (φM) in Hz. */
export declare const DEFAULT_CLOCK = 7987200;
/** Chip sample rate at the default clock: φM / 144 ≈ 55.5 kHz. */
export declare const BASE_RATE: number;
export declare const TL_RES = 256;
export declare const TL_LEN: number;
export declare const ENV_QUIET: number;
export declare const MAXATT = 1023;
/** Envelope generator states. */
export declare const OFF = 0, REL = 1, SUS = 2, DEC = 3, ATT = 4;
export type EGState = typeof OFF | typeof REL | typeof SUS | typeof DEC | typeof ATT;
/** Total-level (exponent) table. */
export declare const TLT: Int32Array<ArrayBuffer>;
/** Log-sine table. */
export declare const SINT: Int32Array<ArrayBuffer>;
export declare const EGINC: Uint8Array<ArrayBuffer>;
/** Envelope rate → row offset in EGINC. */
export declare const SEL: Uint8Array<ArrayBuffer>;
/** Envelope rate → counter shift. */
export declare const SH: Uint8Array<ArrayBuffer>;
/** F-Number bits 11..8 → key-code low bits. */
export declare const FKT: number[];
/** Detune table, indexed [DT & 3][key code]. */
export declare const DTT: readonly (readonly number[])[];
/** Sustain level register value → attenuation. */
export declare const SLT: number[];
/** LFO frequency setting → samples per LFO step. */
export declare const LFO_PER: number[];
/** AMS setting → right shift applied to the LFO amplitude. */
export declare const AMS_SH: number[];
/** PMS setting → depth in cents. */
export declare const PMS_C: number[];
/** Pitch modulation multipliers, indexed [PMS * 32 + LFO step]. */
export declare const PMT: Float64Array<ArrayBuffer>;
/** Algorithm connection tables (MAME layout). */
export declare const CON1: number[];
export declare const CON2: number[];
export declare const CON3: number[];
export declare const MEMC: number[];
/** ADPCM-B step tables (manual). */
export declare const B1: number[];
export declare const B2: number[];
/** SSG 5-bit logarithmic DAC levels. */
export declare const SSGV: Float64Array<ArrayBuffer>;
