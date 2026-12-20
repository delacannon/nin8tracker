/**
 * Harmony helpers: pitch-class profiles, chord recognition by template, key estimation
 * (Krumhansl–Kessler), scale and mode fitting, note spelling and Roman numerals.
 */
/** Twelve weights indexed by pitch class (C = 0). */
export type PitchClassProfile = Float64Array;
export declare const pcOf: (p: number) => number;
/** Spells a pitch class with sharps or flats. */
export declare const pcName: (pc: number, flats: boolean) => string;
/** Note name with octave (MIDI 60 = C4). */
export declare const noteName: (p: number, flats?: boolean) => string;
export interface ChordQuality {
    /** Suffix as written after the root, e.g. 'm7'. */
    id: string;
    /** Intervals above the root, in semitones. */
    iv: readonly number[];
    /** Has a minor third and no major third (lower-case Roman numeral). */
    minor: boolean;
    /** Plain triads, fifths and sevenths; planing of these is not remarkable. */
    basic: boolean;
}
/** Chord qualities tried, simplest first (ties go to the simpler). */
export declare const CHORD_QUALITIES: readonly ChordQuality[];
export interface ChordMatch {
    root: number;
    quality: ChordQuality;
    /** Lowest sounding pitch class, or -1. */
    bass: number;
    /** Template fit; higher is better (about 0–1.1). */
    score: number;
}
/**
 * Best chord for a pitch-class profile.
 *
 * Score: weight covered by the template, minus a penalty per missing template tone (the
 * fifth is cheap to omit, the root expensive), minus a little per tone so simpler chords
 * win ties, plus a bonus when the bass is the root.
 *
 * @param bass lowest sounding pitch class, or -1
 * @returns null when the profile is empty
 */
export declare function matchChord(profile: PitchClassProfile, bass?: number): ChordMatch | null;
/** Chord symbol such as 'C♯m11' or 'B/C♯'. */
export declare function chordName(c: Pick<ChordMatch, 'root' | 'quality' | 'bass'>, flats: boolean): string;
/** Roman numeral of a chord in a key, e.g. 'ii7', '♭VII', 'V7sus4'. */
export declare function romanNumeral(c: Pick<ChordMatch, 'root' | 'quality'>, tonic: number): string;
export interface KeyEstimate {
    tonic: number;
    mode: 'major' | 'minor';
    /** Correlation with the key profile (−1 to 1). */
    r: number;
}
/** All 24 keys ranked by correlation with the profile, best first. */
export declare function estimateKeys(profile: PitchClassProfile): KeyEstimate[];
export declare const MODE_NAMES: readonly ["Ionian", "Dorian", "Phrygian", "Lydian", "Mixolydian", "Aeolian", "Locrian"];
export type ModeName = (typeof MODE_NAMES)[number];
/** Share of the profile's weight inside a pitch-class set. */
export declare function coverage(profile: PitchClassProfile, root: number, set: readonly number[]): number;
export interface ScaleFit {
    /** Tonic of the major scale whose notes fit best ("collection"). */
    ionian: number;
    coverage: number;
    /** The mode on `tonic` within that collection, or null when the tonic is outside it. */
    mode: ModeName | null;
}
/** Best-fitting major-scale collection, and the mode it gives on `tonic`. */
export declare function fitScale(profile: PitchClassProfile, tonic: number): ScaleFit;
/** Best major pentatonic (root, share of weight inside). */
export declare function fitPentatonic(profile: PitchClassProfile): {
    root: number;
    coverage: number;
};
/** Whether a key reads better with flats. Picks the enharmonic key with fewer accidentals. */
export declare function prefersFlats(tonic: number, mode: 'major' | 'minor'): boolean;
