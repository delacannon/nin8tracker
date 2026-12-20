/**
 * Datasheet data transcribed from the YM2608 Application Manual: pins, die blocks,
 * register map, field help, algorithms, F-Number and detune tables, ADPCM sequences.
 */
export const hx = (n: number): string => '$' + n.toString(16).toUpperCase().padStart(2, '0');
import { esc, type Unit } from './dom.ts';

export type PinDir = 'I' | 'O' | 'I/O';
export interface Pin {
  n: number;
  name: string;
  dir: PinDir;
  g: Unit;
  /** Active low (drawn with an overline). */
  low: boolean;
  /** Pulled up inside. */
  pu: boolean;
}
export interface Block {
  id: string;
  /** Label; '\n' breaks lines. */
  n: string;
  u: Unit;
  /** Rectangle on the die photo: x1, y1, x2, y2. */
  r: [number, number, number, number];
  /** Section id on the page. */
  sec: string;
  pins: number[];
  s: string;
  k: [string, string][];
}
/** Register field: name, high bit, low bit. */
export type Field = [string, number, number];
export interface RegEntry {
  /** Bank: 0 (A1 = 0), 1 (A1 = 1) or 2 (both). */
  b: 0 | 1 | 2;
  a: number[];
  u: Unit;
  t: string;
  f: Field[];
}
/** [name, node positions, edges, carriers] */
export type Algorithm = [string, Record<number, [number, number]>, [number, number][], number[]];
/** [addr, data, R/W, comment] */
export type SeqStep = [string, string, string, string];
export type Sequence = [string, string, SeqStep[]];

export const PINS: Pin[] = [];
{
  const add = (n: number, name: string, dir: PinDir, g: Unit, low?: number, pu?: number) =>
    (PINS[n] = { n, name, dir, g, low: !!low, pu: !!pu });
  add(1, 'GND', 'I', 'pwr');
  for (let i = 0; i < 8; i++) add(2 + i, 'D' + i, 'I/O', 'cpu');
  for (let i = 0; i < 8; i++) add(10 + i, 'IOA' + (7 - i), 'I/O', 'io');
  for (let i = 0; i < 8; i++) add(18 + i, 'IOB' + (7 - i), 'I/O', 'io');
  add(26, 'AGND', 'I', 'pwr');
  add(27, 'ANALOG OUT', 'O', 'ana');
  add(28, 'AVCC', 'I', 'pwr');
  add(29, 'SH1', 'O', 'clk');
  add(30, 'SH2', 'O', 'clk');
  add(31, 'OPO', 'O', 'clk');
  add(32, 'GND', 'I', 'pwr');
  add(33, 'IC', 'I', 'cpu', 1, 1);
  add(34, 'SPOFF', 'O', 'ana');
  add(35, 'AVCC', 'I', 'pwr');
  add(36, 'AD', 'I', 'ana');
  add(37, 'C', 'I', 'ana');
  add(38, 'DA', 'I', 'ana');
  add(39, 'AGND', 'I', 'pwr');
  add(40, 'TEST', 'I', 'cpu', 1, 1);
  add(41, 'DTO', 'I', 'mem');
  add(42, 'A8', 'O', 'mem');
  add(43, 'ROMCS', 'O', 'mem', 1);
  add(44, 'MDEN', 'O', 'mem');
  add(45, 'WE', 'O', 'mem', 1);
  add(46, 'CAS', 'O', 'mem', 1);
  add(47, 'RAS', 'O', 'mem', 1);
  for (let i = 0; i < 8; i++) add(48 + i, 'DM' + i, 'I/O', 'mem');
  add(56, 'IRQ', 'O', 'cpu', 1);
  add(57, 'CS', 'I', 'cpu', 1, 1);
  add(58, 'WR', 'I', 'cpu', 1);
  add(59, 'RD', 'I', 'cpu', 1);
  add(60, 'A0', 'I', 'cpu');
  add(61, 'A1', 'I', 'cpu');
  add(62, 'VCC', 'I', 'pwr');
  add(63, 'φM', 'I', 'clk');
  add(64, 'φS', 'O', 'clk');
}
export const pinName = (p: Pin): string => (p.low ? `<span class="ol">${esc(p.name)}</span>` : esc(p.name));

export const FN: [string, Unit, string][] = [
  ['φM', 'clk', 'Master clock input, standard 8 MHz.'],
  ['φS, SH1, SH2', 'clk', 'Clock (φS) and sync signals (SH1, SH2) for the DAC.'],
  ['OPO', 'clk', 'Serial data output of the FM, ADPCM and rhythm units, to the YM3016 DAC.'],
  ['D0–D7', 'cpu', '8-bit bidirectional data bus to the CPU.'],
  ['CS, RD, WR, A1, A0', 'cpu', 'Control the data bus.'],
  ['IRQ', 'cpu', 'Interrupt output, open drain.'],
  ['IC', 'cpu', 'Initial clear: resets the OPNA.'],
  ['TEST', 'cpu', 'LSI test pin.'],
  ['ANALOG OUT', 'ana', 'Analog output of the SSG unit, source follower.'],
  [
    'AD, C, DA',
    'ana',
    'A/D conversion. AD is the analog input, Vcc/2 ± Vcc/4. C takes the sample-and-hold capacitor. DA takes the A/D reference voltage and connects to the DAC output.',
  ],
  [
    'SPOFF',
    'ana',
    'During A/D the DAC serves as reference generator, so the amplifier and speaker must be cut off; this pin controls that.',
  ],
  ['IOA0–IOA7, IOB0–IOB7', 'io', 'Two 8-bit general-purpose I/O ports, pulled up to Vcc.'],
  ['DM0–DM7', 'mem', 'External memory address (A0–A7), data in (DI0–DI7) and data out (DO1–DO7), multiplexed.'],
  ['A8, DTO', 'mem', 'A8 is external memory address A8; DTO is data output DO0.'],
  [
    'RAS, CAS, WE',
    'mem',
    'External memory control. DRAM connects pin for pin; with ROM, RAS and CAS latch the RAS and CAS halves of the address.',
  ],
  [
    'MDEN, ROMCS',
    'mem',
    'Timing for taking in memory data: MDEN = 1 puts DRAM data on DM1–DM7 and DTO; ROMCS = 0 puts ROM data there.',
  ],
  ['GND, AGND', 'pwr', 'Ground.'],
  ['VCC, AVCC', 'pwr', '+5 V supply.'],
];
export const fnOf = (p: Pin): string => {
  const k = p.name
    .replace(/^D\d$/, 'D0–D7')
    .replace(/^IO[AB]\d$/, 'IOA0–IOA7, IOB0–IOB7')
    .replace(/^DM\d$/, 'DM0–DM7');
  return FN.find((f) => f[0].split(', ').includes(k) || f[0] === k)?.[2] || '';
};

