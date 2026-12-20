// src/core/tables.ts
/**
* Lookup tables and constants for the YM2608 emulator.
*
* The manual does not document the internal tables (log-sine, envelope increments,
* LFO step lengths, ADPCM-A steps); these follow MAME's published OPN research.
*/
/** Default YM2608 master clock (φM) in Hz. */
const DEFAULT_CLOCK = 7987200;
/** Chip sample rate at the default clock: φM / 144 ≈ 55.5 kHz. */
const BASE_RATE = DEFAULT_CLOCK / 144;
const TL_LEN = 6656;
const MAXATT = 1023;
/** Total-level (exponent) table. */
const TLT = new Int32Array(TL_LEN);
/** Log-sine table. */
const SINT = /* @__PURE__ */ new Int32Array(1024);
for (let x = 0; x < 256; x++) {
	let n = Math.floor(65536 / Math.pow(2, (x + 1) / 256));
	n >>= 4;
	n = n & 1 ? (n >> 1) + 1 : n >> 1;
	n <<= 2;
	for (let i = 0; i < 13; i++) {
		TLT[x * 2 + i * 2 * 256] = n >> i;
		TLT[x * 2 + 1 + i * 2 * 256] = -(n >> i);
	}
}
for (let i = 0; i < 1024; i++) {
	const m = Math.sin((i * 2 + 1) * Math.PI / 1024);
	const o = 8 * Math.log(1 / Math.abs(m)) / Math.LN2 * 32;
	let n = Math.floor(2 * o);
	n = n & 1 ? (n >> 1) + 1 : n >> 1;
	SINT[i] = n * 2 + (m >= 0 ? 0 : 1);
}
const EGINC = new Uint8Array([
	0,
	1,
	0,
	1,
	0,
	1,
	0,
	1,
	0,
	1,
	0,
	1,
	1,
	1,
	0,
	1,
	0,
	1,
	1,
	1,
	0,
	1,
	1,
	1,
	0,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	1,
	2,
	1,
	1,
	1,
	2,
	1,
	2,
	1,
	2,
	1,
	2,
	1,
	2,
	1,
	2,
	2,
	2,
	1,
	2,
	2,
	2,
	2,
	2,
	2,
	2,
	2,
	2,
	2,
	2,
	2,
	2,
	2,
	4,
	2,
	2,
	2,
	4,
	2,
	4,
	2,
	4,
	2,
	4,
	2,
	4,
	2,
	4,
	4,
	4,
	2,
	4,
	4,
	4,
	4,
	4,
	4,
	4,
	4,
	4,
	4,
	4,
	4,
	4,
	4,
	8,
	4,
	4,
	4,
	8,
	4,
	8,
	4,
	8,
	4,
	8,
	4,
	8,
	4,
	8,
	8,
	8,
	4,
	8,
	8,
	8,
	8,
	8,
	8,
	8,
	8,
	8,
	8,
	8,
	16,
	16,
	16,
	16,
	16,
	16,
	16,
	16,
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	0
]);
/** Envelope rate → row offset in EGINC. */
const SEL = /* @__PURE__ */ new Uint8Array(128);
/** Envelope rate → counter shift. */
const SH = /* @__PURE__ */ new Uint8Array(128);
{
	let k = 0;
	for (; k < 32; k++) {
		SEL[k] = 144;
		SH[k] = 0;
	}
	for (let r = 0; r < 12; r++) for (let j = 0; j < 4; j++, k++) {
		SEL[k] = j * 8;
		SH[k] = 11 - r;
	}
	for (const row of [
		4,
		8,
		12
	]) for (let j = 0; j < 4; j++, k++) {
		SEL[k] = (row + j) * 8;
		SH[k] = 0;
	}
	for (; k < 128; k++) {
		SEL[k] = 128;
		SH[k] = 0;
	}
}
/** F-Number bits 11..8 → key-code low bits. */
const FKT = [
	0,
	0,
	0,
	0,
	0,
	0,
	0,
	1,
	2,
	3,
	3,
	3,
	3,
	3,
	3,
	3
];
/** Detune table, indexed [DT & 3][key code]. */
const DTT = [
	new Array(32).fill(0),
	[
		0,
		0,
		0,
		0,
		1,
		1,
		1,
		1,
		1,
		1,
		1,
		1,
		2,
		2,
		2,
		2,
		2,
		3,
		3,
		3,
		4,
		4,
		4,
		5,
		5,
		6,
		6,
		7,
		8,
		8,
		8,
		8
	],
	[
		1,
		1,
		1,
		1,
		2,
		2,
		2,
		2,
		2,
		3,
		3,
		3,
		4,
		4,
		4,
		5,
		5,
		6,
		6,
		7,
		8,
		8,
		9,
		10,
		11,
		12,
		13,
		14,
		16,
		16,
		16,
		16
	],
	[
		2,
		2,
		2,
		2,
		2,
		3,
		3,
		3,
		4,
		4,
		4,
		5,
		5,
		6,
		6,
		7,
		8,
		8,
		9,
		10,
		11,
		12,
		13,
		14,
		16,
		17,
		19,
		20,
		22,
		22,
		22,
		22
	]
];
/** Sustain level register value → attenuation. */
const SLT = [
	0,
	32,
	64,
	96,
	128,
	160,
	192,
	224,
	256,
	288,
	320,
	352,
	384,
	416,
	448,
	992
];
/** LFO frequency setting → samples per LFO step. */
const LFO_PER = [
	108,
	77,
	71,
	67,
	62,
	44,
	8,
	5
];
/** AMS setting → right shift applied to the LFO amplitude. */
const AMS_SH = [
	8,
	3,
	1,
	0
];
/** PMS setting → depth in cents. */
const PMS_C = [
	0,
	3.4,
	6.7,
	10,
	14,
	20,
	40,
	80
];
/** Pitch modulation multipliers, indexed [PMS * 32 + LFO step]. */
const PMT = /* @__PURE__ */ new Float64Array(256);
for (let d = 0; d < 8; d++) for (let p = 0; p < 32; p++) {
	const q = p & 15, v = q < 8 ? q : 15 - q, w = (p < 16 ? 1 : -1) * v / 7;
	PMT[d * 32 + p] = Math.pow(2, PMS_C[d] * w / 1200);
}
/** Algorithm connection tables (MAME layout). */
const CON1 = [
	1,
	4,
	2,
	1,
	1,
	5,
	1,
	0
];
const CON2 = [
	4,
	4,
	4,
	4,
	0,
	0,
	0,
	0
];
const CON3 = [
	2,
	2,
	2,
	2,
	2,
	0,
	0,
	0
];
const MEMC = [
	3,
	3,
	3,
	2,
	4,
	3,
	4,
	4
];
/** ADPCM-B step tables (manual). */
const B1 = [
	1,
	3,
	5,
	7,
	9,
	11,
	13,
	15,
	-1,
	-3,
	-5,
	-7,
	-9,
	-11,
	-13,
	-15
];
const B2 = [
	57,
	57,
	57,
	57,
	77,
	102,
	128,
	153,
	57,
	57,
	57,
	57,
	77,
	102,
	128,
	153
];
/** SSG 5-bit logarithmic DAC levels. */
const SSGV = /* @__PURE__ */ new Float64Array(32);
for (let i = 1; i < 32; i++) SSGV[i] = Math.pow(10, (i - 31) * 1.5 / 20);
// src/core/rhythm.ts
const A_STEPS = [
	16,
	17,
	19,
	21,
	23,
	25,
	28,
	31,
	34,
	37,
	41,
	45,
	50,
	55,
	60,
	66,
	73,
	80,
	88,
	97,
	107,
	118,
	130,
	143,
	157,
	173,
	190,
	209,
	230,
	253,
	279,
	307,
	337,
	371,
	408,
	449,
	494,
	544,
	598,
	658,
	724,
	796,
	876,
	963,
	1060,
	1166,
	1282,
	1411,
	1552
];
const A_INC = [
	-16,
	-16,
	-16,
	-16,
	32,
	80,
	112,
	144
];
const ROM_MAP = [
	[0, 447],
	[448, 1087],
	[1088, 7039],
	[7040, 7423],
	[7424, 8063],
	[8064, 8191]
];
/**
* Decodes the 8 KB YM2608 rhythm ROM (ADPCM-A) into six float buffers
* (BD, SD, TOP, HH, TOM, RIM) at BASE_RATE / 3.
*/
function decodeRhythmROM(rom) {
	const out = [];
	for (const [s, e] of ROM_MAP) {
		const n = (e - s + 1) * 2, b = new Float32Array(n);
		let acc = 0, st = 0;
		for (let i = 0; i < n; i++) {
			const byte = rom[s + (i >> 1)] | 0, d = i & 1 ? byte & 15 : byte >> 4;
			const step = A_STEPS[st >> 4];
			let v = (2 * (d & 7) + 1) * step >> 3;
			if (d & 8) v = -v;
			acc += v;
			if (acc & -2048) acc |= -4096;
			else acc &= 4095;
			st += A_INC[d & 7];
			if (st < 0) st = 0;
			else if (st > 768) st = 768;
			b[i] = acc / 2048;
		}
		out.push(b);
	}
	return out;
}
/** Synthesised stand-ins for the six rhythm instruments, at BASE_RATE. */
function synthDrums() {
	const sr = BASE_RATE;
	let seed = 22222;
	const rnd = () => {
		seed = seed * 0x41c64e6d + 12345 & 0x7fffffff;
		return seed / 0x3fffffff - 1;
	};
	const make = (dur, fn) => {
		const n = Math.round(dur * sr), b = new Float32Array(n);
		fn(b, n);
		let pk = 0;
		for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(b[i]));
		if (pk > 0) for (let i = 0; i < n; i++) b[i] *= .8 / pk;
		return b;
	};
	return [
		make(.32, (b, n) => {
			let ph = 0;
			for (let i = 0; i < n; i++) {
				const t = i / sr;
				ph += 2 * Math.PI * (46 + 95 * Math.exp(-t * 32)) / sr;
				b[i] = Math.sin(ph) * Math.exp(-t * 9) + (t < .003 ? rnd() * .4 * (1 - t / .003) : 0);
			}
		}),
		make(.22, (b, n) => {
			let ph1 = 0, ph2 = 0, lp = 0, prev = 0;
			for (let i = 0; i < n; i++) {
				const t = i / sr;
				ph1 += 2 * Math.PI * 185 / sr;
				ph2 += 2 * Math.PI * 330 / sr;
				const nz = rnd();
				lp += (nz - lp) * .55;
				const hp = lp - prev;
				prev = lp;
				b[i] = (Math.sin(ph1) + .5 * Math.sin(ph2)) * Math.exp(-t * 28) * .6 + hp * Math.exp(-t * 16) * 1.4;
			}
		}),
		make(.7, (b, n) => {
			const fs = [
				205.3,
				304.4,
				369.6,
				522.7,
				540,
				800
			].map((f) => f * 2.1), ph = fs.map(() => 0);
			let prev = 0;
			for (let i = 0; i < n; i++) {
				const t = i / sr;
				let s = 0;
				for (let k = 0; k < 6; k++) {
					ph[k] += fs[k] / sr;
					s += ph[k] % 1 < .5 ? 1 : -1;
				}
				s += rnd() * 2;
				const hp = s - prev;
				prev = s;
				b[i] = hp * Math.exp(-t * 4.5);
			}
		}),
		make(.12, (b, n) => {
			let prev = 0;
			for (let i = 0; i < n; i++) {
				const t = i / sr, nz = rnd(), hp = nz - prev;
				prev = nz;
				b[i] = hp * Math.exp(-t * 42);
			}
		}),
		make(.45, (b, n) => {
			let ph = 0;
			for (let i = 0; i < n; i++) {
				const t = i / sr;
				ph += 2 * Math.PI * (98 + 60 * Math.exp(-t * 14)) / sr;
				b[i] = Math.sin(ph) * Math.exp(-t * 6.5) + (t < .01 ? rnd() * .25 : 0);
			}
		}),
		make(.07, (b, n) => {
			let p1 = 0, p2 = 0;
			for (let i = 0; i < n; i++) {
				const t = i / sr;
				p1 += 2 * Math.PI * 1750 / sr;
				p2 += 2 * Math.PI * 520 / sr;
				b[i] = Math.sin(p1) * Math.exp(-t * 110) + .7 * Math.sin(p2) * Math.exp(-t * 70);
			}
		})
	];
}
// src/core/chip.ts
/** Mute bits: 0–5 FM1–6, 6–8 SSG A–C, 9 rhythm, 10 ADPCM. */
const MUTE_ALL = 2047;
/** Size of the ADPCM-B memory: 2 MB. */
const ADPCM_MEMORY_SIZE = 1 << 21;
const mkSlot = () => ({
	dt: 0,
	mul: 1,
	tl: 0,
	ksh: 3,
	ksr: -1,
	ar: 0,
	d1r: 0,
	d2r: 0,
	rr: 34,
	sl: 0,
	ssg: 0,
	ssgn: 0,
	am: 0,
	key: 0,
	phase: 0,
	incr: 0,
	state: 0,
	vol: MAXATT,
	volOut: MAXATT,
	shAr: 0,
	selAr: 144,
	shD1: 0,
	selD1: 144,
	shD2: 0,
	selD2: 144,
	shRr: 0,
	selRr: 144
});
const mkChannel = () => ({
	s: [
		mkSlot(),
		mkSlot(),
		mkSlot(),
		mkSlot()
	],
	alg: 0,
	fbSh: 0,
	op1: [0, 0],
	memV: 0,
	fnum: 0,
	blk: 0,
	ams: 8,
	pms: 0,
	pl: 1,
	pr: 1,
	dirty: 1
});
const KEY_ORDER = [
	0,
	2,
	1,
	3
];
/**
* Emulates one YM2608 (OPNA): FM, SSG, ADPCM-B and rhythm.
*
* `write(port, addr, data)` takes register writes; `sample()` advances one chip sample
* (φM / 144, about 55.5 kHz at 7.9872 MHz) and leaves the stereo mix in `L` and `R`.
*/
var Chip = class {
	/** ADPCM-B memory. */
	mem = new Uint8Array(ADPCM_MEMORY_SIZE);
	rbuf = synthDrums();
	rrate = this.rbuf.map(() => BASE_RATE);
	romLoaded = false;
	g = {
		fm: .3,
		ssg: .2,
		rhy: .45,
		adp: .5
	};
	/** Mute mask, see MUTE_ALL. */
	mute = 0;
	/** Peak levels since last reset, in mute-bit order. */
	pk = /* @__PURE__ */ new Float32Array(11);
	v = /* @__PURE__ */ new Int32Array(5);
	clock = DEFAULT_CLOCK;
	/** Clock divider: 2 for YM2608, 1 for YM2203 / PSG. */
	pd = 2;
	fmRate = 0;
	ssgPer = 0;
	pres = 2;
	ch = [];
	fnH = 0;
	fnH3 = 0;
	s3fn = [
		0,
		0,
		0
	];
	s3blk = [
		0,
		0,
		0
	];
	mode27 = 0;
	egT = 0;
	egCnt = 0;
	lfoOn = 0;
	lfoPer = 108;
	lfoT = 0;
	lfoPos = 0;
	lfoAM = 0;
	lfoPM = 0;
	/** SSG registers $00–$0F. */
	sr = /* @__PURE__ */ new Uint8Array(16);
	tp = [
		1,
		1,
		1
	];
	tc = [
		0,
		0,
		0
	];
	tb = [
		0,
		0,
		0
	];
	np = 1;
	nc = 0;
	rng = 1;
	nb = 0;
	ep = 1;
	ec = 0;
	eStep = 31;
	eAtt = 0;
	eHold = 1;
	eAlt = 0;
	eHolding = 1;
	eVol = 0;
	ssgAcc = 0;
	so = [
		0,
		0,
		0
	];
	rtl = 0;
	rhy = [];
	/** ADPCM registers $00–$10 (A1 = 1). */
	ar = /* @__PURE__ */ new Uint8Array(17);
	ps = 0;
	busy = 0;
	start = 0;
	end = 0;
	limit = 0;
	addr = 0;
	seek = 0;
	nowStep = 0;
	acc = 0;
	prev = 0;
	dlt = 127;
	nowData = 0;
	dn = 0;
	lvl = 0;
	aL = 0;
	aR = 0;
	fifo = [];
	nib = 0;
	cur = 0;
	adpOut = 0;
	/** Left output of the last sample. */
	L = 0;
	/** Right output of the last sample. */
	R = 0;
	constructor() {
		this.setup(DEFAULT_CLOCK, 2);
	}
	/** Sets the master clock and divider (2 = YM2608, 1 = YM2203/PSG), then resets. */
	setup(clock, pd) {
		this.clock = clock;
		this.pd = pd;
		this.reset();
	}
	rates() {
		const O = [
			24,
			24,
			72,
			36
		], P = [
			1,
			1,
			4,
			2
		], s = this.pres & 3;
		this.fmRate = this.clock / (O[s] * this.pd);
		this.ssgPer = this.clock * 2 / (P[s] * this.pd) / 8 / this.fmRate;
	}
	reset() {
		this.pres = 2;
		this.rates();
		this.ch = [];
		for (let i = 0; i < 6; i++) this.ch.push(mkChannel());
		for (const C of this.ch) for (const s of C.s) this.egRates(s);
		this.fnH = 0;
		this.fnH3 = 0;
		this.s3fn = [
			0,
			0,
			0
		];
		this.s3blk = [
			0,
			0,
			0
		];
		this.mode27 = 0;
		this.egT = 0;
		this.egCnt = 0;
		this.lfoOn = 0;
		this.lfoPer = 108;
		this.lfoT = 0;
		this.lfoPos = 0;
		this.lfoAM = 0;
		this.lfoPM = 0;
		this.sr = /* @__PURE__ */ new Uint8Array(16);
		this.tp = [
			1,
			1,
			1
		];
		this.tc = [
			0,
			0,
			0
		];
		this.tb = [
			0,
			0,
			0
		];
		this.np = 1;
		this.nc = 0;
		this.rng = 1;
		this.nb = 0;
		this.ep = 1;
		this.ec = 0;
		this.eStep = 31;
		this.eAtt = 0;
		this.eHold = 1;
		this.eAlt = 0;
		this.eHolding = 1;
		this.eVol = 0;
		this.ssgAcc = 0;
		this.so = [
			0,
			0,
			0
		];
		this.rtl = 0;
		this.rhy = [];
		for (let i = 0; i < 6; i++) this.rhy.push({
			on: 0,
			pos: 0,
			il: 0,
			l: 0,
			r: 0,
			g: 0
		});
		this.rhyGain();
		this.ar = /* @__PURE__ */ new Uint8Array(17);
		this.ps = 0;
		this.busy = 0;
		this.start = 0;
		this.end = 0;
		this.limit = 0;
		this.addr = 0;
		this.seek = 0;
		this.nowStep = 0;
		this.acc = 0;
		this.prev = 0;
		this.dlt = 127;
		this.nowData = 0;
		this.dn = 0;
		this.lvl = 0;
		this.aL = 0;
		this.aR = 0;
		this.fifo = [];
		this.nib = 0;
		this.cur = 0;
		this.adpOut = 0;
		this.L = 0;
		this.R = 0;
	}
	/** Replaces one rhythm instrument with a float buffer at `rate` Hz. */
	setRhythm(i, data, rate) {
		this.rbuf[i] = data;
		this.rrate[i] = rate || 55466.666666666664;
	}
	/** Loads the 8 KB rhythm ROM. */
	setRhythmROM(rom) {
		decodeRhythmROM(rom).forEach((x, i) => this.setRhythm(i, x, BASE_RATE / 3));
		this.romLoaded = true;
	}
	/** Writes a register. `port` is A1 (0 or 1). */
	write(port, a, v) {
		if (port === 0) {
			if (a < 16) return this.ssgW(a, v);
			if (a < 32) return this.rhyW(a, v);
			if (a < 48) return this.comW(a, v);
		} else {
			if (a <= 16) return this.adpW(a, v);
			if (a < 48) return;
		}
		this.fmW(port, a, v);
	}
	comW(a, v) {
		switch (a) {
			case 34:
				this.lfoOn = v & 8;
				this.lfoPer = LFO_PER[v & 7];
				if (!this.lfoOn) {
					this.lfoPos = 0;
					this.lfoAM = 0;
					this.lfoPM = 0;
				}
				break;
			case 39:
				if ((this.mode27 ^ v) & 192) this.ch[2].dirty = 1;
				this.mode27 = v;
				break;
			case 40: {
				let c = v & 3;
				if (c === 3) return;
				if (v & 4) c += 3;
				const C = this.ch[c];
				if (C.dirty) this.refresh(C, c);
				for (let k = 0; k < 4; k++) {
					const s = C.s[KEY_ORDER[k]];
					if (v & 16 << k) this.keyOn(s);
					else this.keyOff(s);
				}
				break;
			}
			case 45:
				this.pres |= 2;
				this.rates();
				break;
			case 46:
				this.pres |= 1;
				this.rates();
				break;
			case 47:
				this.pres = 0;
				this.rates();
		}
	}
	fmW(port, a, v) {
		const c3 = a & 3;
		if (c3 === 3) return;
		const ci = c3 + (port ? 3 : 0), C = this.ch[ci];
		if (a < 160) {
			const s = C.s[a >> 2 & 3];
			switch (a & 240) {
				case 48:
					s.dt = v >> 4 & 7;
					s.mul = v & 15 ? (v & 15) * 2 : 1;
					C.dirty = 1;
					break;
				case 64:
					s.tl = (v & 127) << 3;
					this.vo(s);
					break;
				case 80:
					s.ksh = 3 - (v >> 6);
					s.ar = v & 31 ? 32 + ((v & 31) << 1) : 0;
					s.ksr = -1;
					C.dirty = 1;
					break;
				case 96:
					s.am = v & 128 ? 1 : 0;
					s.d1r = v & 31 ? 32 + ((v & 31) << 1) : 0;
					this.egRates(s);
					break;
				case 112:
					s.d2r = v & 31 ? 32 + ((v & 31) << 1) : 0;
					this.egRates(s);
					break;
				case 128:
					s.sl = SLT[v >> 4];
					s.rr = 34 + ((v & 15) << 2);
					this.egRates(s);
					break;
				case 144:
					s.ssg = v & 15;
					this.vo(s);
			}
			return;
		}
		switch (a & 252) {
			case 160:
				C.fnum = (this.fnH & 7) << 8 | v;
				C.blk = this.fnH >> 3 & 7;
				C.dirty = 1;
				break;
			case 164:
				this.fnH = v & 63;
				break;
			case 168:
				if (!port) {
					this.s3fn[c3] = (this.fnH3 & 7) << 8 | v;
					this.s3blk[c3] = this.fnH3 >> 3 & 7;
					this.ch[2].dirty = 1;
				}
				break;
			case 172:
				if (!port) this.fnH3 = v & 63;
				break;
			case 176: {
				C.alg = v & 7;
				const fb = v >> 3 & 7;
				C.fbSh = fb ? fb + 6 : 0;
				break;
			}
			case 180:
				C.pl = v & 128 ? 1 : 0;
				C.pr = v & 64 ? 1 : 0;
				C.ams = AMS_SH[v >> 4 & 3];
				C.pms = v & 7;
		}
	}
	refresh(C, ci) {
		const fc = (fn, b) => fn << b >> 1, kc = (fn, b) => b << 2 | FKT[fn >> 7];
		if (ci === 2 && this.mode27 & 192) {
			const f = this.s3fn, b = this.s3blk;
			this.slotF(C.s[0], fc(f[1], b[1]), kc(f[1], b[1]));
			this.slotF(C.s[2], fc(f[2], b[2]), kc(f[2], b[2]));
			this.slotF(C.s[1], fc(f[0], b[0]), kc(f[0], b[0]));
			this.slotF(C.s[3], fc(C.fnum, C.blk), kc(C.fnum, C.blk));
		} else {
			const f = fc(C.fnum, C.blk), k = kc(C.fnum, C.blk);
			for (let i = 0; i < 4; i++) this.slotF(C.s[i], f, k);
		}
		C.dirty = 0;
	}
	slotF(s, fc, kc) {
		const d = DTT[s.dt & 3][kc];
		let f = fc + (s.dt & 4 ? -d : d);
		if (f < 0) f += 131072;
		s.incr = f * s.mul >> 1;
		const ksr = kc >> s.ksh;
		if (s.ksr !== ksr) {
			s.ksr = ksr;
			this.egRates(s);
		}
	}
	egRates(s) {
		const k = s.ksr < 0 ? 0 : s.ksr;
		if (s.ar + k < 94) {
			s.shAr = SH[s.ar + k];
			s.selAr = SEL[s.ar + k];
		} else {
			s.shAr = 0;
			s.selAr = 136;
		}
		s.shD1 = SH[s.d1r + k];
		s.selD1 = SEL[s.d1r + k];
		s.shD2 = SH[s.d2r + k];
		s.selD2 = SEL[s.d2r + k];
		s.shRr = SH[s.rr + k];
		s.selRr = SEL[s.rr + k];
	}
	/** Recomputes a slot's output attenuation. */
	vo(s) {
		if (s.ssg & 8 && s.ssgn ^ s.ssg & 4 && s.state > 1) s.volOut = (512 - s.vol & MAXATT) + s.tl;
		else s.volOut = s.vol + s.tl;
	}
	keyOn(s) {
		if (!s.key) {
			s.phase = 0;
			s.ssgn = 0;
			if (s.ar + Math.max(0, s.ksr) < 94) s.state = s.vol <= 0 ? s.sl === 0 ? 2 : 3 : 4;
			else {
				s.vol = 0;
				s.state = s.sl === 0 ? 2 : 3;
			}
			this.vo(s);
		}
		s.key = 1;
	}
	keyOff(s) {
		if (s.key) {
			s.key = 0;
			if (s.state > 1) {
				s.state = 1;
				if (s.ssg & 8) {
					if (s.ssgn ^ s.ssg & 4) s.vol = 512 - s.vol;
					if (s.vol >= 512) {
						s.vol = MAXATT;
						s.state = 0;
					}
					s.volOut = s.vol + s.tl;
				}
			}
		}
	}
	ssgEG(s) {
		if (s.ssg & 8 && s.vol >= 512 && s.state > 1) {
			if (s.ssg & 1) {
				if (s.ssg & 2) s.ssgn = 4;
				if (s.state !== 4 && !(s.ssgn ^ s.ssg & 4)) s.vol = MAXATT;
			} else {
				if (s.ssg & 2) s.ssgn ^= 4;
				else s.phase = 0;
				if (s.state !== 4) {
					if (s.ar + Math.max(0, s.ksr) < 94) s.state = s.vol <= 0 ? s.sl === 0 ? 2 : 3 : 4;
					else {
						s.vol = 0;
						s.state = s.sl === 0 ? 2 : 3;
					}
				}
			}
			this.vo(s);
		}
	}
	egStep() {
		const c = this.egCnt;
		for (const C of this.ch) for (const s of C.s) {
			if (s.ssg & 8) this.ssgEG(s);
			switch (s.state) {
				case 4:
					if (!(c & (1 << s.shAr) - 1)) {
						s.vol += ~s.vol * EGINC[s.selAr + (c >> s.shAr & 7)] >> 4;
						if (s.vol <= 0) {
							s.vol = 0;
							s.state = 3;
						}
						this.vo(s);
					}
					break;
				case 3:
					if (!(c & (1 << s.shD1) - 1)) {
						const inc = EGINC[s.selD1 + (c >> s.shD1 & 7)];
						if (s.ssg & 8) {
							if (s.vol < 512) s.vol += 4 * inc;
						} else s.vol += inc;
						if (s.vol >= s.sl) s.state = 2;
						this.vo(s);
					}
					break;
				case 2:
					if (!(c & (1 << s.shD2) - 1)) {
						const inc = EGINC[s.selD2 + (c >> s.shD2 & 7)];
						if (s.ssg & 8) {
							if (s.vol < 512) s.vol += 4 * inc;
						} else {
							s.vol += inc;
							if (s.vol >= 1023) s.vol = MAXATT;
						}
						this.vo(s);
					}
					break;
				case 1: if (!(c & (1 << s.shRr) - 1)) {
					const inc = EGINC[s.selRr + (c >> s.shRr & 7)];
					if (s.ssg & 8) {
						if (s.vol < 512) s.vol += 4 * inc;
						if (s.vol >= 512) {
							s.vol = MAXATT;
							s.state = 0;
						}
					} else {
						s.vol += inc;
						if (s.vol >= 1023) {
							s.vol = MAXATT;
							s.state = 0;
						}
					}
					this.vo(s);
				}
			}
		}
	}
	calc(C) {
		const v = this.v, alg = C.alg, AM = this.lfoAM >> C.ams;
		const s1 = C.s[0], s3 = C.s[1], s2 = C.s[2], s4 = C.s[3];
		v[0] = v[1] = v[2] = v[3] = v[4] = 0;
		v[MEMC[alg]] = C.memV;
		let eg = s1.volOut + (s1.am ? AM : 0);
		const fbo = C.op1[0] + C.op1[1];
		C.op1[0] = C.op1[1];
		if (CON1[alg] === 5) v[4] = v[1] = v[2] = C.op1[0];
		else v[CON1[alg]] += C.op1[0];
		C.op1[1] = 0;
		if (eg < 832) {
			const pm = C.fbSh ? fbo << C.fbSh >> 16 : 0;
			const p = (eg << 3) + SINT[(s1.phase >> 10) + pm & 1023];
			C.op1[1] = p >= 6656 ? 0 : TLT[p];
		}
		eg = s3.volOut + (s3.am ? AM : 0);
		if (eg < 832) {
			const p = (eg << 3) + SINT[(s3.phase >> 10) + (v[3] >> 1) & 1023];
			if (p < 6656) v[CON3[alg]] += TLT[p];
		}
		eg = s2.volOut + (s2.am ? AM : 0);
		if (eg < 832) {
			const p = (eg << 3) + SINT[(s2.phase >> 10) + (v[1] >> 1) & 1023];
			if (p < 6656) v[CON2[alg]] += TLT[p];
		}
		eg = s4.volOut + (s4.am ? AM : 0);
		if (eg < 832) {
			const p = (eg << 3) + SINT[(s4.phase >> 10) + (v[2] >> 1) & 1023];
			if (p < 6656) v[0] += TLT[p];
		}
		C.memV = v[4];
		return v[0];
	}
	ssgW(a, v) {
		const r = this.sr;
		r[a] = v;
		if (a < 6) {
			const c = a >> 1;
			this.tp[c] = Math.max(1, r[c * 2] | (r[c * 2 + 1] & 15) << 8);
		} else if (a === 6) this.np = Math.max(1, v & 31);
		else if (a === 11 || a === 12) this.ep = Math.max(1, r[11] | r[12] << 8);
		else if (a === 13) {
			this.eAtt = v & 4 ? 31 : 0;
			if (!(v & 8)) {
				this.eHold = 1;
				this.eAlt = this.eAtt;
			} else {
				this.eHold = v & 1;
				this.eAlt = v & 2;
			}
			this.eStep = 31;
			this.eHolding = 0;
			this.eVol = this.eStep ^ this.eAtt;
			this.ec = 0;
		}
	}
	ssgRun() {
		this.ssgAcc += this.ssgPer;
		const n = this.ssgAcc | 0;
		if (!n) return;
		this.ssgAcc -= n;
		const r = this.sr, mix = r[7];
		let a0 = 0, a1 = 0, a2 = 0;
		for (let i = 0; i < n; i++) {
			for (let c = 0; c < 3; c++) if (++this.tc[c] >= this.tp[c]) {
				this.tc[c] = 0;
				this.tb[c] ^= 1;
			}
			if (++this.nc >= this.np * 2) {
				this.nc = 0;
				const x = this.rng, fb = (x ^ x >> 3) & 1;
				this.rng = x >> 1 | fb << 16;
				this.nb = this.rng & 1;
			}
			if (++this.ec >= this.ep) {
				this.ec = 0;
				if (!this.eHolding) {
					this.eStep--;
					if (this.eStep < 0) {
						if (this.eHold) {
							if (this.eAlt) this.eAtt ^= 31;
							this.eHolding = 1;
							this.eStep = 0;
						} else {
							if (this.eAlt) this.eAtt ^= 31;
							this.eStep &= 31;
						}
					}
				}
				this.eVol = this.eStep ^ this.eAtt;
			}
			for (let c = 0; c < 3; c++) {
				if (!((this.tb[c] | mix >> c & 1) & (this.nb | mix >> c + 3 & 1))) continue;
				const L = r[8 + c], vol = L & 16 ? SSGV[this.eVol] : SSGV[(L & 15) * 2 + 1];
				if (c === 0) a0 += vol;
				else if (c === 1) a1 += vol;
				else a2 += vol;
			}
		}
		this.so[0] = a0 / n;
		this.so[1] = a1 / n;
		this.so[2] = a2 / n;
	}
	rhyW(a, v) {
		if (a === 16) {
			for (let i = 0; i < 6; i++) if (v & 1 << i) {
				const R = this.rhy[i];
				if (v & 128) R.on = 0;
				else {
					R.on = 1;
					R.pos = 0;
				}
			}
		} else if (a === 17) {
			this.rtl = v & 63;
			this.rhyGain();
		} else if (a >= 24 && a <= 29) {
			const R = this.rhy[a - 24];
			R.l = v & 128 ? 1 : 0;
			R.r = v & 64 ? 1 : 0;
			R.il = v & 31;
			this.rhyGain();
		}
	}
	rhyGain() {
		for (const R of this.rhy) R.g = Math.pow(10, -((31 - R.il) * .75 + (63 - this.rtl) * .75) / 20);
	}
	/** ADPCM-B register write (A1 = 1, $00–$10). */
	adpW(a, v) {
		const R = this.ar;
		R[a] = v;
		switch (a) {
			case 0:
				this.ps = v & 241;
				if (v & 128) {
					this.busy = 1;
					this.nowStep = 0;
					this.acc = 0;
					this.prev = 0;
					this.dlt = 127;
					this.nowData = 0;
					this.fifo.length = 0;
					this.nib = 0;
				}
				if (v & 32) {
					this.addr = this.start * 2;
					this.seek = 1;
				} else this.addr = 0;
				if (v & 1) {
					this.ps = 0;
					this.busy = 0;
				}
				break;
			case 1:
				this.aL = v & 128 ? 1 : 0;
				this.aR = v & 64 ? 1 : 0;
				this.adr();
				break;
			case 2:
			case 3:
			case 4:
			case 5:
			case 12:
			case 13:
				this.adr();
				break;
			case 8:
				if ((this.ps & 224) === 96) {
					if (this.seek) {
						this.addr = this.start * 2;
						this.seek = 0;
					}
					const b = this.addr >> 1;
					if (b <= this.end && b < this.mem.length) {
						this.mem[b] = v;
						this.addr += 2;
					}
				} else if ((this.ps & 224) === 128) {
					if (this.fifo.length < 256) this.fifo.push(v);
				}
				break;
			case 9:
			case 10:
				this.dn = R[9] | R[10] << 8;
				break;
			case 11: this.lvl = v;
		}
	}
	adr() {
		const R = this.ar, sh = (R[1] & 3) === 0 ? 2 : 5;
		this.start = (R[3] << 8 | R[2]) << sh;
		this.end = ((R[5] << 8 | R[4]) + 1 << sh) - 1;
		this.limit = (R[13] << 8 | R[12]) << sh;
	}
	adpRun() {
		if (!(this.busy && (this.ps & 192) === 128)) {
			this.adpOut *= .995;
			return;
		}
		this.nowStep += this.dn;
		if (this.nowStep >= 65536) {
			let st = this.nowStep >>> 16;
			this.nowStep &= 65535;
			while (st-- > 0) {
				let d;
				if (this.ps & 32) {
					if (this.limit && this.addr === this.limit * 2) this.addr = 0;
					if (this.addr >= (this.end + 1) * 2) {
						if (this.ps & 16) {
							this.addr = this.start * 2;
							this.acc = 0;
							this.prev = 0;
							this.dlt = 127;
						} else {
							this.busy = 0;
							return;
						}
					}
					if (this.addr & 1) d = this.nowData & 15;
					else {
						this.nowData = this.mem[this.addr >> 1 & this.mem.length - 1];
						d = this.nowData >> 4;
					}
					this.addr++;
				} else if (this.nib) {
					d = this.cur & 15;
					this.nib = 0;
				} else {
					if (!this.fifo.length) break;
					this.cur = this.fifo.shift();
					d = this.cur >> 4;
					this.nib = 1;
				}
				this.prev = this.acc;
				this.acc += Math.trunc(B1[d] * this.dlt / 8);
				if (this.acc > 32767) this.acc = 32767;
				else if (this.acc < -32768) this.acc = -32768;
				this.dlt = this.dlt * B2[d] >> 6;
				if (this.dlt < 127) this.dlt = 127;
				else if (this.dlt > 24576) this.dlt = 24576;
			}
		}
		const y = (this.prev * (65536 - this.nowStep) + this.acc * this.nowStep) / 65536;
		this.adpOut = y * this.lvl / 256 / 32768;
	}
	/** Advances one chip sample; the result is in `L` and `R`. */
	sample() {
		if (this.lfoOn && ++this.lfoT >= this.lfoPer) {
			this.lfoT = 0;
			this.lfoPos = this.lfoPos + 1 & 127;
			const p = this.lfoPos;
			this.lfoAM = p < 64 ? p * 2 : 126 - (p & 63) * 2;
			this.lfoPM = p >> 2;
		}
		const m = this.mute, g = this.g, pk = this.pk;
		let L = 0, R = 0;
		for (let ci = 0; ci < 6; ci++) {
			const C = this.ch[ci];
			if (C.dirty) this.refresh(C, ci);
			let o = this.calc(C);
			if (o > 8191) o = 8191;
			else if (o < -8192) o = -8192;
			if (C.pms && this.lfoOn) {
				const f = PMT[C.pms * 32 + this.lfoPM];
				for (const s of C.s) s.phase = s.phase + Math.floor(s.incr * f) & 0xfffff;
			} else for (const s of C.s) s.phase = s.phase + s.incr & 0xfffff;
			const f = o / 8192, af = f < 0 ? -f : f;
			if (af > pk[ci]) pk[ci] = af;
			if (!(m >> ci & 1)) {
				if (C.pl) L += f * g.fm;
				if (C.pr) R += f * g.fm;
			}
		}
		if (++this.egT >= 3) {
			this.egT = 0;
			this.egCnt++;
			this.egStep();
		}
		this.ssgRun();
		for (let c = 0; c < 3; c++) {
			const s = this.so[c];
			if (s > pk[6 + c]) pk[6 + c] = s;
			if (!(m >> 6 + c & 1)) {
				L += s * g.ssg;
				R += s * g.ssg;
			}
		}
		let rl = 0, rr = 0;
		for (let i = 0; i < 6; i++) {
			const X = this.rhy[i];
			if (!X.on) continue;
			const b = this.rbuf[i], p = X.pos | 0;
			if (p >= b.length) {
				X.on = 0;
				continue;
			}
			const x = b[p] * X.g;
			X.pos += this.rrate[i] / this.fmRate;
			if (X.l) rl += x;
			if (X.r) rr += x;
		}
		const ra = Math.max(Math.abs(rl), Math.abs(rr));
		if (ra > pk[9]) pk[9] = ra;
		if (!(m >> 9 & 1)) {
			L += rl * g.rhy;
			R += rr * g.rhy;
		}
		this.adpRun();
		const a = this.adpOut, aa = a < 0 ? -a : a;
		if (aa > pk[10]) pk[10] = aa;
		if (!(m >> 10 & 1)) {
			if (this.aL) L += a * g.adp;
			if (this.aR) R += a * g.adp;
		}
		this.L = L;
		this.R = R;
	}
};
// src/core/player.ts
const kcOf = (ch) => ch % 3 + (ch >= 3 ? 4 : 0);
/**
* Sequences a register log on a Chip, resamples it to the output rate and handles
* loops, fades, seeking, mutes, solo and a separate audition chip for the keyboard.
*/
var Player = class {
	rate;
	chip = new Chip();
	/** Last value written to each register, bank × 256 + address. */
	regs = /* @__PURE__ */ new Uint8Array(512);
	/** Write counts since the last status. */
	dirty = /* @__PURE__ */ new Uint8Array(512);
	n = 0;
	idx = 0;
	t = 0;
	playing = false;
	forever = false;
	master = .9;
	endFlag = false;
	full = true;
	times = /* @__PURE__ */ new Float64Array(0);
	cmds = /* @__PURE__ */ new Uint32Array(0);
	loopIdx = -1;
	loopT = 0;
	dur = 0;
	blocks = [];
	passes = 0;
	fadeLeft = 0;
	fadeLen = 0;
	tail = 0;
	frac = 0;
	pL = 0;
	pR = 0;
	cL = 0;
	cR = 0;
	dcL = 0;
	dcR = 0;
	dxL = 0;
	dxR = 0;
	userMute = 0;
	solo = null;
	soloCnt = 0;
	aud = null;
	afrac = 0;
	aP = 0;
	aC = 0;
	aPr = 0;
	aCr = 0;
	aIdle = 0;
	aOn = false;
	aHeld = /* @__PURE__ */ new Map();
	aFree = [
		0,
		1,
		2,
		3,
		4,
		5
	];
	sv = null;
	sch = [];
	sFree = [
		0,
		1,
		2
	];
	sAcc = 0;
	sClock = 0;
	av = null;
	adpNote = -1;
	constructor(rate) {
		this.rate = rate;
	}
	/** Handles one message from the page. */
	msg(m) {
		switch (m.type) {
			case "load":
				this.load(m);
				break;
			case "play":
				if (this.n) {
					if (this.endFlag) this.seekTo(0);
					this.playing = true;
				}
				break;
			case "pause":
				this.playing = false;
				break;
			case "stop":
				this.playing = false;
				this.seekTo(0);
				break;
			case "seek":
				this.seekTo(m.t);
				break;
			case "mix":
				Object.assign(this.chip.g, m.g);
				if (m.master != null) this.master = m.master;
				if (this.aud) {
					this.aud.g.fm = this.chip.g.fm * .7;
					this.aud.g.ssg = this.chip.g.ssg;
					this.aud.g.adp = this.chip.g.adp;
				}
				break;
			case "aud":
				this.audMsg(m);
				break;
			case "mute":
				this.userMute = m.mask;
				this.chip.mute = m.mask | (this.solo ? this.soloMask(this.t) : 0);
				break;
			case "solo":
				this.setSolo(m.on, m.spans);
				break;
			case "loop":
				this.forever = !!m.forever;
				break;
			case "rom":
				this.chip.setRhythmROM(m.data);
				break;
			case "rwav":
				this.chip.setRhythm(m.i, m.data, m.rate);
				break;
			case "rsynth":
				synthDrums().forEach((x, i) => this.chip.setRhythm(i, x, BASE_RATE));
				this.chip.romLoaded = false;
		}
	}
	audMsg(m) {
		if (!this.aud) {
			this.aud = new Chip();
			this.aud.g = {
				fm: this.chip.g.fm * .7,
				ssg: this.chip.g.ssg,
				rhy: 0,
				adp: this.chip.g.adp
			};
			this.afrac = 0;
			this.aP = 0;
			this.aC = 0;
			this.aPr = 0;
			this.aCr = 0;
			this.aIdle = 0;
			this.aOn = false;
			this.aHeld = /* @__PURE__ */ new Map();
			this.aFree = [
				0,
				1,
				2,
				3,
				4,
				5
			];
			this.sv = null;
			this.sch = [
				0,
				1,
				2
			].map(() => ({
				on: false,
				held: false,
				note: -1,
				fi: 0,
				lvl: 0,
				tp0: 1,
				start: 0,
				offAt: 0
			}));
			this.sFree = [
				0,
				1,
				2
			];
			this.sAcc = 0;
			this.sClock = 0;
			this.av = null;
			this.adpNote = -1;
		}
		const c = this.aud, kind = m.kind || "fm";
		if (m.op === "ssgvoice") {
			this.sv = m.v;
			c.write(0, 7, 63);
			for (let k = 0; k < 3; k++) {
				c.write(0, 8 + k, 0);
				this.sch[k].on = false;
			}
			this.sFree = [
				0,
				1,
				2
			];
			return;
		}
		if (m.op === "adpvoice") {
			this.av = m;
			c.write(1, 0, 1);
			c.mem.fill(0, 0, Math.min(c.mem.length, m.data.length + 64));
			c.mem.set(m.data.subarray(0, c.mem.length), 0);
			return;
		}
		if (kind === "ssg" && m.op === "on") return this.ssgOn(m.note);
		if (kind === "ssg" && m.op === "off") {
			for (const s of this.sch) if (s.on && s.held && s.note === m.note) {
				s.held = false;
				s.offAt = s.fi;
			}
			return;
		}
		if (kind === "adp" && m.op === "on") return this.adpOn(m.note);
		if (kind === "adp" && m.op === "off") {
			if (this.av && this.av.rep && this.adpNote === m.note) c.write(1, 0, 1);
			return;
		}
		if (m.op === "alloff") {
			for (const s of this.sch) if (s.held) {
				s.held = false;
				s.offAt = s.fi;
			}
			if (this.av && this.av.rep) c.write(1, 0, 1);
		}
		if (m.op === "voice") {
			c.write(0, 34, m.lfo & 15);
			for (let ch = 0; ch < 6; ch++) {
				const p = ch >= 3 ? 1 : 0;
				c.write(0, 40, kcOf(ch));
				for (const [a, v] of m.regs) c.write(p, a + ch % 3, v);
			}
			this.aHeld.clear();
			this.aFree = [
				0,
				1,
				2,
				3,
				4,
				5
			];
		} else if (m.op === "on") {
			if (this.aHeld.has(m.note)) return;
			let ch;
			if (this.aFree.length) ch = this.aFree.shift();
			else {
				const [n0, c0] = this.aHeld.entries().next().value;
				this.aHeld.delete(n0);
				ch = c0;
			}
			c.write(0, 40, kcOf(ch));
			const f = 440 * Math.pow(2, (m.note - 69) / 12), unit = c.clock / (144 * (c.pd / 2)) / 1048576;
			let B = 0, F = 0;
			for (; B < 8; B++) {
				F = Math.round(f / unit / Math.pow(2, B - 1));
				if (F <= 1200 || B === 7) break;
			}
			F = Math.max(1, Math.min(2047, F));
			const p = ch >= 3 ? 1 : 0;
			c.write(p, 164 + ch % 3, B << 3 | F >> 8);
			c.write(p, 160 + ch % 3, F & 255);
			c.write(0, 40, 240 | kcOf(ch));
			this.aHeld.set(m.note, ch);
			this.aOn = true;
			this.aIdle = 0;
		} else if (m.op === "off" || m.op === "alloff") {
			const notes = m.op === "off" ? [m.note] : [...this.aHeld.keys()];
			for (const n of notes) {
				const ch = this.aHeld.get(n);
				if (ch == null) continue;
				c.write(0, 40, kcOf(ch));
				this.aHeld.delete(n);
				this.aFree.push(ch);
			}
		}
	}
	ssgClk() {
		const a = this.aud;
		return a.clock * 2 / (4 * a.pd);
	}
	ssgOn(note) {
		if (!this.sv) return;
		let ch;
		if (this.sFree.length) ch = this.sFree.shift();
		else {
			ch = 0;
			for (let k = 1; k < 3; k++) if (this.sch[k].start < this.sch[ch].start) ch = k;
		}
		const s = this.sch[ch], a = this.aud, f = 440 * Math.pow(2, (note - 69) / 12);
		Object.assign(s, {
			on: true,
			held: true,
			note,
			fi: 0,
			lvl: 0,
			tp0: this.ssgClk() / (16 * f),
			start: this.sClock++,
			offAt: 0
		});
		if (this.sv.hw) {
			const [shape, ep] = this.sv.hw;
			a.write(0, 11, ep & 255);
			a.write(0, 12, ep >> 8);
			a.write(0, 13, shape);
		}
		this.ssgFrame(ch);
		this.aOn = true;
		this.aIdle = 0;
	}
	ssgFrame(ch) {
		const s = this.sch[ch], v = this.sv, a = this.aud, F = v.f, n = F.length / 5;
		if (s.fi < n && (s.held || s.fi - s.offAt < 15)) {
			const o = s.fi * 5, lvl = F[o], tone = F[o + 2], noise = F[o + 3];
			const tp = Math.max(1, Math.min(4095, Math.round(s.tp0 / Math.pow(2, F[o + 1] / 1200))));
			a.write(0, ch * 2, tp & 255);
			a.write(0, ch * 2 + 1, tp >> 8);
			if (noise) a.write(0, 6, F[o + 4] & 31);
			let mix = a.sr[7] | 1 << ch | 8 << ch;
			if (tone) mix &= ~(1 << ch);
			if (noise) mix &= ~(8 << ch);
			a.write(0, 7, mix & 63);
			a.write(0, 8 + ch, lvl === 16 ? 16 : lvl & 15);
			s.lvl = lvl;
			s.fi++;
		} else if (!s.held) {
			s.lvl = s.lvl === 16 ? 0 : Math.max(0, s.lvl - 2);
			a.write(0, 8 + ch, s.lvl);
			if (!s.lvl) {
				s.on = false;
				a.write(0, 7, a.sr[7] | 9 << ch);
				this.sFree.push(ch);
			}
		}
	}
	adpOn(note) {
		if (!this.av) return;
		const a = this.aud, av = this.av, stop = Math.max(0, Math.ceil(av.data.length / 4) - 1);
		const dn = Math.max(1, Math.min(65535, Math.round(av.dn * Math.pow(2, (note - 60) / 12))));
		a.write(1, 0, 1);
		a.write(1, 1, 192);
		a.write(1, 2, 0);
		a.write(1, 3, 0);
		a.write(1, 4, stop & 255);
		a.write(1, 5, stop >> 8);
		a.write(1, 9, dn & 255);
		a.write(1, 10, dn >> 8);
		a.write(1, 11, av.lvl || 255);
		a.write(1, 0, 160 | (av.rep ? 16 : 0));
		this.adpNote = note;
		this.aOn = true;
		this.aIdle = 0;
	}
	setSolo(on, spans) {
		if (!on || !spans) {
			this.solo = null;
			this.chip.mute = this.userMute || 0;
			return;
		}
		const per = /* @__PURE__ */ new Map(), S = spans;
		for (let i = 0; i + 2 < S.length; i += 3) {
			const c = S[i + 2];
			if (!per.has(c)) per.set(c, []);
			per.get(c).push(S[i], S[i + 1]);
		}
		this.solo = [...per].map(([c, a]) => ({
			c,
			a: Float64Array.from(a)
		}));
		this.soloCnt = 0;
		this.chip.mute = (this.userMute || 0) | this.soloMask(this.t);
	}
	soloMask(t) {
		let keep = 0;
		for (const S of this.solo) {
			const a = S.a, n = a.length >> 1;
			let lo = 0, hi = n;
			while (lo < hi) {
				const m = lo + hi >> 1;
				if (a[m * 2 + 1] <= t) lo = m + 1;
				else hi = m;
			}
			if (lo < n && a[lo * 2] <= t) keep |= 1 << S.c;
		}
		return MUTE_ALL & ~keep;
	}
	load(m) {
		this.playing = false;
		this.solo = null;
		this.chip.mute = this.userMute || 0;
		this.chip.setup(m.clock, m.pd);
		this.times = m.times;
		this.cmds = m.cmds;
		this.n = m.times.length;
		this.loopIdx = m.loopIdx;
		this.loopT = m.loopT;
		this.dur = m.dur;
		this.blocks = m.blocks || [];
		this.seekTo(0);
		if (m.autoplay) this.playing = true;
	}
	apply(i) {
		const c = this.cmds[i], port = c >> 16 & 1, a = c >> 8 & 255, v = c & 255;
		this.chip.write(port, a, v);
		const k = port * 256 + a;
		this.regs[k] = v;
		if (this.dirty[k] < 255) this.dirty[k]++;
	}
	/** Resets the chip and re-applies every write up to `t` seconds. */
	seekTo(t) {
		const ch = this.chip;
		ch.reset();
		for (const b of this.blocks) ch.mem.set(b.data.subarray(0, Math.max(0, Math.min(b.data.length, ch.mem.length - b.addr))), b.addr);
		this.regs.fill(0);
		this.idx = 0;
		if (!this.n) {
			this.t = 0;
			return;
		}
		t = Math.max(0, Math.min(t, this.dur));
		while (this.idx < this.n && this.times[this.idx] <= t) this.apply(this.idx++);
		for (const C of ch.ch) for (const s of C.s) if (s.key) {
			s.vol = 0;
			s.state = s.sl === 0 ? 2 : 3;
			ch.vo(s);
		}
		this.dirty.fill(1);
		this.full = true;
		this.t = t;
		this.passes = 0;
		this.fadeLeft = 0;
		this.fadeLen = 0;
		this.tail = 0;
		this.endFlag = false;
		this.frac = 0;
		this.pL = this.pR = this.cL = this.cR = 0;
	}
	step() {
		const ch = this.chip, dt = 1 / ch.fmRate;
		while (this.idx < this.n && this.times[this.idx] <= this.t) this.apply(this.idx++);
		if (this.idx >= this.n && this.t >= this.dur && !this.tail) {
			if (this.loopIdx >= 0 && this.loopIdx < this.n && this.dur - this.loopT > .05 && (this.forever || this.passes < 2 || this.fadeLen)) {
				this.passes++;
				this.idx = this.loopIdx;
				this.t = this.loopT;
				if (!this.forever && this.passes === 2) this.fadeLeft = this.fadeLen = 5;
			} else this.tail = 1.5;
		}
		if (this.solo && (this.soloCnt = this.soloCnt + 1 & 31) === 0) ch.mute = (this.userMute || 0) | this.soloMask(this.t);
		ch.sample();
		this.t += dt;
		if (this.fadeLen) {
			this.fadeLeft -= dt;
			if (this.fadeLeft <= 0) this.finish();
		}
		if (this.tail) {
			this.tail -= dt;
			if (this.tail <= 0) this.finish();
		}
	}
	finish() {
		this.playing = false;
		this.endFlag = true;
		this.fadeLen = 0;
		this.tail = 0;
	}
	/** Renders `n` stereo frames at the output rate. */
	render(L, R, n) {
		for (let i = 0; i < n; i++) {
			if (!this.playing && !this.aOn) {
				L[i] = R[i] = 0;
				continue;
			}
			let l = 0, r = 0;
			if (this.playing) {
				this.frac += this.chip.fmRate / this.rate;
				while (this.frac >= 1) {
					this.frac -= 1;
					this.pL = this.cL;
					this.pR = this.cR;
					this.step();
					this.cL = this.chip.L;
					this.cR = this.chip.R;
					if (!this.playing) break;
				}
				const fg = this.fadeLen ? Math.max(0, this.fadeLeft / this.fadeLen) : 1;
				l = (this.pL + (this.cL - this.pL) * this.frac) * fg;
				r = (this.pR + (this.cR - this.pR) * this.frac) * fg;
			}
			if (this.aOn) {
				const a = this.aud;
				this.afrac += a.fmRate / this.rate;
				while (this.afrac >= 1) {
					this.afrac -= 1;
					this.aP = this.aC;
					this.aPr = this.aCr;
					a.sample();
					this.aC = a.L;
					this.aCr = a.R;
				}
				l += this.aP + (this.aC - this.aP) * this.afrac;
				r += this.aPr + (this.aCr - this.aPr) * this.afrac;
				this.sAcc += 1 / this.rate;
				while (this.sAcc >= .01) {
					this.sAcc -= .01;
					for (let k = 0; k < 3; k++) if (this.sch[k].on) this.ssgFrame(k);
				}
				if (!this.aHeld.size && !this.sch[0].on && !this.sch[1].on && !this.sch[2].on && !a.busy && (this.aIdle += 1 / this.rate) > 5) this.aOn = false;
			}
			const yl = l - this.dxL + .9995 * this.dcL, yr = r - this.dxR + .9995 * this.dcR;
			this.dxL = l;
			this.dxR = r;
			this.dcL = yl;
			this.dcR = yr;
			const g = this.master;
			l = yl * g;
			r = yr * g;
			L[i] = l > 1 ? 1 : l < -1 ? -1 : l;
			R[i] = r > 1 ? 1 : r < -1 ? -1 : r;
		}
	}
	/** Snapshot for the page; clears the dirty counts and peak meters. */
	status() {
		const s = {
			type: "st",
			t: this.t,
			playing: this.playing,
			end: this.endFlag,
			rom: this.chip.romLoaded,
			regs: this.regs.slice(),
			dirty: this.dirty.slice(),
			pk: this.chip.pk.slice(),
			full: this.full
		};
		this.dirty.fill(0);
		this.chip.pk.fill(0);
		this.full = false;
		return s;
	}
};
// src/constants.ts
/** Name the processor registers under, for `new AudioWorkletNode(ctx, PROCESSOR_NAME)`. */
const PROCESSOR_NAME = "opna-player";
// src/processor.ts
/**
* AudioWorklet entry: registers the 'opna-player' processor.
* Load this file with `audioWorklet.addModule(url)`; it is self-contained once built.
*/
var OPNAProcessor = class extends AudioWorkletProcessor {
	p = new Player(sampleRate);
	cnt = 0;
	wasEnd = false;
	constructor() {
		super();
		this.port.onmessage = (e) => {
			this.p.msg(e.data);
			this.port.postMessage(this.p.status());
		};
	}
	process(_inputs, outputs) {
		const o = outputs[0], L = o[0], R = o[1] || o[0];
		this.p.render(L, R, L.length);
		this.cnt += L.length;
		if (this.cnt >= 2048 || this.p.endFlag && !this.wasEnd) {
			this.cnt = 0;
			this.wasEnd = this.p.endFlag;
			this.port.postMessage(this.p.status());
		}
		return true;
	}
};
registerProcessor(PROCESSOR_NAME, OPNAProcessor);

//# sourceMappingURL=opna-processor.js.map