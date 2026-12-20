import { type FMScan } from './fm.ts';
import { type Role, type SongAnalysis } from './song.ts';
import type { ADPCMSample, FMVoice, SSGInstrument, SongInput } from './types.ts';
export declare const MIDI_PPQ = 480;
/** Keyboard tone numbers (panel numbers; 0–127 are the GM programs) used by the matcher. */
export declare const WK1800_TONES: Readonly<Record<number, string>>;
export interface MidiExportOptions {
    /** Song name written into the file. */
    name?: string;
    /** DSP effect (0 Reverb 1 … 0x0f off). Default 0 (Reverb 1). */
    effect?: number;
    /** Effect send per channel. Default 40. */
    effectSend?: number;
    /** Level moves inside notes as expression. Default true. */
    envelopes?: boolean;
    /** Pitch moves inside notes as pitch bend. Default true. */
    bends?: boolean;
    /** Scans already made (skips rescanning). */
    fm?: FMScan;
    ssg?: SSGInstrument[];
    adp?: ADPCMSample[];
}
export interface MidiChannelPlan {
    /** Zero-based MIDI channel. */
    midi: number;
    /** Chip channels feeding it. */
    sources: string[];
    /** Tones used, most notes first. */
    tones: {
        tone: number;
        name: string;
        notes: number;
        from: string[];
    }[];
    notes: number;
    /** Fine tune in cents. */
    tune: number;
    pan: number;
    modulation: number;
}
export interface MidiExport {
    bytes: Uint8Array<ArrayBuffer>;
    bpm: number;
    bars: number;
    channels: MidiChannelPlan[];
    /** Text summary of the mapping. */
    report: string;
}
/** Matches an FM voice to a keyboard tone. */
export declare function fmTone(V: FMVoice, role: Role, medianPitch: number): number;
/**
 * Octaves an FM voice sounds above its F-number pitch: its loudest carriers' frequency
 * multiplier (ML 0 = ½), kept within the keyboard's range.
 */
export declare function fmOctaveShift(V: FMVoice, medianPitch: number): number;
/** Level and pitch history of the chip, from the register writes. */
export declare function readRegisters(song: SongInput): {
    level: [number, number][][];
    pitch: [number, number][][];
    pan: [number, number][][];
    mix: [number, boolean, boolean, number][][];
    hits: {
        t: number;
        drum: number;
        db: number;
    }[];
};
/** Value of a [time, value…] history at a time (the last change at or before it). */
export declare function historyAt<X extends [number, ...unknown[]]>(h: X[], t: number, fallback: X): X;
/**
 * Converts a parsed song and its analysis to a WK-1800 friendly Standard MIDI File.
 * @param song the parsed register log (`parseSong`)
 * @param a `analyseSong(song)`
 */
export declare function exportMidiWK1800(song: SongInput, a: SongAnalysis, opt?: MidiExportOptions): MidiExport;