export const BLK: Block[] = [
  {
    id: 'bus',
    n: 'BUS\nCONT',
    u: 'bus',
    r: [287, 180, 352, 280],
    sec: 'bus',
    pins: [61, 60, 59, 58, 57],
    s: 'Bus controller. CS, RD, WR, A1 and A0 select address write, data write, status read, data read, or inactive (CS = 1, D0–D7 high impedance).',
    k: [
      ['A1 = 0', 'SSG, rhythm, FM common, FM CH1–3'],
      ['A1 = 1', 'ADPCM, FM CH4–6'],
      ['Reads', 'status 0, status 1, SSG registers, ID, ADPCM and PCM data'],
    ],
  },
  {
    id: 'reg',
    n: 'REG',
    u: 'bus',
    r: [287, 350, 352, 520],
    sec: 'map',
    pins: [2, 3, 4, 5, 6, 7, 8, 9, 33, 34],
    s: 'Register file behind the data bus. The CPU writes an address, then data; the address stays latched until the next address write.',
    k: [
      ['Data bus', '8 bits, bidirectional'],
      ['FM data write wait', '83 cycles ($21–$9E), 47 ($A0–$B6)'],
      ['Rhythm $10 wait', '576 cycles'],
    ],
  },
  {
    id: 'ioa',
    n: 'I/O BUF\n(A)',
    u: 'ssg',
    r: [290, 603, 352, 672],
    sec: 'ssg',
    pins: [10, 11, 12, 13, 14, 15, 16, 17],
    s: 'General-purpose 8-bit port A, pulled up to Vcc. Direction in $07 D6, data at $0E.',
    k: [
      ['Pins', 'IOA0–IOA7'],
      ['After reset', 'input'],
    ],
  },
  {
    id: 'iob',
    n: 'I/O BUF\n(B)',
    u: 'ssg',
    r: [290, 742, 352, 808],
    sec: 'ssg',
    pins: [18, 19, 20, 21, 22, 23, 24, 25],
    s: 'General-purpose 8-bit port B, pulled up to Vcc. Direction in $07 D7, data at $0F.',
    k: [
      ['Pins', 'IOB0–IOB7'],
      ['After reset', 'input'],
    ],
  },
  {
    id: 'ssg',
    n: 'SSG',
    u: 'ssg',
    r: [590, 180, 688, 247],
    sec: 'ssg',
    pins: [],
    s: 'Three square-wave tone generators (duty 1:1) and a noise generator, software-compatible with the YM2203.',
    k: [
      ['Tone', 'φM / (64 × TP), TP 1–4095'],
      ['At 8 MHz', '30.5 Hz to 125 kHz'],
      ['Level', '16 fixed steps or 32-step envelope'],
    ],
  },
  {
    id: 'dac',
    n: 'DAC',
    u: 'ana',
    r: [760, 180, 858, 265],
    sec: 'ssg',
    pins: [27, 28, 26],
    s: 'The SSG DAC. Each channel has a 5-bit logarithmic DAC; the three are mixed inside and leave on ANALOG OUT.',
    k: [
      ['Output', '0.80–1.10 Vpp, 3 voices at max, RL = 470 Ω'],
      ['Type', 'source follower'],
    ],
  },
  {
    id: 'rrom',
    n: 'RHYTHM ROM',
    u: 'rhy',
    r: [388, 282, 538, 350],
    sec: 'rhythm',
    pins: [],
    s: 'Built-in ROM of ADPCM drum samples.',
    k: [['Sounds', 'bass drum, snare, top cymbal, hi-hat, tom, rimshot']],
  },
  {
    id: 'rhy',
    n: 'RHYTHM',
    u: 'rhy',
    r: [590, 282, 690, 350],
    sec: 'rhythm',
    pins: [],
    s: 'Plays the rhythm ROM by events, six voices at once, each with its own level and L/R output.',
    k: [
      ['Total level', '−47.25 to 0 dB, 64 steps'],
      ['Instrument level', '−23.25 to 0 dB, 32 steps'],
    ],
  },
  {
    id: 'pg',
    n: 'PG',
    u: 'fm',
    r: [422, 384, 522, 452],
    sec: 'fm',
    pins: [],
    s: 'Phase generator. Gives each slot its frequency from F-Number and block, multiple and detune, plus LFO pitch modulation.',
    k: [
      ['F-Number', '11 bits + 3-bit block'],
      ['Multiple', '×½, ×1 … ×15'],
      ['Detune', '±3 steps, by key code'],
    ],
  },
  {
    id: 'op',
    n: 'OP',
    u: 'fm',
    r: [590, 384, 690, 452],
    sec: 'fm',
    pins: [],
    s: "The operator: a sine generator time-shared across 6 channels × 4 slots = 24 slots. One of eight algorithms wires each channel's four slots; slot 1 has self-feedback.",
    k: [
      ['Channels', '6, or 3 when SCH = 0'],
      ['Algorithms', '8'],
      ['Feedback', 'off, π/16 … 4π'],
    ],
  },
  {
    id: 'eg',
    n: 'EG',
    u: 'fm',
    r: [590, 486, 690, 552],
    sec: 'fm',
    pins: [],
    s: 'Envelope generator: attack, decay, sustain and release rates, sustain and total level, key scaling and SSG-type envelopes.',
    k: [
      ['Range', '96 dB, 0.75 dB steps'],
      ['Rates', 'AR, DR, SR 32 steps; RR 16'],
      ['Effective rate', '2R + Rks, max 63'],
    ],
  },
  {
    id: 'tlfo',
    n: 'TIMER\n& LFO',
    u: 'fm',
    r: [422, 486, 522, 552],
    sec: 'fm',
    pins: [],
    s: 'Sine-wave LFO feeding pitch modulation to the PG and amplitude modulation to the EG.',
    k: [
      ['Speeds', '8, from 3.98 to 72.2 Hz'],
      ['PMS', 'up to 80 cents'],
      ['AMS', 'up to 11.8 dB'],
    ],
  },
  {
    id: 'acc',
    n: 'ACC',
    u: 'bus',
    r: [760, 384, 858, 452],
    sec: 'fm',
    pins: [31],
    s: 'Accumulator. Sums the FM, rhythm and ADPCM outputs into the serial stream on OPO for the YM3016 DAC.',
    k: [
      ['Output', 'serial, 2 channels via YM3016'],
      ['L/R', 'per FM channel, rhythm voice and ADPCM'],
    ],
  },
  {
    id: 'tgen',
    n: 'TIMING\nGEN',
    u: 'clk',
    r: [760, 468, 858, 552],
    sec: 'elec',
    pins: [63, 64, 29, 30],
    s: 'Timing generator. Takes the master clock φM and makes the DAC clock φS and the sync signals SH1 and SH2.',
    k: [
      ['φM', '8.0 MHz max, duty 40–60%'],
      ['Prescaler', '$2D, $2E, $2F'],
    ],
  },
  {
    id: 'adpcm',
    n: 'ADPCM',
    u: 'adp',
    r: [525, 605, 692, 672],
    sec: 'adpcm',
    pins: [],
    s: '4-bit ADPCM analysis (recording) and synthesis (playback), with external memory or data passed through the CPU.',
    k: [
      ['Analysis', '2–16 kHz'],
      ['Synthesis', '2–55.5 kHz'],
      ['Interpolation', 'linear, 55.5 kHz'],
    ],
  },
  {
    id: 'cmp',
    n: 'CMP',
    u: 'ana',
    r: [762, 586, 860, 690],
    sec: 'adpcm',
    pins: [35, 38, 37, 36, 39],
    s: 'Comparator for A/D conversion. The input on AD is held on capacitor C and compared with the DAC reference on DA.',
    k: [
      ['Input range', 'Vcc/2 ± Vcc/4'],
      ['Resolution', '8 bits'],
    ],
  },
  {
    id: 'tmr',
    n: 'TIMER',
    u: 'fm',
    r: [425, 742, 490, 808],
    sec: 'timers',
    pins: [56],
    s: 'Timers A (10 bits) and B (8 bits). When one runs out it sets its flag and can pull IRQ low.',
    k: [
      ['Timer A', '9 µs – 9.216 ms at 8 MHz'],
      ['Timer B', '144 µs – 36.864 ms'],
    ],
  },
  {
    id: 'mem',
    n: 'MEMORY CONTROL',
    u: 'adp',
    r: [525, 742, 862, 808],
    sec: 'adpcm',
    pins: [48, 49, 50, 51, 52, 53, 54, 55, 41, 42, 43, 44, 45, 46, 47],
    s: 'Controller for the ADPCM memory: DRAM (× 1 or × 8 bits) or ROM, up to 256 KB, with address and data multiplexed on DM0–DM7.',
    k: [
      ['Capacity', '256 KB max'],
      ['Types', 'DRAM × 1 bit, DRAM × 8 bits, ROM'],
    ],
  },
];
export const blkOfPin: Record<number, string> = {};
BLK.forEach((b) => b.pins.forEach((n) => (blkOfPin[n] = b.id)));
export const byId: Record<string, Block> = Object.fromEntries(BLK.map((b) => [b.id, b]));

