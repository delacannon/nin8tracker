/** Number of rhythm instruments: BD, SD, TOP, HH, TOM, RIM. */
export declare const RHYTHM_VOICES = 6;
/** Rhythm instrument short names in register order. */
export declare const RHYTHM_NAMES: readonly ["BD", "SD", "TOP", "HH", "TOM", "RIM"];
/** Size of the YM2608 rhythm ROM in bytes. */
export declare const RHYTHM_ROM_SIZE = 8192;
/**
 * Decodes the 8 KB YM2608 rhythm ROM (ADPCM-A) into six float buffers
 * (BD, SD, TOP, HH, TOM, RIM) at BASE_RATE / 3.
 */
export declare function decodeRhythmROM(rom: ArrayLike<number>): Float32Array[];
/** Synthesised stand-ins for the six rhythm instruments, at BASE_RATE. */
export declare function synthDrums(): Float32Array[];
