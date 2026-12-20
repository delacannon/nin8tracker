import { type SongAnalysis } from './song.ts';
import type { SongInput } from './types.ts';
export interface RemixPart {
    /** What the part is, e.g. 'A (stripped)'. */
    label: string;
    /** Source bars [from, to), 0-based. */
    from: number;
    to: number;
    /** Semitones. */
    transpose?: number;
    /** Chip channels (0–10: FM1–6, SSG A–C, ADPCM, rhythm) left out. */
    mute?: number[];
    /** Copy FM or SSG channel `src` onto `dst`, `beats` later and `db` quieter. */
    echo?: {
        src: number;
        dst: number;
        beats: number;
        db: number;
    };
    /** SSG arpeggio of the chords on SSG channel `ch` (0–2), with SSG instrument `inst` (1-based), one note per `step` beats (default ¼). */
    arp?: {
        ch: number;
        inst: number;
        db: number;
        step?: number;
        octave?: number;
    };
    /** Add a rhythm-unit groove (`true`: kick, snare and hats; `'hats'`: hi-hats over the song's own drums). */
    drums?: boolean | 'hats';
    /** Ends with a fill on the toms. */
    fill?: boolean;
    /** Playback speed, 1 = original. */
    tempo?: number;
    /** Slows to 70 % of `tempo` by the end. */
    ritardando?: boolean;
    /** Fades to silence over the part. */
    fadeOut?: boolean;
    /** Leaves out every drum: rhythm unit, drum-like ADPCM samples and SSG noise. */
    noDrums?: boolean;
    /** Extra level per chip channel (FM1–6, SSG A–C) in dB, e.g. `{ 0: -4 }`. */
    levels?: Record<number, number>;
    /** Turns the FM modulators down by this many dB: a rounder, softer tone. */
    mellow?: number;
    /** More echoes, each like `echo`. */
    echoes?: {
        src: number;
        dst: number;
        beats: number;
        db: number;
    }[];
    /**
     * Rewrites the FM carriers' envelopes: attack rate capped at `attack` (slower swell),
     * release rate capped at `release` (longer tails), `sustain` removes the second decay.
     */
    envelope?: {
        attack?: number;
        release?: number;
        sustain?: boolean;
    };
    /** A soft SSG drone on each chord's root, an octave below middle C, on SSG channel `ch` (0–2). */
    drone?: {
        ch: number;
        db: number;
    };
    /** Fades in over the first 40 % of the part. */
    fadeIn?: boolean;
}
export interface RemixPlan {
    title: string;
    parts: RemixPart[];
    /** What the plan does, one line per part. */
    notes: string[];
}
export interface RemixResult {
    times: Float64Array;
    cmds: Uint32Array;
    dur: number;
    /** Output start time of each part, in seconds. */
    partStarts: number[];
}
/**
 * Plans a remix from the analysis: a stripped intro, the first half of the song with
 * added echo, arpeggio and drums, a breakdown, a lifted (+2) climax and a slowing fade-out.
 */
export declare function planRemix(song: SongInput & {
    tags?: {
        title?: string;
    };
}, a: SongAnalysis, opt?: {
    tempo?: number;
    lift?: number;
}): RemixPlan;
/**
 * Plans a slow, soft version without drums: the calm sections at about 60 % speed, busy
 * counter-lines and ostinatos left out, rounder FM tones (modulators down), bass and SSG
 * pulled back, the melody echoed on a freed channel, gentle eighth-note SSG arpeggios of
 * the chords, and a slowing fade at the end.
 */
export declare function planAdagio(song: SongInput & {
    tags?: {
        title?: string;
    };
}, a: SongAnalysis, opt?: {
    tempo?: number;
    maxSeconds?: number;
    mellow?: number;
}): RemixPlan;
/**
 * Plans an ambient version: the calm sections at about 45 % speed, fading in and out; no
 * drums, no bass and no busy lines; FM envelopes rewritten into slow swells with long
 * tails and modulators down for soft pads; the melody echoed twice on freed channels;
 * a low SSG drone on each chord's root and a sparse, high SSG arpeggio, one note a beat.
 */
export declare function planAmbient(song: SongInput & {
    tags?: {
        title?: string;
    };
}, a: SongAnalysis, opt?: {
    tempo?: number;
    maxSeconds?: number;
}): RemixPlan;
/** Renders a remix plan to a register log. */
export declare function renderRemix(song: SongInput, a: SongAnalysis, plan: RemixPlan): RemixResult;
