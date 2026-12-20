import { type FMScan } from './fm.ts';
import * as H from './harmony.ts';
import { type TempoAnalysis } from './tempo.ts';
import type { ADPCMSample, SSGInstrument, SongInput } from './types.ts';
/** Channel order matches the engine's mute bits: FM1–6, SSG A–C, ADPCM, rhythm. */
export declare const CHANNEL_LABELS: string[];
export declare const CHANNEL_COUNT = 11;
export declare const ADPCM_CH = 9;
export declare const RHYTHM_CH = 10;
export declare const DRUM_NAMES: string[];
export type ChannelKind = 'fm' | 'ssg' | 'adp' | 'rhy';
export declare const channelKind: (ch: number) => ChannelKind;
/** A note on one channel. Times in seconds. */
export interface SongNote {
    t: number;
    d: number;
    /** Fractional MIDI pitch (ADPCM: 60 = original speed). */
    p: number;
    ch: number;
    /** FM voice, SSG instrument or ADPCM sample number. */
    voice: number;
}
export interface DrumHit {
    t: number;
    /** 0 BD, 1 SD, 2 TOP, 3 HH, 4 TOM, 5 RIM. */
    drum: number;
}
/** Output side: L, R, C (both), off, or 'moving' when it changes a lot. */
export type PanSide = 'L' | 'R' | 'C' | 'off' | 'moving';
export interface ChannelSummary {
    ch: number;
    label: string;
    kind: ChannelKind;
    notes: number;
    /** Lowest and highest pitch, or null. */
    range: [number, number] | null;
    pan: PanSide;
    /** Distinct voices / instruments / samples used. */
    voices: number;
}
/** Beats and bars. Beat 0 is the first bar line of the first bar with music; 4/4 is assumed. */
export interface BeatGrid {
    beatsPerBar: number;
    /** Time of every beat from 0 to `bars × beatsPerBar` inclusive. */
    beatTimes: number[];
    bars: number;
    /** Most common tempo, or null when no beat was found (then a 120 BPM grid is used). */
    bpm: number | null;
}
/** Beat position of a time (fractional; extrapolates past either end). */
export declare function beatAt(g: BeatGrid, t: number): number;
/** Time of a (fractional) beat position. */
export declare function timeAtBeat(g: BeatGrid, u: number): number;
/** 0-based bar of a time. */
/** 0-based bar of a time. Onsets up to 1/20 beat early count as on the bar line. */
export declare const barAt: (g: BeatGrid, t: number) => number;
export declare function buildGrid(notes: readonly SongNote[], hits: readonly DrumHit[], tempo: TempoAnalysis | null, dur: number): BeatGrid;
/** A channel that copies another: in unison (double) or later (echo). */
export interface CopyRelation {
    ch: number;
    /** The channel it copies. */
    of: number;
    kind: 'double' | 'echo';
    /** Main delays in beats with the share of the copy's notes each explains, largest share first. */
    lags: {
        beats: number;
        share: number;
    }[];
    /** Median pitch offset in cents (a chorus detune when not 0). */
    detuneCents: number;
    /** Share of the copy's notes explained by those delays. */
    coverage: number;
}
export declare function findCopies(by: readonly SongNote[][], grid: BeatGrid): CopyRelation[];
export interface ChordSegment {
    /** Start and end in beats. */
    start: number;
    end: number;
    /** Start and end in seconds. */
    t: number;
    tEnd: number;
    /** -1 for no chord (N.C.). */
    root: number;
    quality: string;
    bass: number;
    /** 'C♯m11', 'B/C♯' or 'N.C.'. */
    name: string;
    /** Roman numeral in the song's key, or ''. */
    roman: string;
    /** Template fit. */
    score: number;
}
/** Recognises the chord in each bar or half bar, then merges repeats into segments. */
export declare function detectChords(harmonyNotes: readonly SongNote[], grid: BeatGrid): Omit<ChordSegment, 'name' | 'roman'>[];
/** The chord segments that overlap a bar. */
export declare function chordsInBar(a: Pick<SongAnalysis, 'chords' | 'grid'>, bar: number): ChordSegment[];
export type Role = 'bass' | 'pad' | 'arpeggio' | 'ostinato' | 'melody' | 'counter' | 'double' | 'echo' | 'drums' | 'samples' | 'rest';
export declare const ROLE_NAMES: Record<Role, string>;
export interface ChannelRole {
    ch: number;
    role: Role;
    /** For double / echo: the channel copied. */
    of?: number;
    /** Bass that holds long notes. */
    sustained?: boolean;
    /** Voices (FM) or samples (ADPCM) used in the section. */
    voices: number[];
    notes: number;
    /** Lowest and highest pitch in the section. */
    range: [number, number] | null;
}
export interface Section {
    /** 'Intro', 'A', 'A′', 'B' … */
    label: string;
    /** Bars [startBar, endBar). */
    startBar: number;
    endBar: number;
    t: number;
    tEnd: number;
    /** One entry per channel, in channel order. */
    roles: ChannelRole[];
    /** What changed from the previous section. */
    changes: string[];
    /** Median chord length in beats. */
    harmonicRhythm: number;
    /** Similarity (0–1) to the section its label repeats, if any. */
    similarity?: number;
}
export interface Technique {
    id: 'chorus' | 'double' | 'echo' | 'autopan' | 'arpeggio' | 'ostinato' | 'pedal' | 'planing' | 'ii-V' | 'V-I' | 'pentatonic' | 'modal' | 'harmonic-rhythm' | 'no-drums' | 'rhythm-unit' | 'adpcm' | 'ssg-noise' | 'ssg-envelope' | 'ssg-software-envelope' | 'vibrato' | 'tremolo' | 'ssg-eg' | 'ch3';
    title: string;
    detail: string;
}
export interface SongAnalysis {
    grid: BeatGrid;
    /** Estimated key, with the spelling used for every name. */
    key: H.KeyEstimate & {
        name: string;
        flats: boolean;
    };
    /** Runners-up, best first. */
    keyAlternatives: {
        name: string;
        r: number;
    }[];
    /** Best-fitting major-scale collection and the mode it gives on the key's tonic. */
    scale: {
        collection: string;
        mode: H.ModeName | null;
        coverage: number;
    };
    /** Chord root heard longest. */
    centre: {
        pc: number;
        name: string;
    };
    chords: ChordSegment[];
    /** Median chord length in beats. */
    harmonicRhythm: number;
    sections: Section[];
    channels: ChannelSummary[];
    copies: CopyRelation[];
    techniques: Technique[];
    /** Bar where the loop starts, or null. */
    loopBar: number | null;
    /** Rhythm unit hits per drum (BD, SD, TOP, HH, TOM, RIM). */
    drumHits: number[];
    /** Every note, per channel (ADPCM pitch 60 = original speed). */
    notes: SongNote[][];
}
export interface AnalyseSongInput {
    fm?: FMScan;
    ssg?: SSGInstrument[];
    adp?: ADPCMSample[];
    tempo?: TempoAnalysis | null;
}
/**
 * Analyses a whole song. Pass scans you already have to skip rescanning.
 *
 * @param song a parsed register log (`parseSong` from `@opna/formats`), with `loopIdx` and `loopT` if known
 */
export declare function analyseSong(song: SongInput & {
    loopIdx?: number;
    loopT?: number;
}, pre?: AnalyseSongInput): SongAnalysis;
/** Lead-sheet line for a range of bars: chords per bar, '%' for a repeat. */
export declare function leadSheet(a: Pick<SongAnalysis, 'chords' | 'grid'>, startBar: number, endBar: number, perLine?: number): string;
/** The analysis as Markdown. */
export declare function formatSongAnalysis(a: SongAnalysis, title?: string): string;