const slotA = (b: number) => [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14].map((i) => b + i);
export const RG: RegEntry[] = (
  [
    [0, [0, 2, 4], 'ssg', 'Tone period, fine (A, B, C)', [['Fine tune', 7, 0]]],
    [0, [1, 3, 5], 'ssg', 'Tone period, coarse (A, B, C)', [['Coarse tune', 3, 0]]],
    [0, [6], 'ssg', 'Noise period', [['Period', 4, 0]]],
    [
      0,
      [7],
      'ssg',
      'Enable (0 = on), I/O direction (1 = out)',
      [
        ['IOB', 7, 7],
        ['IOA', 6, 6],
        ['/Noise C B A', 5, 3],
        ['/Tone C B A', 2, 0],
      ],
    ],
    [
      0,
      [8, 9, 10],
      'ssg',
      'Amplitude A, B, C',
      [
        ['M', 4, 4],
        ['Level', 3, 0],
      ],
    ],
    [0, [11], 'ssg', 'Envelope period, fine', [['Fine tune', 7, 0]]],
    [0, [12], 'ssg', 'Envelope period, coarse', [['Coarse tune', 7, 0]]],
    [
      0,
      [13],
      'ssg',
      'Envelope shape',
      [
        ['CON', 3, 3],
        ['ATT', 2, 2],
        ['ALT', 1, 1],
        ['HLD', 0, 0],
      ],
    ],
    [0, [14], 'ssg', 'I/O port A data', [['Port A', 7, 0]]],
    [0, [15], 'ssg', 'I/O port B data', [['Port B', 7, 0]]],
    [
      0,
      [16],
      'rhy',
      'Dump / rhythm key on',
      [
        ['DM', 7, 7],
        ['RIM', 5, 5],
        ['TOM', 4, 4],
        ['HH', 3, 3],
        ['TOP', 2, 2],
        ['SD', 1, 1],
        ['BD', 0, 0],
      ],
    ],
    [0, [17], 'rhy', 'Rhythm total level', [['RTL', 5, 0]]],
    [0, [18], 'rhy', 'LSI test', [['Test', 7, 0]]],
    [
      0,
      [24, 25, 26, 27, 28, 29],
      'rhy',
      'Output select / instrument level: BD, SD, TOP, HH, TOM, RIM',
      [
        ['L', 7, 7],
        ['R', 6, 6],
        ['IL', 4, 0],
      ],
    ],
    [0, [0x21], 'fm', 'LSI test', [['Test', 7, 0]]],
    [
      0,
      [0x22],
      'fm',
      'LFO frequency control',
      [
        ['ON', 3, 3],
        ['Freq', 2, 0],
      ],
    ],
    [0, [0x24], 'fm', 'Timer A, upper 8 bits', [['N9–N2', 7, 0]]],
    [0, [0x25], 'fm', 'Timer A, lower 2 bits', [['N1–N0', 1, 0]]],
    [0, [0x26], 'fm', 'Timer B', [['Timer B', 7, 0]]],
    [
      0,
      [0x27],
      'fm',
      'Timer control, CH3 mode',
      [
        ['Mode', 7, 6],
        ['Rst B', 5, 5],
        ['Rst A', 4, 4],
        ['En B', 3, 3],
        ['En A', 2, 2],
        ['Ld B', 1, 1],
        ['Ld A', 0, 0],
      ],
    ],
    [
      0,
      [0x28],
      'fm',
      'Key on/off',
      [
        ['Slot', 7, 4],
        ['CH', 2, 0],
      ],
    ],
    [
      0,
      [0x29],
      'fm',
      'IRQ enable, SCH',
      [
        ['SCH', 7, 7],
        ['IRQ enable', 4, 0],
      ],
    ],
    [0, [0x2d], 'fm', 'Prescaler set', []],
    [0, [0x2e], 'fm', 'Prescaler: 1/3 or 1/6 select', []],
    [0, [0x2f], 'fm', 'Prescaler: divider to 1/2', []],
    [
      2,
      slotA(0x30),
      'fm',
      'Detune / multiple',
      [
        ['DT', 6, 4],
        ['Multi', 3, 0],
      ],
    ],
    [2, slotA(0x40), 'fm', 'Total level', [['TL', 6, 0]]],
    [
      2,
      slotA(0x50),
      'fm',
      'Key scale / attack rate',
      [
        ['KS', 7, 6],
        ['AR', 4, 0],
      ],
    ],
    [
      2,
      slotA(0x60),
      'fm',
      'AM on / decay rate',
      [
        ['AMON', 7, 7],
        ['DR', 4, 0],
      ],
    ],
    [2, slotA(0x70), 'fm', 'Sustain rate', [['SR', 4, 0]]],
    [
      2,
      slotA(0x80),
      'fm',
      'Sustain level / release rate',
      [
        ['SL', 7, 4],
        ['RR', 3, 0],
      ],
    ],
    [2, slotA(0x90), 'fm', 'SSG-type envelope control', [['SSG-EG', 3, 0]]],
    [2, [0xa0, 0xa1, 0xa2], 'fm', 'F-Number 1 (F8–F1)', [['F-Num 1', 7, 0]]],
    [
      2,
      [0xa4, 0xa5, 0xa6],
      'fm',
      'Block / F-Number 2 (F11–F9)',
      [
        ['Block', 5, 3],
        ['F-Num 2', 2, 0],
      ],
    ],
    [0, [0xa8, 0xa9, 0xaa], 'fm', 'CH3 slot F-Number 1', [['3CH F-Num 1', 7, 0]]],
    [
      0,
      [0xac, 0xad, 0xae],
      'fm',
      'CH3 slot block / F-Number 2',
      [
        ['3CH Block', 5, 3],
        ['3CH F-Num 2', 2, 0],
      ],
    ],
    [
      2,
      [0xb0, 0xb1, 0xb2],
      'fm',
      'Self-feedback / connection',
      [
        ['FB', 5, 3],
        ['Connect', 2, 0],
      ],
    ],
    [
      2,
      [0xb4, 0xb5, 0xb6],
      'fm',
      'Output L/R, AMS, PMS',
      [
        ['L', 7, 7],
        ['R', 6, 6],
        ['AMS', 5, 4],
        ['PMS', 2, 0],
      ],
    ],
    [0, [0xff], 'bus', 'Device ID code (read only)', [['ID No.', 7, 0]]],
    [
      1,
      [0],
      'adp',
      'Control 1',
      [
        ['Start', 7, 7],
        ['Rec', 6, 6],
        ['Mem data', 5, 5],
        ['Repeat', 4, 4],
        ['SP off', 3, 3],
        ['Reset', 0, 0],
      ],
    ],
    [
      1,
      [1],
      'adp',
      'Control 2',
      [
        ['L', 7, 7],
        ['R', 6, 6],
        ['Sample', 3, 3],
        ['DA/AD', 2, 2],
        ['RAM type', 1, 1],
        ['ROM', 0, 0],
      ],
    ],
    [1, [2], 'adp', 'Start address L', [['Start L', 7, 0]]],
    [1, [3], 'adp', 'Start address H', [['Start H', 7, 0]]],
    [1, [4], 'adp', 'Stop address L', [['Stop L', 7, 0]]],
    [1, [5], 'adp', 'Stop address H', [['Stop H', 7, 0]]],
    [1, [6], 'adp', 'Prescale L', [['N7–N0', 7, 0]]],
    [1, [7], 'adp', 'Prescale H', [['N10–N8', 2, 0]]],
    [1, [8], 'adp', 'ADPCM data (read/write)', [['ADPCM data', 7, 0]]],
    [1, [9], 'adp', 'Delta-N L', [['d7–d0', 7, 0]]],
    [1, [10], 'adp', 'Delta-N H', [['d15–d8', 7, 0]]],
    [1, [11], 'adp', 'Level control', [['Level', 7, 0]]],
    [1, [12], 'adp', 'Limit address L', [['Limit L', 7, 0]]],
    [1, [13], 'adp', 'Limit address H', [['Limit H', 7, 0]]],
    [1, [14], 'adp', 'DAC data', [['DAC data', 7, 0]]],
    [1, [15], 'adp', 'PCM data (read only)', [['PCM data', 7, 0]]],
    [
      1,
      [16],
      'adp',
      'Flag control',
      [
        ['IRQ reset', 7, 7],
        ['Mask ZERO', 4, 4],
        ['Mask BRDY', 3, 3],
        ['Mask EOS', 2, 2],
        ['Mask TB', 1, 1],
        ['Mask TA', 0, 0],
      ],
    ],
  ] as [RegEntry['b'], number[], Unit, string, Field[]][]
).map(([b, a, u, t, f]) => ({ b, a, u, t, f }));
export const FI: Record<string, string> = {
  DT: 'Detune 0–7; D6 is the sign. 1–3 raise, 5–7 lower.',
  Multi: '0 = ×½, 1–15 = ×1 … ×15',
  TL: '0.75 dB per step; $00 loudest, $7F about 96 dB down',
  KS: 'Key scale 0–3; 0 = off, 3 = strongest',
  AR: 'Attack rate, 32 steps; 0 never starts',
  AMON: '1 = LFO amplitude modulation on this slot',
  DR: 'Decay rate, 32 steps; 0 holds the peak',
  SR: 'Sustain rate, 32 steps; 0 holds the sustain level',
  SL: 'Weights 24, 12, 6, 3 dB; all 1 = 93 dB',
  RR: 'Release rate, 16 steps',
  'SSG-EG': 'D3 = 1 enables shapes 0–7',
  FB: 'Slot 1 feedback: off, π/16 … 4π',
  Connect: 'Algorithm 0–7',
  AMS: '0, 1.4, 5.9, 11.8 dB',
  PMS: '0, 3.4, 6.7, 10, 14, 20, 40, 80 cents',
  L: '1 = output left',
  R: '1 = output right',
  Block: 'Octave 0–7',
  SCH: '0 = 3 FM channels (OPN mode), 1 = 6 channels',
  Mode: 'CH3 mode: 00 normal, 01 CSM, 10 effect',
  'IRQ enable': 'D4 ZERO, D3 BRDY, D2 EOS, D1 timer B, D0 timer A',
  Slot: 'D7–D4 key slots 4, 3, 2, 1',
  CH: '000–010 CH1–3, 100–110 CH4–6',
  ON: '1 = LFO on',
  Freq: '3.98, 5.56, 6.02, 6.37, 6.88, 9.63, 48.1, 72.2 Hz',
  DM: '1 = dump (stop) the flagged instruments, 0 = key on',
  RTL: '−47.25 to 0 dB, 0.75 dB steps',
  IL: '−23.25 to 0 dB, 0.75 dB steps',
  M: '0 = fixed level, 1 = envelope',
  Level: 'All 1 = loudest',
  Start: '1 starts analysis or synthesis',
  Rec: '1 = analysis (record), 0 = synthesis',
  'Mem data': '1 = external memory, 0 = CPU data',
  Repeat: '1 = loop between start and stop',
  'SP off': '1 sets SPOFF high to cut the speaker amp',
  Reset: '1 resets synthesis; clear Repeat first',
  Sample: '1 starts A/D or D/A',
  'DA/AD': '1 = D/A of $0E data, 0 = A/D',
  'RAM type': '1 = × 8-bit DRAM, 0 = × 1-bit',
  ROM: '1 = ROM, 0 = DRAM',
  'IRQ reset': '1 clears all status flags; masks ignored',
};
export const regAt: [Record<number, RegEntry>, Record<number, RegEntry>] = [{}, {}];
RG.forEach((e) => (e.b === 2 ? [0, 1] : [e.b]).forEach((bk) => e.a.forEach((a) => (regAt[bk][a] = e))));
export const fmtA = (a: number[]): string =>
  a.length === 12
    ? `${hx(a[0])}–${hx(a[11])}`
    : a.length > 2 && a.every((v, i) => !i || v === a[i - 1] + 1)
      ? `${hx(a[0])}–${hx(a[a.length - 1])}`
      : a.map(hx).join(', ');
