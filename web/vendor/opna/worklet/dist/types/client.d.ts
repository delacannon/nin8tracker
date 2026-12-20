import type { Gains } from './core/chip.ts';
import type { AuditionKind, OPNAMessage, OPNAStatus, SSGVoiceData, SongData } from './core/messages.ts';
/** URL of the bundled processor module, for `audioWorklet.addModule()`. */
export declare const processorUrl: string;
export type OPNAMode = 'worklet' | 'script-processor';
export type StatusListener = (status: OPNAStatus) => void;
export interface CreateOPNAOptions {
    /** Where to connect the output. Defaults to `context.destination`; `null` leaves it unconnected. */
    destination?: AudioNode | null;
    /** Load the processor from here instead of the bundled file (for CSP rules or a CDN). */
    processorUrl?: string | URL;
    /**
     * When AudioWorklet is missing or fails to load (for example on `file://`), run the
     * engine on the main thread in a ScriptProcessorNode. Default true.
     */
    fallback?: boolean;
}
export interface LoadOptions {
    /** Start playing at once. */
    autoplay?: boolean;
    /**
     * Transfer the song's buffers to the audio thread instead of copying them.
     * Faster, but `times`, `cmds` and block data are unusable afterwards. Default false.
     */
    transfer?: boolean;
}
/** Plays notes on a separate chip, mixed over the song. */
export interface OPNAAudition {
    /** Sets the FM voice: `[address, value]` pairs for CH1 (the engine copies them to all six channels). */
    fmVoice(regs: readonly (readonly [number, number])[], lfo?: number): void;
    /** Sets the SSG instrument (10 ms frames). */
    ssgVoice(voice: SSGVoiceData): void;
    /** Sets the ADPCM sample. C4 (note 60) plays it at `deltaN`. */
    adpcmVoice(data: Uint8Array, deltaN: number, level?: number, repeat?: boolean): void;
    noteOn(kind: AuditionKind, note: number): void;
    noteOff(kind: AuditionKind, note: number): void;
    allOff(kind?: AuditionKind): void;
}
/** A running YM2608 engine. */
export interface OPNA {
    readonly context: BaseAudioContext;
    /** The output node (stereo). */
    readonly node: AudioNode;
    readonly mode: OPNAMode;
    /** The most recent status, or null before the first. */
    readonly status: OPNAStatus | null;
    readonly audition: OPNAAudition;
    /** Sends a raw protocol message. */
    send(message: OPNAMessage, transfer?: Transferable[]): void;
    /** Subscribes to status updates; returns an unsubscribe function. */
    onStatus(listener: StatusListener): () => void;
    load(song: SongData, options?: LoadOptions): void;
    play(): void;
    pause(): void;
    stop(): void;
    seek(seconds: number): void;
    /** Unit gains (defaults fm 0.3, ssg 0.2, rhy 0.45, adp 0.5) and master gain (default 0.9). */
    setMix(gains: Partial<Gains>, master?: number): void;
    /** Mute bits: 0–5 FM1–6, 6–8 SSG A–C, 9 rhythm, 10 ADPCM. */
    setMute(mask: number): void;
    /** Mutes every bit outside its spans: flat `[start, end, bit, …]` in seconds. `null` turns solo off. */
    setSolo(spans: Float64Array | null): void;
    /** Loop for ever, or (default) two passes then fade. */
    setLoop(forever: boolean): void;
    /** Loads the 8 KB rhythm ROM. */
    loadRhythmROM(rom: Uint8Array): void;
    /** Replaces one drum (0 BD, 1 SD, 2 TOP, 3 HH, 4 TOM, 5 RIM) with mono samples at `rate` Hz. */
    setRhythmSample(index: number, data: Float32Array, rate: number, transfer?: boolean): void;
    /** Back to the synthesised drums. */
    useSynthRhythm(): void;
    /** Disconnects the node and drops listeners. */
    dispose(): void;
}
/**
 * Creates a YM2608 engine on `context`.
 *
 * ```ts
 * const ctx = new AudioContext();
 * const opna = await createOPNA(ctx);
 * opna.onStatus((s) => console.log(s.t));
 * opna.load(song, { autoplay: true });
 * ```
 */
export declare function createOPNA(context: BaseAudioContext, options?: CreateOPNAOptions): Promise<OPNA>;
