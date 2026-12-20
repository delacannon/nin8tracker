import type { FMVoice, Note, VoiceBase, VoiceKind } from './types.ts';
export interface NoteStats {
    /** Lowest and highest pitch. */
    minP: number;
    maxP: number;
    /** Longest note in seconds. */
    maxD: number;
    /** Total sounding time in seconds. */
    total: number;
    /** Rounded pitch → number of notes. */
    hist: Map<number, number>;
}
export declare function noteStats(notes: readonly Note[]): NoteStats;
/**
 * Solo spans for the engine (`setSolo`): flat `[start, end, muteBit, …]` covering the
 * times each channel plays this sound, merged per channel.
 *
 * @param chanKeys from `scanFM`, needed for FM voices.
 */
export declare function soloSpans(kind: VoiceKind, V: VoiceBase, chanKeys?: readonly (readonly [number, FMVoice][])[]): Float64Array;