export const SLN = ['S1', 'S3', 'S2', 'S4'];
export const regWho = (bk: number, a: number, e: RegEntry): string => {
  const off = bk ? 3 : 0;
  if (a >= 0x30 && a <= 0x9e) return `CH${(a & 3) + 1 + off}, slot ${SLN[(a >> 2) & 3]}`;
  if (a >= 0xa8 && a <= 0xae)
    return `CH3, slot ${({ 8: 'S3', 9: 'S1', 10: 'S2', 12: 'S3', 13: 'S1', 14: 'S2' } as Record<number, string>)[a & 15]}`;
  if (a >= 0xa0 && a <= 0xb6) return `CH${(a & 3) + 1 + off}`;
  if (a >= 0x18 && a <= 0x1d && !bk)
    return ['Bass drum', 'Snare drum', 'Top cymbal', 'Hi-hat', 'Tom', 'Rimshot'][a - 0x18];
  if (a <= 10 && !bk && e.u === 'ssg' && a !== 6 && a !== 7) return `Channel ${'ABC'[a < 6 ? a >> 1 : a - 8]}`;
  return '';
};
/**
 * Whose register it is: 0–5 FM CH1–6, 6–8 SSG A–C, 9 the rhythm unit, 10 ADPCM, 100 shared by the FM channels (key-on, LFO),
 * 101 shared by the SSG channels (noise, mixer, envelope), -1 anything else.
 */
