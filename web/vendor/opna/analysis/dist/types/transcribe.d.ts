/**
 * The original song as a {@link Score}, read from its registers, so it can be written as PMD
 * MML like the arrangements. Each note keeps its FM voice, level, pan and detune (the
 * fractional pitch, as cents), the SSG its instrument's level frames and tone / noise mode,
 * ADPCM its sample, speed and level, and the rhythm unit its hits and levels. Time is in the
 * analysis' beats, so notes land on PMD's grid of 24 ticks a beat.
 *
 * Not carried: pitch and level moves inside a note (driver vibrato, slides, fades), FM3
 * special mode, SSG hardware envelopes (written as their peak level).
 */
import type { Score } from './arrange.ts';
import { scanFM } from './fm.ts';
import { type SongAnalysis } from './song.ts';
import type { SongInput } from './types.ts';
export interface TranscribeOptions {
    /** The song's FM scan, if already made. */
    scans?: {
        fm?: ReturnType<typeof scanFM>;
    };
}
/** The song's notes as a score on the analysis' beat grid. */
export declare function songToScore(song: SongInput & {
    dur?: number;
    loopT?: number;
    tags?: {
        title?: string;
    };
}, a: SongAnalysis, opts?: TranscribeOptions): Score;
