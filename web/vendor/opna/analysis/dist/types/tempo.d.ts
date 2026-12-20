import type { SSGInstrument, SongInput } from './types.ts';
/** Where the tick length came from: Timer A or B writes, a steady write grid, or nothing. */
export type TempoSource = 'A' | 'B' | 'log' | null;
/** A stretch of the song with one tick length. */
export interface TempoSegment {
    /** Start in seconds. */
    t: number;
    /** Tick length in seconds. */
    P: number;
    /** Timer value, if from a timer. */
    v: number | null;
    /** Ticks before this segment. */
    k0: number;
}
interface TempoCommon {
    src: TempoSource;
    segs: TempoSegment[];
    /** 'tick' when a driver tick was found, else 'bin' (5 ms steps). */
    unit: 'tick' | 'bin';
    /** Chip clock used for timer maths (0 for PSG). */
    clk: number;
    dur: number;
}
/** Too few note starts to find a beat. */
export interface TempoUnknown extends TempoCommon {
    none: true;
}
export interface TempoFound extends TempoCommon {
    none?: false;
    /** Ticks (or bins) per beat. */
    L: number;
    /** Share of note starts with another start exactly one beat later. */
    conf: number;
    /** Beat times in seconds. */
    beats: number[];
    /** Beat index of the first bar line (0–3). */
    barOff: number;
    /** Tempo of the longest segment. */
    bpm: number;
    /** Tick length of the longest segment. */
    P0: number;
    /** Timer value of the longest segment. */
    v0: number | null;
    /** Tempo at each segment start. */
    map: {
        t: number;
        bpm: number;
        v: number | null;
    }[];
}
export type TempoAnalysis = TempoUnknown | TempoFound;
/**
 * Estimates the tempo: reads Timer B (or A) exactly for the driver tick, then finds the
 * ticks per beat from where notes start. Bar lines assume 4/4.
 *
 * @param ssg SSG instruments from `scanSSG`, whose note starts also count.
 * @returns null when the song has fewer than two writes.
 */
export declare function analyseTempo(song: SongInput, ssg?: readonly SSGInstrument[]): TempoAnalysis | null;
/** Tempo in BPM at `t` seconds, or null if unknown. */
export declare function bpmAt(tempo: TempoAnalysis | null, t: number): number | null;
export {};