export const chanOfReg = (bk: number, a: number, e: RegEntry): number => {
  if (e.u === 'ssg') return a < 6 ? 6 + (a >> 1) : a >= 8 && a <= 10 ? a - 2 : 101;
  if (e.u === 'rhy') return 9;
  if (e.u === 'adp') return 10;
  if (e.u !== 'fm') return -1;
  if (a === 0x28 || a === 0x22) return 100;
  if (a >= 0xa8 && a <= 0xae) return bk ? -1 : 2;
  if (a >= 0x30 && a <= 0xb6) return (a & 3) < 3 ? (a & 3) + bk * 3 : -1;
  return -1;
};
/** True when a register stays lit while one channel is followed. */
export const litFor = (follow: number, code: number): boolean =>
  follow < 0 || code === follow || (code === 100 && follow < 6) || (code === 101 && follow >= 6 && follow < 9);

/** The die block a register write ends in: where its value is used. */
export const blkOfReg = (bk: number, a: number, e: RegEntry): string => {
  if (e.u === 'ssg') return 'ssg';
  if (e.u === 'rhy') return 'rhy';
  if (e.u === 'adp') return 'adpcm';
  if (e.u === 'io') return a === 0x0f ? 'iob' : 'ioa';
  if (!bk && a >= 0x24 && a <= 0x27) return 'tmr';
  if (a === 0x22) return 'tlfo';
  if (a === 0x28) return 'eg';
  if (a >= 0x30 && a <= 0x3f) return 'pg';
  if (a >= 0x40 && a <= 0x9f) return 'eg';
  if (a >= 0xa0 && a <= 0xaf) return 'pg';
  if (a >= 0xb0 && a <= 0xb3) return 'op';
  if (a >= 0xb4 && a <= 0xb7) return 'acc';
  return 'reg';
};
export const waitOf = (_bk: number, a: number, e: RegEntry): [number, number] => {
  if (e.u === 'ssg' || e.u === 'adp' || e.u === 'bus') return [0, 0];
  if (e.u === 'rhy') return [17, a === 16 ? 576 : 83];
  return [17, a >= 0xa0 ? 47 : 83];
};

