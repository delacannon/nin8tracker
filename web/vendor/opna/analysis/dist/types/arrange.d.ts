import { scanFM } from './fm.ts';
import { type SongAnalysis } from './song.ts';
import { scanSSG } from './ssg.ts';
import type { FMVoice, SongInput } from './types.ts';
export type ArrangeStyle = 'ambient' | 'adagio' | 'variation';
export interface ScoreNote {
    /** Start and length in beats. */
    b: number;
    d: number;
    /** MIDI pitch as heard (rhythm tracks: drum 0 BD, 1 SD, 2 TOP, 3 HH, 4 TOM, 5 RIM). */
    p: number;
    /** Level 0–1. */
    v: number;
    /** Detune in cents (FM). */
    c?: number;
}
export type Instrument = {
    kind: 'fm';
    /** Song FM voice (1-based). */
    voice: number;
    /** Carrier attack rate cap (lower = slower swell). */
    attack?: number;
    /** Carrier release rate cap (lower = longer tail). */
    release?: number;
    /** No second decay: held notes stay. */
    sustain?: boolean;
    /** Modulators down by this many dB (rounder tone). */
    mellow?: number;
    /** Vibrato (PMS 0–7) and tremolo (AMS 0–3) depth from the LFO. */
    pms?: number;
    ams?: number;
} | {
    kind: 'ssg';
    env: 'swell' | 'pluck';
    /** Song SSG instrument whose level frames make the pluck. */
    inst?: number;
    attack?: number;
    release?: number;
    /** 1 tone, 2 noise, 3 both (default tone), and the noise period. */
    mode?: 1 | 2 | 3;
    noise?: number;
} | {
    kind: 'adpcm';
    sample: number;
    /** Pitch 60 is the sample's own speed (otherwise pitch is heard pitch, as for the other parts). */
    native?: boolean;
} | {
    kind: 'rhythm';
};
/** Values that change over the piece, as functions of the beat. */
export interface Automation {
    /** dB added to the modulators' output (+ brighter, − darker). */
    brightness?: (b: number) => number;
    /** Feedback 0–7. */
    feedback?: (b: number) => number;
    /** Detune in cents. */
    detune?: (b: number) => number;
    /** Vibrato depth 0–7. */
    pms?: (b: number) => number;
}
export interface Track {
    name: string;
    /** Chip channel: FM 0–5, SSG 6–8, ADPCM 9, rhythm 10. */
    ch: number;
    inst: Instrument;
    notes: ScoreNote[];
    pan?: 'L' | 'R' | 'C';
    /** Track level in dB. */
    vol?: number;
    auto?: Automation;
}
export interface Score {
    title: string;
    bpm: number;
    /** Length in beats. */
    beats: number;
    tracks: Track[];
    /** LFO rate 0–7 (off when undefined). */
    lfo?: number;
    /** Master level in dB per beat. */
    master?: (b: number) => number;
    /** Slows to `slow` × tempo between two beats. */
    rit?: {
        from: number;
        to: number;
        slow: number;
    };
    /** Form of the arrangement. */
    sections: {
        label: string;
        b: number;
        what: string;
    }[];
    /** Beat the song loops back to at its end. */
    loop?: number;
}
/** Arranges a song in a style from its analysis. */
export declare function arrangeSong(song: SongInput & {
    tags?: {
        title?: string;
    };
}, a: SongAnalysis, style: ArrangeStyle): Score;
/** Seconds at a beat (with the ritardando) and its inverse. */
export declare function scoreClock(score: Score): {
    sec: (b: number) => number;
    beatAtSec: (t: number) => number;
    end: number;
};
/** A song FM voice retuned for a track's instrument, with the octave its carriers add. */
export declare function fmInstrument(fm: ReturnType<typeof scanFM>, I: Extract<Instrument, {
    kind: 'fm';
}>): {
    V: FMVoice;
    shift: number;
    carriers: readonly number[];
} | null;
/** F-number and block for a heard pitch on a voice whose carriers add `shift` semitones. */
export declare function fmFnum(fmRate: number, pitch: number, shift: number, cents?: number): [number, number];
/** SSG amplitude (0–1, before level) of a note at time t, its key held from t0 to t1. */
export declare function ssgEnvelope(ssg: ReturnType<typeof scanSSG>, I: Extract<Instrument, {
    kind: 'ssg';
}>): {
    at: (t: number, t0: number, t1: number) => number;
    release: number;
};
/** Renders a score to YM2608 register writes with the song's own sounds. */
export declare function renderScore(song: SongInput, score: Score): {
    times: Float64Array;
    cmds: Uint32Array;
    dur: number;
    sectionTimes: number[];
};
