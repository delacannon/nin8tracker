import type { FMVoice, SongInput } from './types.ts';
/** Register offsets of S1, S2, S3, S4. */
export declare const SLOT_OFFSETS: number[];
/** Carrier slots (0-based S1..S4) per algorithm. */
export declare const CARRIERS: number[][];
/** Feedback setting → modulation depth. */
export declare const FEEDBACK_NAMES: string[];
export interface FMScan {
    voices: FMVoice[];
    /** Per FM channel: `[time, voice]` at every key-on, in order. */
    chanKeys: [number, FMVoice][][];
}
/** Finds every distinct FM voice by reading the registers at each key-on. */
export declare function scanFM(song: SongInput): FMScan;
/** Signed detune −3…3 from the raw DT value. */
export declare const signedDetune: (d: number) => number;
/** The voice as `[address, value]` writes for CH1 (A1 = 0), in register order S1, S3, S2, S4. */
export declare function fmVoiceRegisters(V: FMVoice): [number, number][];