export const ALG: Algorithm[] = [
  [
    'Serial 4-stage',
    { 1: [0, 1], 2: [1, 1], 3: [2, 1], 4: [3, 1] },
    [
      [1, 2],
      [2, 3],
      [3, 4],
    ],
    [4],
  ],
  [
    'Double modulation, serial 3-stage',
    { 1: [0, 0.35], 2: [0, 1.65], 3: [1.3, 1], 4: [2.5, 1] },
    [
      [1, 3],
      [2, 3],
      [3, 4],
    ],
    [4],
  ],
  [
    'Double modulation 1',
    { 1: [1.3, 0.35], 2: [0, 1.65], 3: [1.3, 1.65], 4: [2.5, 1] },
    [
      [1, 4],
      [2, 3],
      [3, 4],
    ],
    [4],
  ],
  [
    'Double modulation 2',
    { 1: [0, 0.35], 2: [1.3, 0.35], 3: [1.3, 1.65], 4: [2.5, 1] },
    [
      [1, 2],
      [2, 4],
      [3, 4],
    ],
    [4],
  ],
  [
    'Serial 2 + parallel 2',
    { 1: [0.6, 0.35], 2: [1.9, 0.35], 3: [0.6, 1.65], 4: [1.9, 1.65] },
    [
      [1, 2],
      [3, 4],
    ],
    [2, 4],
  ],
  [
    'Common modulation, 3 parallel',
    { 1: [0.6, 1], 2: [1.9, 0], 3: [1.9, 1], 4: [1.9, 2] },
    [
      [1, 2],
      [1, 3],
      [1, 4],
    ],
    [2, 3, 4],
  ],
  ['Serial 2 + 2 sines', { 1: [0.6, 0], 2: [1.9, 0], 3: [1.9, 1], 4: [1.9, 2] }, [[1, 2]], [2, 3, 4]],
  ['4 parallel sines', { 1: [0.6, 0], 2: [0.6, 0.67], 3: [0.6, 1.33], 4: [0.6, 2] }, [], [1, 2, 3, 4]],
];
export const ALGD = [
  'S4 and S3 make the basic tone; S2 and S1 colour it. Rich, brassy harmonics.',
  'S3 takes the mix of S2 and S1. Like 0 with more control.',
  'S4 is modulated by two paths, S1 and S2→S3.',
  'Like 2, but the feedback slot reaches S4 through S2. S2 and S1 suit noisy attacks.',
  'Two 2-operator FM voices in parallel; fine for two-part tones.',
  'One modulator S1 drives three carriers.',
  'One 2-operator FM voice plus two sines.',
  'Four sines added; organ-like, chorus with detune.',
];

