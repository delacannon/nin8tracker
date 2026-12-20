import type { ZipEntry } from './export.ts';
import type { ADPCMSample, FMVoice, SSGInstrument } from './types.ts';
export declare const MAX_INSTRUMENTS = 256;
export declare const MAX_MACRO = 255;
/** Chip DT (0–7) → Furnace's detune scale, where 3 is none. */
export declare const DETUNE: number[];
export interface FurnaceOptions {
    /** Instrument name shown in Furnace. */
    name?: string;
}
export interface FurnaceFMOptions extends FurnaceOptions {
    /** Set the LFO rate with a macro (default), so the instrument works alone. */
    lfoMacro?: boolean;
}
export interface FurnaceSSGOptions extends FurnaceOptions {
    /** Tick rate of the Furnace song; macros step once per tick. Default 60. */
    hz?: number;
}
/** An FM voice as a Furnace "FM (OPN)" instrument. */
export declare function furnaceFM(V: FMVoice, { name, lfoMacro }?: FurnaceFMOptions): Uint8Array<ArrayBuffer>;
/** An SSG instrument as a Furnace "AY-3-8910" instrument, its movement written as macros. */
export declare function furnaceSSG(V: SSGInstrument, { name, hz }?: FurnaceSSGOptions): Uint8Array<ArrayBuffer>;
/** An ADPCM sample as a Furnace "ADPCM-B" instrument with the sample inside. */
export declare function furnaceADPCM(V: ADPCMSample, { name }?: FurnaceOptions): Uint8Array<ArrayBuffer>;
export interface FurnaceSounds {
    fm?: readonly FMVoice[];
    ssg?: readonly SSGInstrument[];
    adp?: readonly ADPCMSample[];
}
/** `fm_NN.fui`, `ssg_NN.fui` and `adpcm_NN.fui` for every sound given. */
export declare function furnaceFiles({ fm, ssg, adp }: FurnaceSounds, { hz }?: Pick<FurnaceSSGOptions, 'hz'>): ZipEntry[];
/** One pattern of one channel, already in Furnace's packed row format. */
export interface ModulePattern {
    channel: number;
    index: number;
    data: readonly number[];
}
/** The parts of a .fur that differ between an empty song and a transcription. */
export interface ModuleData {
    name: string;
    author?: string;
    /** Ticks per second. */
    hz: number;
    /** Ticks per row. */
    speed: number;
    patternLength: number;
    /** Rows per beat and per bar, for the row colours. */
    highlight: readonly [number, number];
    /** Instruments as .fui bytes. */
    instruments: readonly Uint8Array[];
    adp: readonly ADPCMSample[];
    /** `opn` writes a YM2203 module: 6 channels, or 9 with the extended FM3. Default `opna`. */
    chip?: 'opna' | 'opn';
    /** Pattern index per channel and order: 16 channels, or 19 for the extended FM3 chip (6 or 9 for `opn`). */
    orders: readonly (readonly number[])[];
    /** Effect columns per channel. */
    effectColumns: readonly number[];
    patterns: readonly ModulePattern[];
}
/** A YM2608 or YM2203 Furnace module (.fur, uncompressed). */
export declare function moduleBytes(m: ModuleData): Uint8Array<ArrayBuffer>;
export declare const YM2608_CHANNELS = 16;
export declare const YM2203_CHANNELS = 6;
/** ADPCM-B instruments pointing at the module's samples, in order. */
export declare const moduleSampleInstruments: (adp: readonly ADPCMSample[]) => Uint8Array[];
/** An instrument for the rhythm channels, which need no data. */
export declare const rhythmInstrument: () => Uint8Array;
/** SSG movement with one value per tick, as a transcription makes it. */
export interface SSGMacros {
    /** Level 0-15. */
    vol: readonly number[];
    /** Bits: tone, noise, hardware envelope. */
    wave: readonly number[];
    /** Semitones from the note. */
    arp: readonly number[];
    /** Noise period register, or an empty list. */
    noise: readonly number[];
    /** Restart the hardware envelope on each note. */
    restart: boolean;
}
export declare function ssgMacroInstrument(name: string, m: SSGMacros | null): Uint8Array;
