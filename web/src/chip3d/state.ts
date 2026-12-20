/** Shared page state: what the 3D view and info card show, and the player's state. */
/** What the scene needs from the sound engine on each update. */
export interface LiveStatus {
  /** Register values: bank * 256 + address. */
  regs: Uint8Array;
  /** Non-zero where a register changed since the last update. */
  dirty: Uint8Array;
  /** True when `regs` is a fresh start and nothing should flash. */
  full: boolean;
  /** Levels 0–1: FM1–6, SSG A–C, rhythm, ADPCM. */
  pk: ArrayLike<number>;
  playing: boolean;
}

export type ChipKind = 'opna' | 'opn';
export type Mode = 'pkg' | 'die' | 'reg';
export type CardKind = 'blk' | 'pin' | 'reg' | 'seq';

export interface SeqState {
  /** Sequence index into SQ. */
  i: number;
  /** Current step. */
  k: number;
  done: boolean;
}

export interface UIState {
  mode: Mode;
  pin: number;
  blk: string;
  /** [bank, address] */
  reg: [number, number];
  card: CardKind;
  seq: SeqState | null;
}

export const st: UIState = { mode: 'die', pin: 63, blk: 'op', reg: [0, 0xb4], card: 'blk', seq: null };

export interface PlayerState {
  loaded: boolean;
  playing: boolean;
  dur: number;
  /** Last reported position and when it arrived (performance.now()). */
  t: number;
  tAt: number;
  regs: Uint8Array | null;
  rom: boolean;
  /** Bit mask of drums replaced by WAV files. */
  wavs: number;
  /** The seek bar is being dragged. */
  drag: boolean;
}

export const PL: PlayerState = {
  loaded: false,
  playing: false,
  dur: 0,
  t: 0,
  tAt: 0,
  regs: null,
  rom: false,
  wavs: 0,
  drag: false,
};

/** Highlight target for the register-write beam. */
export type FlashTarget = [number, number] | 'status' | null;

/** Callbacks the 3D scene installs; no-ops until it starts. */
export const hooks = {
  mode: (_m: Mode): void => {},
  sel: (): void => {},
  flash: (_r: FlashTarget): void => {},
  live: (_s: LiveStatus | null): void => {},
  /** Which chip the model stands for: the YM2203 has no rhythm, ADPCM or second register bank. */
  chip: (_c: ChipKind): void => {},
  /** Follows one channel (0–5 FM, 6–8 SSG, 9 rhythm, 10 ADPCM): only its registers and writes stay lit. -1 = all. */
  follow: (_ch: number): void => {},
};