export const FNT: [string, number, number, string, string, string, number, number, number][] = [
  ['C♯', 277.2, 654.0, '010', '1000', '1110', 0, 0, 0],
  ['D', 293.7, 692.8, '010', '1011', '0100', 0, 0, 0],
  ['D♯', 311.1, 734.0, '010', '1101', '1110', 0, 0, 0],
  ['E', 329.6, 777.7, '011', '0000', '1001', 0, 0, 0],
  ['F', 349.2, 823.9, '011', '0011', '0111', 0, 0, 0],
  ['F♯', 370.0, 872.9, '011', '0110', '1000', 0, 0, 0],
  ['G', 392.0, 924.8, '011', '1001', '1100', 0, 1, 1],
  ['G♯', 415.3, 979.8, '011', '1101', '0011', 0, 1, 1],
  ['A', 440.0, 1038.1, '100', '0000', '1110', 1, 0, 2],
  ['A♯', 466.2, 1099.8, '100', '0100', '1100', 1, 0, 2],
  ['B', 493.9, 1165.2, '100', '1000', '1101', 1, 1, 3],
  ['C', 523.3, 1234.5, '100', '1101', '0010', 1, 1, 3],
];

export const DT = [
  [0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8, 8, 8, 8],
  [1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8, 8, 9, 10, 11, 12, 13, 14, 16, 16, 16, 16],
  [2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 20, 22, 22, 22, 22],
];
export const DTHZ: Record<number, string> = {
  0: '0.000',
  1: '0.053',
  2: '0.106',
  3: '0.159',
  4: '0.212',
  5: '0.264',
  6: '0.317',
  7: '0.370',
  8: '0.423',
  9: '0.476',
  10: '0.529',
  11: '0.582',
  12: '0.635',
  13: '0.688',
  14: '0.741',
  16: '0.846',
  17: '0.899',
  19: '1.005',
  20: '1.058',
  22: '1.164',
};
export const kcOf = (B: number, F: number): number => {
  const b = (i: number) => (F >> (i - 1)) & 1;
  const n4 = b(11),
    n3 = (b(11) & (b(10) | b(9) | b(8))) | ((1 - b(11)) & b(10) & b(9) & b(8));
  return B * 4 + n4 * 2 + n3;
};

export const SSE: [number, number][][] = [
  [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
    [2, 0],
    [2, 1],
    [3, 0],
    [3, 1],
    [4, 0],
    [4, 1],
  ],
  [
    [0, 0],
    [0, 1],
    [1, 0],
    [4, 0],
  ],
  [
    [0, 0],
    [0, 1],
    [1, 0],
    [2, 1],
    [3, 0],
    [4, 1],
  ],
  [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
    [4, 1],
  ],
  [
    [0, 0],
    [1, 1],
    [1, 0],
    [2, 1],
    [2, 0],
    [3, 1],
    [3, 0],
    [4, 1],
    [4, 0],
  ],
  [
    [0, 0],
    [1, 1],
    [4, 1],
  ],
  [
    [0, 0],
    [1, 1],
    [2, 0],
    [3, 1],
    [4, 0],
  ],
  [
    [0, 0],
    [1, 1],
    [1, 0],
    [4, 0],
  ],
];

export const LFO = [3.98, 5.56, 6.02, 6.37, 6.88, 9.63, 48.1, 72.2];
export const PMS = [0, 3.4, 6.7, 10, 14, 20, 40, 80];
export const AMS = [0, 1.4, 5.9, 11.8];

