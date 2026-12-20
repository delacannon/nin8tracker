import type { SSGInstrument, SongInput } from './types.ts';
/** Frame length of SSG instruments in seconds. */
export declare const SSG_FRAME = 0.01;
/**
 * Splits the SSG channels into notes and groups them into instruments by their level,
 * pitch and noise movement every 10 ms.
 *
 * A new note starts when a channel starts sounding, its level jumps back up, its pitch
 * changes after a 60 ms gap, or its hardware envelope restarts.
 */
export declare function scanSSG(song: SongInput): SSGInstrument[];
/** 'Hardware envelope · Tone + noise' style description. */
export declare function ssgKind(V: SSGInstrument): string;