export const SQ: Sequence[] = [
  [
    'RAM write',
    'CPU → OPNA → RAM',
    [
      ['10', '13', 'W', 'Enable flags BRDY and EOS'],
      ['10', '80', 'W', 'Reset all flags'],
      ['00', '60', 'W', 'Memory write mode'],
      ['01', '00/02', 'W', 'Memory type'],
      ['02', '××', 'W', 'Start address L'],
      ['03', '××', 'W', 'Start address H'],
      ['04', '△△', 'W', 'Stop address L'],
      ['05', '△△', 'W', 'Stop address H'],
      ['0C', '□□', 'W', 'Limit address L'],
      ['0D', '□□', 'W', 'Limit address H'],
      ['08', 'xx', 'W', 'Write data (loop from here)'],
      ['10', '1B', 'W', 'Reset flag BRDY'],
      ['10', '13', 'W', 'Enable only EOS and BRDY'],
      ['--', '', 'R', 'Read status 1: EOS = 1 ends; BRDY = 1 writes the next byte'],
      ['00', '00', 'W', 'End'],
      ['10', '80', 'W', 'Reset all flags'],
    ],
  ],
  [
    'RAM/ROM read',
    'memory → OPNA → CPU',
    [
      ['10', '13', 'W', 'Enable flags BRDY and EOS'],
      ['10', '80', 'W', 'Reset all flags'],
      ['00', '20', 'W', 'Memory read mode'],
      ['01', '00–02', 'W', 'Memory type'],
      ['02', '××', 'W', 'Start address L'],
      ['03', '××', 'W', 'Start address H'],
      ['04', '△△', 'W', 'Stop address L'],
      ['05', '△△', 'W', 'Stop address H'],
      ['0C', '□□', 'W', 'Limit address L'],
      ['0D', '□□', 'W', 'Limit address H'],
      ['08', '', 'R', 'Read data (loop; the first two reads are dummies)'],
      ['10', '1B', 'W', 'Reset flag BRDY'],
      ['10', '13', 'W', 'Enable only EOS and BRDY'],
      ['--', '', 'R', 'Read status 1: BRDY = 1 reads the next byte; read the last two bytes regardless; EOS = 1 ends'],
      ['00', '00', 'W', 'End'],
      ['10', '80', 'W', 'Reset all flags'],
    ],
  ],
  [
    'Record to memory',
    'OPNA → memory',
    [
      ['10', '1B', 'W', 'Enable flag EOS'],
      ['10', '80', 'W', 'Reset all flags'],
      ['00', '68', 'W', 'Analysis (memory) mode, SP off'],
      ['01', '00/02', 'W', 'Memory type'],
      ['02', '××', 'W', 'Start address L'],
      ['03', '××', 'W', 'Start address H'],
      ['04', '△△', 'W', 'Stop address L'],
      ['05', '△△', 'W', 'Stop address H'],
      ['0C', '□□', 'W', 'Limit address L'],
      ['0D', '□□', 'W', 'Limit address H'],
      ['06', 'F4', 'W', 'Sample rate L (8 kHz: NPRE = 500)'],
      ['07', '01', 'W', 'Sample rate H'],
      ['00', 'E8', 'W', 'Start: analysis begins as D7 goes to 1'],
      ['--', '', 'R', 'Read status 1 until EOS = 1'],
      ['00', '00', 'W', 'End'],
      ['10', '80', 'W', 'Reset all flags'],
    ],
  ],
  [
    'Play from memory',
    'memory → OPNA',
    [
      ['10', '1B', 'W', 'Enable flag EOS'],
      ['10', '80', 'W', 'Reset all flags'],
      ['00', '20/30', 'W', 'Synthesis (memory) mode'],
      ['01', '40–42', 'W', 'Memory type, output to R'],
      ['02', '××', 'W', 'Start address L'],
      ['03', '××', 'W', 'Start address H'],
      ['04', '△△', 'W', 'Stop address L'],
      ['05', '△△', 'W', 'Stop address H'],
      ['0C', '□□', 'W', 'Limit address L'],
      ['0D', '□□', 'W', 'Limit address H'],
      ['09', 'DE', 'W', 'Sample rate L (8 kHz: ΔN = 9438)'],
      ['0A', '24', 'W', 'Sample rate H'],
      ['0B', '00–FF', 'W', 'Output level'],
      ['00', 'A0/B0', 'W', 'Start: synthesis begins as D7 goes to 1'],
      ['--', '', 'R', 'Read status 1 until EOS = 1'],
      ['00', 'A1', 'W', 'Force stop'],
      ['00', '00', 'W', 'End'],
      ['10', '80', 'W', 'Reset all flags'],
    ],
  ],
  [
    'Record to CPU',
    'OPNA → CPU',
    [
      ['10', '17', 'W', 'Enable flag BRDY'],
      ['10', '80', 'W', 'Reset all flags'],
      ['00', 'C8', 'W', 'Analysis (CPU) mode, SP off'],
      ['06', 'F4', 'W', 'Sample rate L (8 kHz: NPRE = 500)'],
      ['07', '01', 'W', 'Sample rate H'],
      ['08', '', 'R', 'Read data (the first is a dummy)'],
      ['10', '80', 'W', 'Reset flags'],
      ['--', '', 'R', 'Read status 1: BRDY = 1 reads the next byte'],
      ['00', '48', 'W', 'End'],
      ['00', '00', 'W', ''],
      ['10', '80', 'W', 'Reset all flags'],
    ],
  ],
  [
    'Play from CPU',
    'CPU → OPNA',
    [
      ['10', '17', 'W', 'Enable flag BRDY'],
      ['10', '80', 'W', 'Reset all flags'],
      ['00', '80', 'W', 'Synthesis (CPU) mode'],
      ['01', 'C0', 'W', 'Output L and R'],
      ['09', 'DE', 'W', 'Sample rate L (8 kHz: ΔN = 9438)'],
      ['0A', '24', 'W', 'Sample rate H'],
      ['0B', 'xx', 'W', 'Volume'],
      ['08', 'xx', 'W', 'Write data'],
      ['10', '80', 'W', 'Reset flags'],
      ['--', '', 'R', 'Read status 1: BRDY = 1 writes the next byte'],
      ['00', '00', 'W', 'End'],
      ['10', '80', 'W', 'Reset all flags'],
    ],
  ],
  [
    'A/D conversion',
    'analog → CPU',
    [
      ['10', '1B', 'W', 'Enable flag EOS'],
      ['10', '80', 'W', 'Reset all flags'],
      ['06', 'F4', 'W', 'Sample rate L (8 kHz: NPRE = 500)'],
      ['07', '01', 'W', 'Sample rate H'],
      ['00', '08', 'W', 'Speaker off'],
      ['01', '08', 'W', 'Start A/D'],
      ['--', '', 'R', 'Read status 1: EOS = 1 means data ready'],
      ['0F', 'xx', 'R', 'Read PCM data'],
      ['10', '80', 'W', 'Reset flags'],
      ['00', '00', 'W', 'End'],
      ['10', '80', 'W', 'Reset all flags'],
    ],
  ],
  [
    'D/A conversion',
    'CPU → analog',
    [
      ['10', '1B', 'W', 'Enable flag EOS'],
      ['10', '80', 'W', 'Reset all flags'],
      ['06', 'F4', 'W', 'Sample rate L (8 kHz: NPRE = 500)'],
      ['07', '01', 'W', 'Sample rate H'],
      ['01', 'CC', 'W', 'Start D/A'],
      ['0E', 'xx', 'W', 'Write DAC data'],
      ['--', '', 'R', 'Read status 1: EOS = 1 resets and writes the next byte'],
      ['10', '80', 'W', 'Reset flags'],
      ['00', '00', 'W', 'End'],
      ['10', '80', 'W', 'Reset all flags'],
    ],
  ],
];
