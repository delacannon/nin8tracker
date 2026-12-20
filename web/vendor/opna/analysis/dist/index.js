import { Chip } from "@opna/worklet/core";
// src/fm.ts
/** Register offsets of S1, S2, S3, S4. */
var SLOT_OFFSETS = [
	0,
	8,
	4,
	12
];
/** Carrier slots (0-based S1..S4) per algorithm. */
var CARRIERS = [
	[3],
	[3],
	[3],
	[3],
	[1, 3],
	[
		1,
		2,
		3
	],
	[
		1,
		2,
		3
	],
	[
		0,
		1,
		2,
		3
	]
];
/** Feedback setting → modulation depth. */
var FEEDBACK_NAMES = [
	"off",
	"π/16",
	"π/8",
	"π/4",
	"π/2",
	"π",
	"2π",
	"4π"
];
var MAX_VOICES = 256;
/** Finds every distinct FM voice by reading the registers at each key-on. */
function scanFM(song) {
	const chanKeys = [
		[],
		[],
		[],
		[],
		[],
		[]
	];
	if (song.kind === "psg") return {
		voices: [],
		chanKeys
	};
	const R = /* @__PURE__ */ new Uint8Array(512), map = /* @__PURE__ */ new Map(), out = [], T = song.times, C = song.cmds, fmRate = song.clock / (72 * song.pd), act = new Array(6).fill(null);
	const pitchOf = (b, cc) => {
		const hi = R[b + 164 + cc], fn = R[b + 160 + cc] | (hi & 7) << 8;
		if (!fn) return null;
		return 69 + 12 * Math.log2(fn * fmRate * Math.pow(2, (hi >> 3 & 7) - 1) / 1048576 / 440);
	};
	const endN = (ch, t) => {
		const a = act[ch];
		if (a) {
			a.m.d = Math.max(.005, t - a.m.t);
			act[ch] = null;
		}
	};
	for (let i = 0; i < T.length; i++) {
		const c = C[i], port = c >> 16 & 1, a = c >> 8 & 255, v = c & 255, t = T[i];
		R[port * 256 + a] = v;
		if (a >= 160 && a <= 162 && (port === 0 || song.kind === "opna")) {
			const ch = a - 160 + (port ? 3 : 0), A = act[ch];
			if (A) {
				const p = pitchOf(port * 256, a - 160);
				if (p != null && Math.abs(p - A.m.p) >= .75) {
					const V = A.V;
					endN(ch, t);
					const m = {
						t,
						p,
						d: 0,
						ch
					};
					V.notes.push(m);
					act[ch] = {
						m,
						V
					};
				}
			}
			continue;
		}
		if (port || a !== 40) continue;
		let ch = v & 3;
		if (ch === 3) continue;
		if (v & 4) {
			if (song.kind !== "opna") continue;
			ch += 3;
		}
		endN(ch, t);
		if (!(v & 240)) continue;
		const b = ch >= 3 ? 256 : 0, cc = ch % 3, fa = R[b + 176 + cc], alg = fa & 7, fb = fa >> 3 & 7, car = CARRIERS[alg];
		const ops = SLOT_OFFSETS.map((o, k) => {
			const g = (r) => R[b + r + o + cc];
			return {
				ar: g(80) & 31,
				dr: g(96) & 31,
				sr: g(112) & 31,
				rr: g(128) & 15,
				sl: g(128) >> 4,
				tl: g(64) & 127,
				ks: g(80) >> 6,
				ml: g(48) & 15,
				dt: g(48) >> 4 & 7,
				am: g(96) >> 7,
				ssg: g(144) & 15,
				car: car.includes(k)
			};
		});
		const key = alg + "," + fb + "|" + ops.map((o) => [
			o.ar,
			o.dr,
			o.sr,
			o.rr,
			o.sl,
			o.car ? "c" : o.tl,
			o.ks,
			o.ml,
			o.dt,
			o.am,
			o.ssg
		].join(",")).join("|");
		let V = map.get(key);
		if (!V) {
			if (out.length >= MAX_VOICES) continue;
			const lr = R[b + 180 + cc];
			V = {
				n: out.length + 1,
				alg,
				fb,
				ops,
				ams: lr >> 4 & 3,
				pms: lr & 7,
				lfo: R[34],
				chans: /* @__PURE__ */ new Set(),
				count: 0,
				t,
				notes: []
			};
			map.set(key, V);
			out.push(V);
		} else {
			const W = V;
			ops.forEach((o, k) => {
				if (o.car && o.tl < W.ops[k].tl) W.ops[k].tl = o.tl;
			});
		}
		V.chans.add(ch);
		V.count++;
		chanKeys[ch].push([t, V]);
		const p = pitchOf(b, cc);
		if (p != null) {
			const m = {
				t,
				p,
				d: 0,
				ch
			};
			V.notes.push(m);
			act[ch] = {
				m,
				V
			};
		}
	}
	for (let ch = 0; ch < 6; ch++) endN(ch, song.dur);
	return {
		voices: out,
		chanKeys
	};
}
/** Signed detune −3…3 from the raw DT value. */
var signedDetune = (d) => d & 4 ? -(d & 3) : d & 3;
/** The voice as `[address, value]` writes for CH1 (A1 = 0), in register order S1, S3, S2, S4. */
function fmVoiceRegisters(V) {
	const L = [[176, V.fb << 3 | V.alg], [180, 192 | V.ams << 4 | V.pms]];
	const fields = [
		[48, (o) => o.dt << 4 | o.ml],
		[64, (o) => o.tl],
		[80, (o) => o.ks << 6 | o.ar],
		[96, (o) => o.am << 7 | o.dr],
		[112, (o) => o.sr],
		[128, (o) => o.sl << 4 | o.rr],
		[144, (o) => o.ssg]
	];
	for (const [b, f] of fields) for (const k of [
		0,
		2,
		1,
		3
	]) L.push([b + SLOT_OFFSETS[k], f(V.ops[k])]);
	return L;
}
// src/ssg.ts
/** Frame length of SSG instruments in seconds. */
var SSG_FRAME = .01;
var MAX_INSTRUMENTS = 64;
/**
* Splits the SSG channels into notes and groups them into instruments by their level,
* pitch and noise movement every 10 ms.
*
* A new note starts when a channel starts sounding, its level jumps back up, its pitch
* changes after a 60 ms gap, or its hardware envelope restarts.
*/
function scanSSG(song) {
	const T = song.times, C = song.cmds, N = T.length, R = /* @__PURE__ */ new Uint8Array(16), out = [], FR = SSG_FRAME, ssgClk = song.clock * 2 / (4 * song.pd);
	if (!N) return out;
	const st = [
		0,
		1,
		2
	].map(() => ({
		cur: null,
		hold: false,
		lastTp: -1,
		open: null
	}));
	const tpOf = (c) => Math.max(1, R[c * 2] | (R[c * 2 + 1] & 15) << 8);
	const snd = (c) => {
		const L = R[8 + c];
		return (!(R[7] >> c & 1) || !(R[7] >> c + 3 & 1)) && (L & 16 || (L & 15) > 0);
	};
	const frame = (c, n) => {
		const L = R[8 + c];
		n.f.push(L & 16 ? 16 : L & 15, Math.round(1200 * Math.log2(n.tp0 / tpOf(c))), R[7] >> c & 1 ? 0 : 1, R[7] >> c + 3 & 1 ? 0 : 1, R[6] & 31);
	};
	const closeOpen = (c, t) => {
		const o = st[c].open;
		if (o) {
			o.d = Math.max(.005, t - o.t);
			st[c].open = null;
		}
	};
	const fin = (c, tEnd) => {
		const n = st[c].cur;
		st[c].cur = null;
		if (!n || !n.f.length) return;
		const fr = n.f, k = fr.length / 5;
		let mx = 0;
		for (let i = 0; i < k; i++) if (fr[i * 5] < 16) mx = Math.max(mx, fr[i * 5]);
		const sh = mx ? 15 - mx : 0;
		for (let i = 0; i < k; i++) if (fr[i * 5] > 0 && fr[i * 5] < 16) fr[i * 5] += sh;
		const hk = n.hw ? n.hw.join(",") : "-", same = (X) => {
			if (X.hk !== hk) return false;
			const m = Math.min(k, X.f.length / 5, 16);
			for (let i = 0; i < m; i++) {
				const o = i * 5, g = X.f;
				if (g[o] !== fr[o] || Math.abs(g[o + 1] - fr[o + 1]) > 10 || g[o + 2] !== fr[o + 2] || g[o + 3] !== fr[o + 3] || fr[o + 3] && g[o + 4] !== fr[o + 4]) return false;
			}
			return true;
		};
		let V = out.find(same);
		if (!V) {
			if (out.length >= MAX_INSTRUMENTS) return;
			V = {
				n: out.length + 1,
				f: fr,
				hw: n.hw,
				hk,
				chans: /* @__PURE__ */ new Set(),
				count: 0,
				t: n.t,
				notes: []
			};
			out.push(V);
		} else if (fr.length > V.f.length) V.f = fr;
		V.chans.add(c);
		V.count++;
		const m = {
			t: n.t,
			p: 69 + 12 * Math.log2(ssgClk / (16 * n.tp0) / 440),
			d: 0,
			ch: c
		};
		V.notes.push(m);
		if (tEnd != null) m.d = Math.max(.005, tEnd - n.t);
		else st[c].open = m;
	};
	const start = (c, t) => {
		const L = R[8 + c];
		st[c].cur = {
			t,
			tp0: tpOf(c),
			f: [],
			next: t,
			hw: L & 16 ? [R[13] & 15, R[11] | R[12] << 8] : null
		};
	};
	const adv = (t) => {
		for (let c = 0; c < 3; c++) {
			const n = st[c].cur;
			if (!n) continue;
			while (n.next <= t) {
				frame(c, n);
				n.next += FR;
				if (n.f.length >= 1e3) {
					fin(c, null);
					st[c].hold = true;
					break;
				}
			}
		}
	};
	let i = 0;
	while (i < N) {
		const t = T[i];
		adv(t - 1e-9);
		const pl = [
			R[8],
			R[9],
			R[10]
		], ptp = [
			tpOf(0),
			tpOf(1),
			tpOf(2)
		];
		let envW = false, any = false;
		for (; i < N && T[i] === t; i++) {
			const c = C[i];
			if (c >> 16 & 1) continue;
			const a = c >> 8 & 255;
			if (a >= 16) continue;
			R[a] = c & 255;
			any = true;
			if (a === 13) envW = true;
		}
		if (!any) continue;
		for (let c = 0; c < 3; c++) {
			const s = st[c];
			if (!snd(c)) {
				if (s.cur) fin(c, t);
				closeOpen(c, t);
				s.hold = false;
				continue;
			}
			const L = R[8 + c], P = pl[c], tp = tpOf(c), dc = Math.abs(1200 * Math.log2(tp / ptp[c]));
			let re = false;
			if (!s.cur && !s.hold) re = true;
			else if (envW && L & 16) re = true;
			else if (L & 16 && !(P & 16)) re = true;
			else if (!(L & 16) && !(P & 16) && (L & 15) - (P & 15) >= 3) re = true;
			else if (dc > 40 && t - s.lastTp >= .06) re = true;
			if (dc > .5) s.lastTp = t;
			if (re) {
				if (s.cur) fin(c, t);
				closeOpen(c, t);
				s.hold = false;
				start(c, t);
				s.lastTp = t;
			}
		}
	}
	const tE = T[N - 1] + .3;
	adv(tE);
	for (let c = 0; c < 3; c++) {
		fin(c, tE);
		closeOpen(c, tE);
	}
	return out;
}
/** 'Hardware envelope · Tone + noise' style description. */
function ssgKind(V) {
	const k = V.f.length / 5;
	let t = 0, n = 0;
	for (let i = 0; i < k; i++) {
		t |= V.f[i * 5 + 2];
		n |= V.f[i * 5 + 3];
	}
	return (V.hw ? "Hardware envelope · " : "") + (t && n ? "Tone + noise" : n ? "Noise" : "Tone");
}
// src/adpcm.ts
var AB1 = [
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
var AB2 = [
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
var MAX_SAMPLES = 128;
/**
* Finds every ADPCM-B sample played from memory: replays the ADPCM writes on a chip and
* copies the memory between start and stop at each start.
*/
function scanADPCM(song) {
	if (song.kind !== "opna") return [];
	const c = new Chip();
	c.setup(song.clock, song.pd);
	for (const b of song.blocks) c.mem.set(b.data.subarray(0, Math.max(0, Math.min(b.data.length, c.mem.length - b.addr))), b.addr);
	const T = song.times, C = song.cmds, out = [], map = /* @__PURE__ */ new Map(), fmRate = song.clock / (72 * song.pd);
	let open = null;
	const close = (t) => {
		if (open) {
			open.m.d = Math.max(.005, Math.min(t, open.nat) - open.m.t);
			open = null;
		}
	};
	for (let i = 0; i < T.length; i++) {
		const m = C[i];
		if (!(m >> 16 & 1)) continue;
		const a = m >> 8 & 255, v = m & 255;
		if (a > 16) continue;
		c.adpW(a, v);
		if (a !== 0) continue;
		close(T[i]);
		if ((v & 224) !== 160) continue;
		const s0 = c.start, e0 = Math.min(c.end, c.mem.length - 1);
		if (e0 < s0) continue;
		const data = c.mem.slice(s0, Math.min(e0 + 1, s0 + (1 << 19)));
		let h = 0x811c9dc5;
		for (let k = 0; k < data.length; k += 7) h = Math.imul(h ^ data[k], 16777619);
		const key = `${s0}:${e0}:${h}`;
		let V = map.get(key);
		if (!V) {
			if (out.length >= MAX_SAMPLES) continue;
			V = {
				n: out.length + 1,
				start: s0,
				end: e0,
				data,
				dn: c.dn,
				lvl: c.lvl,
				l: c.aL,
				r: c.aR,
				rep: !!(v & 16),
				ram: c.ar[1] & 3,
				rate: c.dn / 65536 * fmRate,
				count: 0,
				t: T[i],
				notes: []
			};
			map.set(key, V);
			out.push(V);
		}
		V.count++;
		const dn = c.dn || V.dn || 1, nm = {
			t: T[i],
			p: 60 + 12 * Math.log2(dn / (V.dn || 1)),
			d: 0,
			ch: 0
		};
		V.notes.push(nm);
		open = {
			m: nm,
			nat: v & 16 ? 1e400 : T[i] + data.length * 2 / (dn / 65536 * fmRate)
		};
	}
	close(song.dur);
	return out;
}
/** Decodes 4-bit ADPCM-B bytes (high nibble first) to floats in −1…1. */
function decodeADPCM(u) {
	const n = u.length * 2, o = new Float32Array(n);
	let acc = 0, d = 127;
	for (let i = 0; i < n; i++) {
		const b = u[i >> 1], x = i & 1 ? b & 15 : b >> 4;
		acc += Math.trunc(AB1[x] * d / 8);
		if (acc > 32767) acc = 32767;
		else if (acc < -32768) acc = -32768;
		d = d * AB2[x] >> 6;
		if (d < 127) d = 127;
		else if (d > 24576) d = 24576;
		o[i] = acc / 32768;
	}
	return o;
}
// src/tempo.ts
/**
* Estimates the tempo: reads Timer B (or A) exactly for the driver tick, then finds the
* ticks per beat from where notes start. Bar lines assume 4/4.
*
* @param ssg SSG instruments from `scanSSG`, whose note starts also count.
* @returns null when the song has fewer than two writes.
*/
function analyseTempo(song, ssg) {
	const T = song.times, C = song.cmds, N = T.length;
	if (N < 2) return null;
	const clk = song.kind === "psg" ? 0 : song.real, q = song.q || 1 / 44100, dur = song.dur;
	const tb = [], ta = [];
	let a24 = 0, a25 = 0, r27 = 0;
	for (let i = 0; i < N; i++) {
		const c = C[i];
		if (c >> 16 & 1) continue;
		const a = c >> 8 & 255, v = c & 255;
		if (a === 38) tb.push([T[i], v]);
		else if (a === 36) {
			a24 = v;
			ta.push([T[i], a24 << 2 | a25 & 3]);
		} else if (a === 37) {
			a25 = v;
			ta.push([T[i], a24 << 2 | a25 & 3]);
		} else if (a === 39) r27 |= v;
	}
	const ts = [];
	for (let i = 0; i < N; i++) if (!i || T[i] !== T[i - 1]) ts.push(T[i]);
	const score = (P) => {
		if (!P || P < q * 3) return -1;
		let ok = 0, n = 0;
		for (let i = 1; i < ts.length && n < 6e3; i++) {
			const d = ts[i] - ts[i - 1];
			if (d > 2) continue;
			n++;
			const k = Math.round(d / P);
			if (k >= 1 && Math.abs(d - k * P) <= Math.max(q * 1.5, P * .02)) ok++;
		}
		return n ? ok / n : -1;
	};
	const modeVal = (W) => {
		const m = /* @__PURE__ */ new Map();
		let b = 0, bc = 0;
		for (const [, v] of W) {
			const c = (m.get(v) || 0) + 1;
			m.set(v, c);
			if (c > bc) {
				bc = c;
				b = v;
			}
		}
		return b;
	};
	const pB = (v) => clk ? 1152 * (256 - v) / clk : 0, pA = (v) => clk ? 72 * (1024 - v) / clk : 0;
	let src = null, W = null, per = null;
	const sB = tb.length ? score(pB(modeVal(tb))) : -2, sA = ta.length ? score(pA(modeVal(ta))) : -2;
	if (tb.length && (sB >= sA - .05 || !(r27 & 5))) {
		src = "B";
		W = tb;
		per = pB;
	} else if (ta.length) {
		src = "A";
		W = ta;
		per = pA;
	}
	let segs = [];
	if (W && per) for (const [t, v] of W) {
		const P = per(v);
		if (!(P > 0)) continue;
		if (segs.length && segs[segs.length - 1].v === v) continue;
		segs.push({
			t: segs.length ? t : 0,
			P,
			v,
			k0: 0
		});
	}
	if (!segs.length) {
		const h = /* @__PURE__ */ new Map();
		for (let i = 1; i < ts.length; i++) {
			const d = ts[i] - ts[i - 1];
			if (d < .003 || d > .04) continue;
			const k = Math.round(d * 2e4);
			h.set(k, (h.get(k) || 0) + 1);
		}
		let best = 0, bc = 0;
		for (const [k, c] of h) if (c > bc) {
			bc = c;
			best = k;
		}
		const P = best / 2e4;
		if (P && score(P) > .6) segs = [{
			t: 0,
			P,
			v: null,
			k0: 0
		}];
		src = segs.length ? "log" : null;
	}
	const unit = segs.length ? "tick" : "bin";
	if (!segs.length) segs = [{
		t: 0,
		P: .005,
		v: null,
		k0: 0
	}];
	let k0 = 0;
	for (let i = 0; i < segs.length; i++) {
		if (i) k0 += (segs[i].t - segs[i - 1].t) / segs[i - 1].P;
		segs[i].k0 = k0;
	}
	const segAt = (t) => {
		let lo = 0, hi = segs.length - 1;
		while (lo < hi) {
			const m = lo + hi + 1 >> 1;
			if (segs[m].t <= t) lo = m;
			else hi = m - 1;
		}
		return segs[lo];
	};
	const toK = (t) => {
		const s = segAt(t);
		return s.k0 + (t - s.t) / s.P;
	}, toT = (k) => {
		let s = segs[0];
		for (const x of segs) if (x.k0 <= k) s = x;
		return s.t + (k - s.k0) * s.P;
	};
	const onT = [];
	for (let i = 0; i < N; i++) {
		const c = C[i], port = c >> 16 & 1, a = c >> 8 & 255, v = c & 255;
		if (!port && a === 40 && v & 240 && (v & 3) !== 3) onT.push(T[i]);
		else if (!port && a === 16 && !(v & 128) && v & 63) onT.push(T[i]);
		else if (port && a === 0 && (v & 224) === 160) onT.push(T[i]);
	}
	for (const V of ssg || []) for (const m of V.notes) onT.push(m.t);
	onT.sort((a, b) => a - b);
	if (onT.length < 8) return {
		src,
		segs,
		unit,
		clk,
		dur,
		none: true
	};
	const idx = onT.map((t) => Math.round(toK(t))), maxI = Math.min(idx[idx.length - 1] + 1, 4e5), h = new Uint8Array(maxI + 1), hc = new Uint16Array(maxI + 1);
	for (const i of idx) if (i <= maxI) {
		h[i] = 1;
		if (hc[i] < 65535) hc[i]++;
	}
	let wP = 0, longest = segs[0];
	for (let i = 0; i < segs.length; i++) {
		const len = (i + 1 < segs.length ? segs[i + 1].t : dur) - segs[i].t;
		if (len > wP) {
			wP = len;
			longest = segs[i];
		}
	}
	const P0 = longest.P;
	const Lmin = Math.max(2, Math.ceil(.25 / P0)), Lmax = Math.min(Math.floor(1.4 / P0), maxI >> 2), tol = unit === "bin" ? 1 : 0;
	const autoc = (L) => {
		let s = 0;
		for (let i = 0; i + L <= maxI; i++) if (h[i]) {
			let hit = h[i + L];
			for (let d = 1; !hit && d <= tol; d++) hit = h[i + L + d] || h[i + L - d];
			if (hit) s++;
		}
		return s;
	};
	const cnt = idx.length;
	let bestL = 0, bestS = -1;
	const A = /* @__PURE__ */ new Map();
	for (let L = Lmin; L <= Lmax; L++) A.set(L, autoc(L));
	for (let L = Lmin; L <= Lmax; L++) {
		const a = A.get(L), a2 = A.get(2 * L) ?? autoc(2 * L), bpm = 60 / (L * P0), w = Math.exp(-.5 * Math.pow(Math.log2(bpm / 120) / .9, 2)), s = (a + .5 * a2) * w;
		if (s > bestS) {
			bestS = s;
			bestL = L;
		}
	}
	if (!bestL) return {
		src,
		segs,
		unit,
		clk,
		dur,
		none: true
	};
	const L = bestL, conf = A.get(L) / cnt;
	const ph = new Float64Array(L);
	for (let i = 0; i <= maxI; i++) if (h[i]) ph[i % L] += 1;
	let phi = 0;
	for (let i = 1; i < L; i++) if (ph[i] > ph[phi]) phi = i;
	const bar = /* @__PURE__ */ new Float64Array(4);
	for (let i = 0; i <= maxI; i++) if (hc[i]) {
		const r = ((i - phi) % (4 * L) + 4 * L) % (4 * L);
		if (r % L === 0) bar[r / L] += hc[i];
	}
	let bm = 0;
	for (let i = 1; i < 4; i++) if (bar[i] > bar[bm]) bm = i;
	const beats = [], totK = toK(dur);
	for (let k = phi, j = 0; k <= totK && j < 2e4; k += L, j++) beats.push(toT(k));
	const map = segs.map((s) => ({
		t: s.t,
		bpm: 60 / (L * s.P),
		v: s.v
	}));
	return {
		src,
		segs,
		unit,
		clk,
		dur,
		L,
		conf,
		beats,
		barOff: bm,
		bpm: 60 / (L * P0),
		P0,
		v0: longest.v,
		map
	};
}
/** Tempo in BPM at `t` seconds, or null if unknown. */
function bpmAt(tempo, t) {
	if (!tempo || tempo.none) return null;
	let b = tempo.map[0].bpm;
	for (const m of tempo.map) if (m.t <= t) b = m.bpm;
	return b;
}
// src/notes.ts
function noteStats(notes) {
	let minP = 1e9, maxP = -1e9, maxD = 0, total = 0;
	const hist = /* @__PURE__ */ new Map();
	for (const m of notes) {
		if (m.p < minP) minP = m.p;
		if (m.p > maxP) maxP = m.p;
		if (m.d > maxD) maxD = m.d;
		total += m.d;
		const r = Math.round(m.p);
		hist.set(r, (hist.get(r) || 0) + 1);
	}
	return {
		minP,
		maxP,
		maxD,
		total,
		hist
	};
}
/**
* Solo spans for the engine (`setSolo`): flat `[start, end, muteBit, …]` covering the
* times each channel plays this sound, merged per channel.
*
* @param chanKeys from `scanFM`, needed for FM voices.
*/
function soloSpans(kind, V, chanKeys = []) {
	const per = /* @__PURE__ */ new Map(), add = (c, a, b) => {
		if (!per.has(c)) per.set(c, []);
		per.get(c).push([a, b]);
	};
	if (kind === "fm") chanKeys.forEach((ev, ch) => {
		for (let i = 0; i < ev.length; i++) if (ev[i][1] === V) add(ch, ev[i][0], i + 1 < ev.length ? ev[i + 1][0] : 1e400);
	});
	else for (const m of V.notes) add(kind === "ssg" ? 6 + m.ch : 10, m.t, m.t + m.d + .01);
	const out = [];
	for (const [c, arr] of per) {
		arr.sort((x, y) => x[0] - y[0]);
		let cur = null;
		for (const [a, b] of arr) if (cur && a <= cur[1]) cur[1] = Math.max(cur[1], b);
		else {
			if (cur) out.push(cur[0], cur[1], c);
			cur = [a, b];
		}
		if (cur) out.push(cur[0], cur[1], c);
	}
	return Float64Array.from(out);
}
// src/format.ts
/** `$XX` hex. */
var hx = (n) => "$" + n.toString(16).toUpperCase().padStart(2, "0");
/** Two hex digits. */
var hex2 = (n) => n.toString(16).toUpperCase().padStart(2, "0");
/** m:ss */
var fmtTime = (t) => {
	t = Math.max(0, t || 0);
	return Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
};
/** Short duration: '250 ms' or '1.25 s'. */
var fmtDuration = (s) => s < 1 ? Math.round(s * 1e3) + " ms" : s.toFixed(2) + " s";
// src/text-formats.ts
var chList = (V) => [...V.chans].sort().map((c) => "FM" + (c + 1)).join(", ");
var sChan = (V) => [...V.chans].sort().map((c) => "ABC"[c]).join(", ");
var ssgLev = (x) => x === 16 ? "E" : String(x);
var FM_FORMATS = {
	pmd: {
		label: "PMD",
		render: (V) => `; Voice ${V.n} · ${chList(V)} · first heard at ${fmtTime(V.t)}\n@${String(V.n).padStart(3, "0")} ${String(V.alg).padStart(3, "0")} ${String(V.fb).padStart(3, "0")} =voice${V.n}\n;  AR  DR  SR  RR  SL  TL  KS  ML  DT AMS\n` + V.ops.map((o) => [
			o.ar,
			o.dr,
			o.sr,
			o.rr,
			o.sl,
			o.tl,
			o.ks,
			o.ml,
			signedDetune(o.dt),
			o.am
		].map((x) => String(x).padStart(4)).join("")).join("\n"),
		note: "Operator lines run S1 to S4; DT is signed (−3 to 3); AMS is the slot's AM switch."
	},
	mucom: {
		label: "MUCOM88",
		render: (V) => `  @${V.n}\n  ${V.fb},${V.alg}\n` + V.ops.map((o) => "  " + [
			o.ar,
			o.dr,
			o.sr,
			o.rr,
			o.sl,
			o.tl,
			o.ks,
			o.ml,
			o.dt
		].join(",")).join("\n"),
		note: "Operator lines run op1 to op4 (S1 to S4); DT is the raw register value, where 5–7 detune downwards."
	},
	regs: {
		label: "Register writes",
		render: (V) => {
			const L = [
				`; Voice ${V.n} on FM1 (A1 = 0). FM2 and FM3: add 1 and 2 to each address. FM4–6: same addresses with A1 = 1.`,
				`$B0 ${hx(V.fb << 3 | V.alg)}   ; FB ${V.fb}, algorithm ${V.alg}`,
				`$B4 ${hx(192 | V.ams << 4 | V.pms)}   ; L and R on, AMS ${V.ams}, PMS ${V.pms}`
			];
			[
				[
					48,
					(o) => o.dt << 4 | o.ml,
					"DT/MULTI"
				],
				[
					64,
					(o) => o.tl,
					"TL"
				],
				[
					80,
					(o) => o.ks << 6 | o.ar,
					"KS/AR"
				],
				[
					96,
					(o) => o.am << 7 | o.dr,
					"AMON/DR"
				],
				[
					112,
					(o) => o.sr,
					"SR"
				],
				[
					128,
					(o) => o.sl << 4 | o.rr,
					"SL/RR"
				],
				[
					144,
					(o) => o.ssg,
					"SSG-EG"
				]
			].forEach(([b, f, nm]) => [
				0,
				2,
				1,
				3
			].forEach((k) => L.push(`${hx(b + SLOT_OFFSETS[k])} ${hx(f(V.ops[k]))}   ; S${k + 1} ${nm}`)));
			return L.join("\n");
		},
		note: "Exact bytes in register order (S1, S3, S2, S4), as the chip expects them."
	}
};
var SSG_FORMATS = {
	frames: {
		label: "Frames",
		render: (V) => {
			const k = V.f.length / 5;
			let s = `; SSG instrument ${V.n} · ${ssgKind(V)} · channel ${sChan(V)} · 10 ms frames\n${V.hw ? `; hardware envelope: shape ${V.hw[0].toString(2).padStart(4, "0")}, period ${V.hw[1]}\n` : ""};    ms  level  pitch  tone  noise  noise period\n`;
			for (let i = 0; i < k; i++) {
				const o = i * 5;
				s += `${String(i * 10).padStart(7)}${ssgLev(V.f[o]).padStart(7)}${String(V.f[o + 1]).padStart(7)}${(V.f[o + 2] ? "on" : "off").padStart(6)}${(V.f[o + 3] ? "on" : "off").padStart(7)}${(V.f[o + 3] ? String(V.f[o + 4]) : "–").padStart(14)}\n`;
			}
			return s.trimEnd();
		},
		note: "One line per 10 ms from the start of the note. Level 0–15 (E = hardware envelope); pitch is in cents from the note played."
	},
	macro: {
		label: "Macro lists",
		render: (V) => {
			const k = V.f.length / 5, col = (j) => Array.from({ length: k }, (_, i) => V.f[i * 5 + j]);
			const nz = col(3).some((x) => x);
			return [
				`; SSG instrument ${V.n} · ${ssgKind(V)} · one value every 10 ms`,
				`Volume: ${col(0).map((x) => x === 16 ? 15 : x).join(" ")}`,
				`Pitch (cents): ${col(1).join(" ")}`,
				`Tone: ${col(2).join(" ")}`,
				`Noise: ${col(3).join(" ")}`,
				nz ? `Noise period: ${col(4).join(" ")}` : "",
				V.hw ? `Hardware envelope: shape ${V.hw[0].toString(2).padStart(4, "0")}, period ${V.hw[1]}` : ""
			].filter(Boolean).join("\n");
		},
		note: "Space-separated sequences, one value per 10 ms, ready for a tracker's volume, pitch and noise macros."
	},
	regs: {
		label: "Register writes",
		render: (V) => {
			const f = V.f, mix = 63 & ~(f[2] ? 1 : 0) & ~(f[3] ? 8 : 0), L = [`; SSG instrument ${V.n} on channel A at the start of a note`, `$07 ${hx(mix)}   ; tone ${f[2] ? "on" : "off"}, noise ${f[3] ? "on" : "off"} for channel A`];
			if (f[3]) L.push(`$06 ${hx(f[4])}   ; noise period ${f[4]}`);
			if (V.hw) L.push(`$0B ${hx(V.hw[1] & 255)}   ; envelope period, fine`, `$0C ${hx(V.hw[1] >> 8)}   ; envelope period, coarse`, `$0D ${hx(V.hw[0])}   ; envelope shape`, `$08 $10   ; level follows the envelope`);
			else L.push(`$08 ${hx(f[0] & 15)}   ; level ${f[0]}`, `; then every 10 ms write $08 with the next level from Frames`);
			return L.join("\n");
		},
		note: "The writes for the first frame; the Frames list has every step after it."
	}
};
var ADPCM_FORMATS = {
	setup: {
		label: "Setup writes",
		render: (V) => {
			const sh = V.ram === 0 ? 2 : 5, su = V.start >> sh, eu = (V.end + 1 >> sh) - 1;
			return [
				`; ADPCM sample ${V.n} · plays from external memory at its address in the song (A1 = 1)`,
				`$00 $01   ; reset`,
				`$01 ${hx(192 | V.ram)}   ; L and R on, memory type as in the song`,
				`$02 ${hx(su & 255)}   ; start address L`,
				`$03 ${hx(su >> 8)}   ; start address H`,
				`$04 ${hx(eu & 255)}   ; stop address L`,
				`$05 ${hx(eu >> 8)}   ; stop address H`,
				`$09 ${hx(V.dn & 255)}   ; DELTA-N L`,
				`$0A ${hx(V.dn >> 8)}   ; DELTA-N H  (${(V.rate / 1e3).toFixed(2)} kHz)`,
				`$0B ${hx(V.lvl)}   ; level`,
				`$00 ${hx(160 | (V.rep ? 16 : 0))}   ; start${V.rep ? ", repeat" : ""}`
			].join("\n");
		},
		note: "The manual's \"play from memory\" writes with this sample's addresses, rate and level."
	},
	hex: {
		label: "ADPCM bytes",
		render: (V) => {
			const L = [`; ADPCM sample ${V.n} · ${V.data.length} bytes from $${V.start.toString(16).toUpperCase()} · 4-bit ADPCM, high nibble first`];
			for (let i = 0; i < V.data.length; i += 32) L.push(Array.from(V.data.subarray(i, i + 32), hex2).join(" "));
			return L.join("\n");
		},
		note: "Raw 4-bit ADPCM data as the chip stores it, 32 bytes per line."
	}
};
/** Every text format, by sound kind. */
var TEXT_FORMATS = {
	fm: FM_FORMATS,
	ssg: SSG_FORMATS,
	adp: ADPCM_FORMATS
};
// src/export.ts
var CRC_TABLE = (/* @__PURE__ */ new Uint32Array(256)).map((_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1;
	return c >>> 0;
});
function crc32(u) {
	let c = -1;
	for (let i = 0; i < u.length; i++) c = CRC_TABLE[(c ^ u[i]) & 255] ^ c >>> 8;
	return ~c >>> 0;
}
/** Builds an uncompressed (stored) ZIP archive. */
function zipBytes(files) {
	const enc = new TextEncoder(), parts = [], cent = [];
	let off = 0;
	for (const f of files) {
		const nm = enc.encode(f.name), d = f.data, crc = crc32(d), h = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(30)), c = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(46));
		h.setUint32(0, 67324752, true);
		h.setUint16(4, 20, true);
		h.setUint16(12, 33, true);
		h.setUint32(14, crc, true);
		h.setUint32(18, d.length, true);
		h.setUint32(22, d.length, true);
		h.setUint16(26, nm.length, true);
		c.setUint32(0, 33639248, true);
		c.setUint16(4, 20, true);
		c.setUint16(6, 20, true);
		c.setUint16(14, 33, true);
		c.setUint32(16, crc, true);
		c.setUint32(20, d.length, true);
		c.setUint32(24, d.length, true);
		c.setUint16(28, nm.length, true);
		c.setUint32(42, off, true);
		parts.push(new Uint8Array(h.buffer), nm, d);
		cent.push(new Uint8Array(c.buffer), nm);
		off += 30 + nm.length + d.length;
	}
	const cs = cent.reduce((a, b) => a + b.length, 0), e = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(22));
	e.setUint32(0, 0x6054b50, true);
	e.setUint16(8, files.length, true);
	e.setUint16(10, files.length, true);
	e.setUint32(12, cs, true);
	e.setUint32(16, off, true);
	const all = [
		...parts,
		...cent,
		new Uint8Array(e.buffer)
	], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
	let p = 0;
	for (const b of all) {
		out.set(b, p);
		p += b.length;
	}
	return out;
}
/** Encodes mono floats (−1…1) as a 16-bit PCM WAV file. */
function wavBytes(p, rate) {
	const n = p.length, b = new ArrayBuffer(44 + n * 2), v = new DataView(b), sr = Math.max(1, Math.round(rate)), w = (o, s) => {
		for (let i = 0; i < 4; i++) v.setUint8(o + i, s.charCodeAt(i));
	};
	w(0, "RIFF");
	v.setUint32(4, 36 + n * 2, true);
	w(8, "WAVE");
	w(12, "fmt ");
	v.setUint32(16, 16, true);
	v.setUint16(20, 1, true);
	v.setUint16(22, 1, true);
	v.setUint32(24, sr, true);
	v.setUint32(28, sr * 2, true);
	v.setUint16(32, 2, true);
	v.setUint16(34, 16, true);
	w(36, "data");
	v.setUint32(40, n * 2, true);
	for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(p[i] * 32767))), true);
	return new Uint8Array(b);
}
var pcmCache = /* @__PURE__ */ new WeakMap();
/** The sample decoded to floats (cached). */
function samplePCM(V) {
	let p = pcmCache.get(V);
	if (!p) pcmCache.set(V, p = decodeADPCM(V.data));
	return p;
}
/** WAV, raw ADPCM and setup-writes text for one sample, named `adpcm_NN.*`. */
function adpcmSampleFiles(V) {
	const nn = String(V.n).padStart(2, "0");
	return [
		{
			name: `adpcm_${nn}.wav`,
			data: wavBytes(samplePCM(V), V.rate)
		},
		{
			name: `adpcm_${nn}.adpcm`,
			data: V.data
		},
		{
			name: `adpcm_${nn}.txt`,
			data: new TextEncoder().encode(ADPCM_FORMATS.setup.render(V) + "\n")
		}
	];
}
// src/furnace.ts
/**
* Furnace instrument files (.fui, "FINS" format; papers/newIns.md in the Furnace download).
* Version 201 = Furnace 0.6.3: from 193 the AY waveform macro is a bit mask, from 224 the FM
* block has one more byte.
*/
var FORMAT_VERSION = 201;
var INS_FM_OPN = 1;
var INS_AY = 6;
var INS_ADPCM_A = 37;
var INS_ADPCM_B = 38;
var DEPTH_ADPCM_B = 6;
var CHIP_YM2608 = 142;
/** The same chip with FM3 split into a channel per operator. */
var CHIP_YM2608_EXT = 183;
/** YM2203 (OPN): FM1–3 and the SSG, and the same with FM3 split. */
var CHIP_YM2203 = 141;
var CHIP_YM2203_EXT = 182;
/** Macro codes of the MA feature. */
var MACRO = {
	vol: 0,
	arp: 1,
	duty: 2,
	wave: 3,
	pitch: 4,
	ex2: 6,
	ex3: 7,
	phaseReset: 14,
	ex5: 16
};
/** Chip DT (0–7) → Furnace's detune scale, where 3 is none. */
var DETUNE = [
	3,
	4,
	5,
	6,
	7,
	2,
	1,
	0
];
var u16 = (n) => [n & 255, n >> 8 & 255];
var u32$1 = (n) => [...u16(n), ...u16(n >> 16)];
var f32 = (n) => [...new Uint8Array(new Float32Array([n]).buffer)];
var ascii = (s) => [...new TextEncoder().encode(s)];
var str = (s) => [...ascii(s.replaceAll("\0", "")), 0];
var zeros = (n) => new Array(n).fill(0);
var feature = (code, data) => [
	code.charCodeAt(0),
	code.charCodeAt(1),
	...u16(data.length),
	...data
];
var nameFeature = (name) => feature("NA", str(name));
var instrument = (type, features) => Uint8Array.from([
	...ascii("FINS"),
	...u16(FORMAT_VERSION),
	...u16(type),
	...features.flat(),
	...feature("EN", [])
]);
/** One sequence macro as 32-bit values. A macro holds its last value, so repeats at the end are cut. */
function macro(code, values) {
	let n = Math.min(values.length, 255);
	while (n > 1 && values[n - 1] === values[n - 2]) n--;
	const data = values.slice(0, n).flatMap(u32$1);
	return [
		code,
		n,
		255,
		255,
		0,
		193,
		0,
		1,
		...data
	];
}
var macroFeature = (macros) => feature("MA", [
	...u16(8),
	...macros.flat(),
	255
]);
/** An FM voice as a Furnace "FM (OPN)" instrument. */
function furnaceFM(V, { name = `FM ${V.n}`, lfoMacro = true } = {}) {
	const lfo = !!(V.lfo & 8), reg = new Map(fmVoiceRegisters(V)), data = [
		244,
		V.alg << 4 | V.fb,
		lfo ? V.ams << 3 | V.pms : 0,
		0
	];
	for (const slot of [
		0,
		4,
		8,
		12
	]) {
		const r = (base) => reg.get(base + slot);
		data.push(DETUNE[r(48) >> 4 & 7] << 4 | r(48) & 15, r(64), r(80), r(96), 64 | r(112), r(128), r(144), 0);
	}
	const features = [nameFeature(name), feature("FM", data)];
	if (lfoMacro && lfo && (V.pms || V.ams)) features.push(macroFeature([macro(MACRO.ex3, [V.lfo & 7])]));
	return instrument(INS_FM_OPN, features);
}
/** An SSG instrument as a Furnace "AY-3-8910" instrument, its movement written as macros. */
function furnaceSSG(V, { name = `SSG ${V.n}`, hz = 60 } = {}) {
	if (!(hz > 0)) throw new RangeError(`tick rate must be positive, got ${hz}`);
	const k = V.f.length / 5, ticks = Math.min(255, Math.max(1, Math.ceil(k * SSG_FRAME * hz - 1e-9))), vol = [], arp = [], pitch = [], wave = [], duty = [];
	let noise = V.f[Array.from({ length: k }, (_, i) => i).find((i) => V.f[i * 5 + 3]) * 5 + 4];
	const hasNoise = noise !== void 0;
	for (let i = 0; i < ticks; i++) {
		const o = Math.min(k - 1, Math.floor(i / hz / SSG_FRAME + 1e-9)) * 5, [level, cents, tone, noiseOn, period] = V.f.slice(o, o + 5), semi = Math.max(-120, Math.min(120, Math.round(cents / 100)));
		if (noiseOn) noise = period;
		vol.push(Math.min(15, level));
		arp.push(semi);
		pitch.push(Math.round((cents - semi * 100) * 128 / 100));
		wave.push((tone ? 1 : 0) | (noiseOn ? 2 : 0) | (level === 16 ? 4 : 0));
		duty.push(31 - noise);
	}
	const last = vol[ticks - 1];
	if (last <= 3 && last < Math.max(...vol)) {
		if (vol.length < 255) vol.push(0);
		else vol[vol.length - 1] = 0;
	}
	const macros = [macro(MACRO.vol, vol), macro(MACRO.wave, wave)];
	if (arp.some(Boolean)) macros.push(macro(MACRO.arp, arp));
	if (pitch.some(Boolean)) macros.push(macro(MACRO.pitch, pitch));
	if (hasNoise) macros.push(macro(MACRO.duty, duty));
	if (V.hw) macros.push(macro(MACRO.phaseReset, [1]), macro(MACRO.ex2, [V.hw[0]]), macro(MACRO.ex5, [V.hw[1]]));
	return instrument(INS_AY, [nameFeature(name), macroFeature(macros)]);
}
/** The level heard goes in the name: it is the note volume to type in the pattern. */
var adpcmName = (V) => `ADPCM ${V.n} v${V.lvl.toString(16).toUpperCase().padStart(2, "0")}`;
/** A block with its size after the four-letter ID. */
var block = (id, data) => [
	...ascii(id),
	...u32$1(data.length),
	...data
];
/** The sample as the chip stores it; C-4 plays it at its original speed. */
function sampleBlock(V, name) {
	const length = V.data.length * 2, rate = Math.round(V.rate);
	return block("SMP2", [
		...str(name),
		...u32$1(length),
		...u32$1(rate),
		...u32$1(rate),
		DEPTH_ADPCM_B,
		...zeros(3),
		...u32$1(V.rep ? 0 : -1),
		...u32$1(V.rep ? length : -1),
		...new Array(16).fill(255),
		...V.data
	]);
}
var sampleFeature = (index) => feature("SM", [
	...u16(index),
	2,
	31
]);
/** An ADPCM sample as a Furnace "ADPCM-B" instrument with the sample inside. */
function furnaceADPCM(V, { name = adpcmName(V) } = {}) {
	const build = (offset) => instrument(INS_ADPCM_B, [
		nameFeature(name),
		sampleFeature(0),
		feature("SL", [
			1,
			0,
			...u32$1(offset)
		])
	]);
	const offset = build(0).length;
	return Uint8Array.from([...build(offset), ...sampleBlock(V, name)]);
}
/** `fm_NN.fui`, `ssg_NN.fui` and `adpcm_NN.fui` for every sound given. */
function furnaceFiles({ fm = [], ssg = [], adp = [] }, { hz } = {}) {
	const nn = (n) => String(n).padStart(2, "0");
	return [
		...fm.map((V) => ({
			name: `fm_${nn(V.n)}.fui`,
			data: furnaceFM(V)
		})),
		...ssg.map((V) => ({
			name: `ssg_${nn(V.n)}.fui`,
			data: furnaceSSG(V, { hz })
		})),
		...adp.map((V) => ({
			name: `adpcm_${nn(V.n)}.fui`,
			data: furnaceADPCM(V)
		}))
	];
}
/** A YM2608 or YM2203 Furnace module (.fur, uncompressed). */
function moduleBytes(m) {
	const ins = m.instruments.map((b) => block("INS2", [...b.subarray(4)])), samples = m.adp.map((V) => sampleBlock({
		...V,
		rate: V.rate * 8363 / 8372
	}, adpcmName(V))), patterns = m.patterns.map((q) => block("PATN", [
		0,
		q.channel,
		...u16(q.index),
		...str(""),
		...q.data
	])), opn = m.chip === "opn", groups = [
		[block("FLAG", str(opn ? "clockSel=4\n" : "clockSel=1\n"))],
		[
			0,
			1,
			2
		].map(() => block("ADIR", u32$1(0))),
		ins,
		samples,
		patterns
	];
	const HEADER = 32, channels = m.orders.length;
	const info = ([flagAt, dirAt, insAt, sampleAt, patternAt]) => block("INFO", [
		...[
			0,
			m.speed,
			m.speed,
			1
		],
		...f32(m.hz),
		...u16(m.patternLength),
		...u16(m.orders[0].length),
		...m.highlight,
		...u16(ins.length),
		...u16(0),
		...u16(samples.length),
		...u32$1(patterns.length),
		opn ? channels === 6 ? CHIP_YM2203 : CHIP_YM2203_EXT : channels === 16 ? CHIP_YM2608 : CHIP_YM2608_EXT,
		...zeros(31),
		...new Array(32).fill(64),
		...zeros(32),
		...flagAt.flatMap(u32$1),
		...zeros(124),
		...str(m.name),
		...str(m.author ?? ""),
		...f32(440),
		...[
			0,
			2,
			2,
			1,
			0,
			0,
			0,
			0,
			1,
			1,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			0,
			1,
			1
		],
		...insAt.flatMap(u32$1),
		...sampleAt.flatMap(u32$1),
		...patternAt.flatMap(u32$1),
		...m.orders.flat(),
		...m.effectColumns,
		...new Array(channels).fill(1),
		...zeros(channels),
		...zeros(channels * 2),
		...str(""),
		...f32(1),
		...[
			0,
			0,
			0,
			0,
			0,
			1,
			1,
			0,
			0,
			1,
			0,
			0,
			1,
			4,
			0,
			0,
			1,
			1,
			0,
			0,
			0,
			0,
			2,
			0,
			1,
			0,
			0,
			0
		],
		...u16(150),
		...u16(150),
		...zeros(6),
		...zeros(6),
		...f32(1),
		...f32(0),
		...f32(0),
		...u32$1(0),
		1,
		...zeros(8),
		1,
		...new Array(16).fill(m.speed),
		0,
		...dirAt.flatMap(u32$1)
	]);
	let at = HEADER + info(groups.map((g) => zeros(g.length))).length;
	const offsets = groups.map((g) => g.map((b) => {
		const o = at;
		at += b.length;
		return o;
	}));
	return Uint8Array.from([
		...[
			...ascii("-Furnace module-"),
			...u16(FORMAT_VERSION),
			...u16(0),
			...u32$1(HEADER),
			...zeros(8)
		],
		...info(offsets),
		...groups.flat(2)
	]);
}
/** ADPCM-B instruments pointing at the module's samples, in order. */
var moduleSampleInstruments = (adp) => adp.map((V, i) => instrument(INS_ADPCM_B, [nameFeature(adpcmName(V)), sampleFeature(i)]));
/** An instrument for the rhythm channels, which need no data. */
var rhythmInstrument = () => instrument(INS_ADPCM_A, [nameFeature("Rhythm")]);
function ssgMacroInstrument(name, m) {
	if (!m) return instrument(INS_AY, [nameFeature(name)]);
	const macros = [macro(MACRO.vol, m.vol), macro(MACRO.wave, m.wave)];
	if (m.arp.some(Boolean)) macros.push(macro(MACRO.arp, m.arp));
	if (m.noise.length) macros.push(macro(MACRO.duty, m.noise.map((n) => 31 - n)));
	if (m.restart) macros.push(macro(MACRO.phaseReset, [1]));
	return instrument(INS_AY, [nameFeature(name), macroFeature(macros)]);
}
// src/furnace-song.ts
var MAX_ROWS = 65536;
var MAX_EFFECTS = 8;
var OFF = 180;
/** Furnace's clock for this module, set with the chip flag `clockSel`. */
var SSG_CLOCK = 1996800;
/** Registers where writing the same value again still does something: key on, envelope shape, rhythm keys, ADPCM control. */
var RETRIGGER = /* @__PURE__ */ new Set([
	40,
	13,
	16,
	256,
	272
]);
/**
* Rows of `tl` in which the log changes the sound. Writes to the timer registers ($24–$27) and
* writes that repeat a register's value do not count: a driver re-arms its timer, and often
* rewrites what it has, on every tick, while the music moves on every few ticks only.
*/
function soundingRows(song, tl) {
	const { times: T, cmds: C } = song, { times, early } = tl, last = (/* @__PURE__ */ new Int16Array(512)).fill(-1), rows = /* @__PURE__ */ new Set();
	let r = 0;
	for (let i = 0; i < T.length; i++) {
		const c = C[i], k = c >> 8 & 511, v = c & 255;
		while (r + 1 < times.length && T[i] >= times[r + 1] - early) r++;
		const same = last[k] === v && !RETRIGGER.has(k);
		last[k] = v;
		if (i === song.loopIdx) rows.add(r);
		if (same || k >= 36 && k <= 39 || T[i] < .1) continue;
		rows.add(r);
	}
	return rows;
}
/**
* Drops the rows between the steps of the music: when the sound only changes on every k-th row,
* one row becomes k ticks. The timeline is returned as it is when the music uses single rows.
*/
function coarsen(song, tl) {
	const rows = soundingRows(song, tl);
	if (rows.size < 32) return tl;
	for (let k = 16; k >= 2; k--) {
		const at = new Array(k).fill(0);
		for (const r of rows) at[r % k]++;
		const phase = at.indexOf(Math.max(...at));
		if (at[phase] < rows.size) continue;
		const times = tl.times.filter((_, r) => r % k === phase);
		if (phase) times.unshift(0);
		return {
			times,
			hz: tl.hz === null ? null : tl.hz / k,
			early: tl.early
		};
	}
	return tl;
}
/**
* Period and phase of the driver's tick, from the starts of the bursts of writes; null when the
* bursts are not on an even grid. A driver with a steady tick that the tempo analysis does not
* catch (its tick is offset from the start of the log, or most ticks are silent) then still gets
* rows of one length, where a tick rate effect on every other row would make the pattern scroll
* in jerks.
*/
function steadyTick(starts) {
	if (starts.length < 32) return null;
	const gaps = starts.slice(1).map((t, i) => t - starts[i]).sort((a, b) => a - b);
	const base = gaps[Math.floor(gaps.length * .02)];
	for (let m = 1; m <= 4; m++) {
		const guess = base / m;
		if (guess < .004) break;
		const n = [0];
		for (let i = 1; i < starts.length; i++) n.push(n[i - 1] + Math.max(1, Math.round((starts[i] - starts[i - 1]) / guess)));
		const N = starts.length, mn = n.reduce((a, b) => a + b, 0) / N, mt = starts.reduce((a, b) => a + b, 0) / N;
		let sxy = 0, sxx = 0;
		for (let i = 0; i < N; i++) {
			sxy += (n[i] - mn) * (starts[i] - mt);
			sxx += (n[i] - mn) ** 2;
		}
		const P = sxy / sxx, at0 = mt - P * mn, tol = Math.min(.0015, P * .15);
		let fit = 0;
		for (let i = 0; i < N; i++) if (Math.abs(starts[i] - at0 - n[i] * P) < tol) fit++;
		if (fit >= N * .98) return {
			P,
			t0: (at0 % P + P) % P
		};
	}
	return null;
}
function timeline(song) {
	const { times: T, dur, q } = song;
	const even = (P, t0 = 0) => {
		P *= Math.ceil((dur - t0) / P / 65535);
		const n = Math.max(1, Math.ceil((dur - t0) / P - 1e-6));
		return {
			times: Array.from({ length: n }, (_, k) => t0 + k * P),
			hz: 1 / P,
			early: Math.min(.003, P * .3)
		};
	};
	if (q >= .005) return even(q);
	const tempo = analyseTempo(song);
	if (tempo?.unit === "tick" && tempo.segs.length === 1 && tempo.segs[0].P >= .004) return even(tempo.segs[0].P);
	const starts = [];
	for (const t of T) if (!starts.length || t - starts[starts.length - 1] > .004) starts.push(t);
	const tick = steadyTick(starts);
	if (tick) {
		const tl = even(tick.P, tick.t0);
		if (tick.t0 > tl.early) tl.times.unshift(0);
		else tl.times[0] = 0;
		return tl;
	}
	const gaps = starts.slice(1).map((t, i) => t - starts[i]);
	const usual = (i) => {
		const w = gaps.slice(Math.max(0, i - 24), i + 25).sort((a, b) => a - b);
		return w[w.length >> 1] ?? 1 / 60;
	};
	const times = [];
	const fill = (from, to, P) => {
		const n = Math.max(1, Math.round((to - from) / P));
		for (let k = 0; k < n; k++) times.push(from + (to - from) * k / n);
	};
	if (starts[0] > .004) fill(0, starts[0], usual(0));
	gaps.forEach((g, i) => fill(starts[i], starts[i + 1], g > usual(i) * 1.5 ? usual(i) : g));
	const last = starts[starts.length - 1] ?? 0;
	fill(last, Math.max(dur, last + .01), usual(gaps.length));
	if (times.length > MAX_ROWS) return even(dur / 65535);
	times[0] = 0;
	return {
		times,
		hz: null,
		early: 1e-6
	};
}
/** Whole tick rates (all C0xx can set) that keep every row within about 4 ms of its time. */
function tickRates(times, dur) {
	const AHEAD = 8, RATE = 44100;
	const start = (k) => times[k] ?? Math.max(dur, times[times.length - 1] + .001);
	const out = [];
	let at = 0, hz = 0, rest = 0;
	for (let k = 0; k < times.length; k++) {
		let samples = hz ? Math.floor(RATE / hz) : 0;
		if (!hz || Math.abs(at + samples / RATE - start(k + 1)) > .004) {
			const n = Math.min(AHEAD, times.length - k), aim = (m) => Math.max(1, Math.min(1023, Math.round(m / Math.max(.001, start(k + m) - at))));
			hz = aim(n);
			if (Math.abs(at + 1 / hz - start(k + 1)) > .004) hz = aim(1);
			samples = Math.floor(RATE / hz);
			rest = 0;
		} else {
			rest += RATE % hz;
			if (rest >= hz) {
				rest -= hz;
				samples++;
			}
		}
		out.push(hz);
		at += samples / RATE;
	}
	return out;
}
var opFx = (code, k, v) => [code, k + 1 << 4 | v];
/** Effect for one operator parameter; `k` is 0-3 for S1-S4. */
var OP_EFFECTS = [
	["rr", (k, v) => opFx(82, k, v)],
	["ar", (k, v) => [26 + k, v]],
	["dr", (k, v) => [87 + k, v]],
	["sr", (k, v) => [92 + k, v]],
	["sl", (k, v) => opFx(81, k, v)],
	["ml", (k, v) => opFx(22, k, v)],
	["dt", (k, v) => opFx(83, k, DETUNE[v])],
	["ks", (k, v) => opFx(84, k, v)],
	["am", (k, v) => opFx(80, k, v)],
	["ssg", (k, v) => opFx(85, k, v ^ 8)]
];
var voiceOf = (V) => {
	const lfo = V.lfo & 8;
	return {
		ops: V.ops.map((o) => ({ ...o })),
		alg: V.alg,
		fb: V.fb,
		ams: lfo ? V.ams : 0,
		pms: lfo ? V.pms : 0
	};
};
/** Volume and operator levels that give the carrier and modulator TLs in `want`. */
function solveLevels(v, vol, want) {
	const car = CARRIERS[v.alg], out = (k, x) => car.includes(k) ? Math.min(127, v.ops[k].tl + 127 - x) : v.ops[k].tl;
	const fits = (x) => car.every((k) => out(k, x) === want[k]);
	if (!fits(vol)) {
		const heard = car.filter((k) => want[k] < 127);
		vol = heard.length ? 127 - want[heard[0]] + v.ops[heard[0]].tl : 0;
		if (vol > 127 || vol < 0 || !fits(vol)) vol = 127;
	}
	const changes = (x) => want.flatMap((w, k) => out(k, x) === w ? [] : [[k, car.includes(k) ? w - (127 - x) : w]]);
	let tl = changes(vol);
	if (tl.length && (v.alg === 4 || tl.some(([, x]) => x < 0))) tl = changes(vol = 127);
	return {
		vol,
		tl
	};
}
/** Gives each note an instrument whose macros reproduce it; longer and louder notes go first. */
function groupSegments(segs) {
	const out = [];
	for (const s of [...segs].sort((a, b) => b.peak - a.peak || b.level.length - a.level.length)) {
		const lift = 15 - s.peak, fits = (d) => {
			if (d.restart !== s.restart) return false;
			for (let i = Math.min(d.vol.length, s.level.length) - 1; i >= 0; i--) if (d.mode[i] !== s.mode[i] || s.level[i] < 16 && Math.max(0, d.vol[i] - lift) !== s.level[i] || s.mode[i] & 1 && d.arp[i] !== s.arp[i] || s.mode[i] & 2 && d.noise[i] !== s.noise[i]) return false;
			return true;
		};
		let d = out.find(fits);
		if (!d) {
			d = {
				vol: [],
				mode: [],
				arp: [],
				noise: [],
				restart: s.restart,
				uses: 0,
				first: s.row,
				index: -1
			};
			out.push(d);
		}
		for (let i = d.vol.length; i < s.level.length; i++) {
			d.vol.push(Math.min(15, s.level[i] + lift));
			d.mode.push(s.mode[i]);
			d.arp.push(s.arp[i]);
			d.noise.push(s.noise[i]);
		}
		d.uses++;
		d.first = Math.min(d.first, s.row);
		s.ins = d;
	}
	return out;
}
/** Packs rows `from` to `to` of a channel (see "pattern" in Furnace's papers/format.md). */
function packPattern(cells, from, to) {
	const out = [];
	let skip = 0;
	const flush = () => {
		while (skip > 1) {
			const n = Math.min(128, skip);
			out.push(128 | n - 2);
			skip -= n;
		}
		if (skip) out.push(0);
		skip = 0;
	};
	for (let r = from; r < to; r++) {
		const c = cells[r];
		if (!c) {
			skip++;
			continue;
		}
		flush();
		const { note, ins, vol, fx } = c, pairs = (n) => (1 << 2 * Math.max(0, Math.min(4, n))) - 1;
		out.push((note !== void 0 ? 1 : 0) | (ins !== void 0 ? 2 : 0) | (vol !== void 0 ? 4 : 0) | (fx.length === 1 ? 24 : fx.length ? 32 : 0) | (fx.length > 4 ? 64 : 0));
		if (fx.length > 1) out.push(pairs(fx.length));
		if (fx.length > 4) out.push(pairs(fx.length - 4));
		if (note !== void 0) out.push(note);
		if (ins !== void 0) out.push(ins);
		if (vol !== void 0) out.push(vol);
		for (const [code, v] of fx) out.push(code, v);
	}
	out.push(255);
	return out;
}
/** Pattern length in whole bars when beats fall on a steady number of rows. */
function layout(times, grid) {
	const plain = {
		lead: 0,
		length: 256,
		highlight: [4, 16]
	};
	if (!grid || grid.bpm === null) return plain;
	const rowAt = (t) => {
		let lo = 0, hi = times.length - 1;
		while (lo < hi) {
			const m = lo + hi >> 1;
			if (times[m] < t) lo = m + 1;
			else hi = m;
		}
		return lo && t - times[lo - 1] < times[lo] - t ? lo - 1 : lo;
	}, beats = grid.beatTimes.filter((t) => t >= 0 && t <= times[times.length - 1]).map(rowAt), steps = beats.slice(1).map((r, i) => r - beats[i]), beat = [...steps].sort((a, b) => a - b)[steps.length >> 1];
	if (!beat || beat > 255) return plain;
	const bar = beat * grid.beatsPerBar, highlight = [beat, Math.min(255, bar)];
	if (bar > 256 || steps.filter((s) => s === beat).length < steps.length * .8) return {
		...plain,
		highlight
	};
	const length = Math.floor(256 / bar) * bar;
	const firstBar = grid.beatTimes.findIndex((t, i) => i % grid.beatsPerBar === 0 && t >= -.003);
	const lead = firstBar < 0 ? 0 : rowAt(Math.max(0, grid.beatTimes[firstBar])) % length;
	return Math.ceil((times.length - lead) / length) + 1 > 256 ? {
		...plain,
		highlight
	} : {
		lead,
		length,
		highlight
	};
}
/** Whether FM3 ever sounds in the mode where each operator has its own pitch. */
function usesFM3Operators(song) {
	let special = false;
	return song.cmds.some((c) => {
		if (c >> 8 === 39) special = !!(c & 192);
		return special && c >> 8 === 40 && (c & 7) === 2 && !!(c & 240);
	});
}
/** The whole song as a YM2608 or YM2203 Furnace module (.fur): notes, volumes and register effects. */
function furnaceSong(song, opts = {}) {
	const fm = opts.fm ?? scanFM(song), adp = opts.adp ?? scanADPCM(song), { times, hz, early } = opts.rows === "ticks" ? timeline(song) : coarsen(song, timeline(song)), N = times.length, { times: T, cmds: C } = song, warnings = /* @__PURE__ */ new Set();
	const split = usesFM3Operators(song), extra = split ? 3 : 0, fmColumn = (ch) => ch > 2 ? ch + extra : ch, SSG_CH = 6 + extra, RHYTHM_CH = 9 + extra, ADPCM_CH = 15 + extra;
	const cells = Array.from({ length: 16 + extra }, () => new Array(N));
	const cell = (ch, r) => cells[ch][r] ??= { fx: [] };
	let dropped = 0;
	/** Adds an effect if a column is free; what does not fit stays different and is tried on the next row. */
	const effect = (ch, r, [code, v]) => {
		const c = cell(ch, r);
		if (c.fx.length >= MAX_EFFECTS) {
			dropped++;
			return false;
		}
		c.fx.push([code, v & 255]);
		return true;
	};
	const usesRhythm = C.some((c) => c >> 8 === 16 && !(c & 128) && c & 63), fmCount = Math.min(fm.voices.length, 256 - adp.length - 2 - 16), ssgBudget = 254 - adp.length - fmCount, fmIndex = new Map(fm.voices.slice(0, fmCount).map((V, i) => [V, i]));
	if (fmCount < fm.voices.length) warnings.add(`${fm.voices.length - fmCount} FM voices did not fit in 256 instruments`);
	/** Instrument numbers after the SSG ones are only known at the end. */
	const later = [];
	let adpBase = 0, rhythmIns = 0, plainIns = 0;
	const R = /* @__PURE__ */ new Uint8Array(512);
	for (let c = 0; c < 3; c++) R[180 + c] = R[436 + c] = 192;
	const loopIdx = song.loopIdx ?? -1;
	let loopRow = -1;
	const fmRate = song.clock / (72 * song.pd), ssgClk = song.clock * 2 / (4 * song.pd), midi = (f) => 69 + 12 * Math.log2(f / 440), noteOf = (p) => Math.max(0, Math.min(179, Math.round(p) + 48)), offset = (p, note) => Math.round((p - (note - 48)) * 128);
	const fmSim = Array.from({ length: 6 }, () => ({
		voice: null,
		ins: -1,
		vol: 127,
		pan: 3,
		pitch: 0,
		note: NaN,
		legato: 0,
		mask: 15,
		on: false,
		pendingOff: false,
		key: 0,
		next: 0
	}));
	/** FM3 operators S1-S4 on the extended chip. The voice, pan and LFO depth are shared. */
	const opSim = Array.from({ length: 4 }, () => ({
		ins: -1,
		vol: 127,
		pitch: 0,
		note: NaN,
		legato: 0,
		on: false,
		pendingOff: false
	}));
	let lfo = 8;
	const rhythmSim = Array.from({ length: 6 }, () => ({
		vol: NaN,
		pan: 3,
		on: false
	}));
	let rhythmLevel = 63;
	const adpSim = {
		vol: NaN,
		pan: 3,
		pitch: 0,
		note: NaN,
		legato: 0,
		on: false,
		end: 0,
		pendingOff: false,
		base: 0
	};
	const adpAt = /* @__PURE__ */ new Map();
	for (const V of adp) for (const n of V.notes) adpAt.set(n.t, V);
	const ssgRows = [
		[],
		[],
		[]
	], noiseRow = new Uint8Array(N), envShape = new Uint8Array(N), envPeriod = new Uint16Array(N), envWrite = new Uint8Array(N);
	let notes = 0;
	/** Pitch movement within a note: E5xx up to a semitone away, else a legato note. */
	const bend = (ch, r, s, p) => {
		const d = offset(p, s.note);
		if (d >= -128 && d <= 127) {
			if (d !== s.pitch && effect(ch, r, [229, d + 128])) s.pitch = d;
			return;
		}
		if (s.legato !== 1 && !effect(ch, r, [234, 1])) return;
		s.legato = 1;
		s.note = cell(ch, r).note = noteOf(p);
		const e = offset(p, s.note);
		if (e !== s.pitch && effect(ch, r, [229, e + 128])) s.pitch = e;
	};
	const fmPitch = (a) => {
		const hi = R[a + 4], fnum = R[a] | (hi & 7) << 8;
		return fnum ? midi(fnum * fmRate * 2 ** ((hi >> 3 & 7) - 1) / 1048576) : null;
	};
	/** Operators S1-S4 of the FM channel whose registers start at `at`. */
	const readOps = (at) => SLOT_OFFSETS.map((o) => {
		const g = (x) => R[x + o + at];
		return {
			tl: g(64) & 127,
			ml: g(48) & 15,
			dt: g(48) >> 4 & 7,
			ar: g(80) & 31,
			ks: g(80) >> 6,
			dr: g(96) & 31,
			am: g(96) >> 7,
			sr: g(112) & 31,
			sl: g(128) >> 4,
			rr: g(128) & 15,
			ssg: g(144) & 15
		};
	});
	/** One row of FM3 as four operator channels. Volume moves every operator here, not only carriers. */
	const splitFM3 = (r, struck, looped, until, lfoNow) => {
		const s = fmSim[2], special = R[39] & 192, now = readOps(2), lr = R[182], pan = lr >> 6, alg = R[178] & 7, fb = R[178] >> 3 & 7;
		let V;
		if (struck) {
			const keys = fm.chanKeys[2];
			while (s.next + 1 < keys.length && keys[s.next + 1][0] < until) s.next++;
			V = keys[s.next]?.[1];
		}
		const n = V && fmIndex.get(V);
		for (let k = 0; k < 4; k++) {
			const o = opSim[k], ch = 2 + k, down = !!(s.key >> k & 1), p = fmPitch(special && k < 3 ? [
				169,
				170,
				168
			][k] : 162);
			const strike = !!(struck >> k & 1) && (n !== void 0 || o.ins >= 0);
			if (strike) {
				if (V && n !== void 0 && n !== o.ins) {
					const v = voiceOf(V);
					if (s.voice) Object.assign(s.voice, {
						alg: v.alg,
						ams: v.ams,
						pms: v.pms,
						...k ? {} : { fb: v.fb }
					});
					else s.voice = v;
					s.voice.ops[k] = v.ops[k];
					o.ins = n;
				}
				const x = cell(ch, r);
				if (p !== null || Number.isNaN(o.note)) o.note = noteOf(p ?? 60);
				x.note = o.note;
				x.ins = o.ins;
				notes++;
				if (o.legato !== 0 && effect(ch, r, [234, 0])) o.legato = 0;
				o.on = true;
				o.pendingOff = !down;
			} else if (o.on && (!down || o.pendingOff)) {
				cell(ch, r).note = OFF;
				o.on = o.pendingOff = false;
			} else if (looped && !o.on) cell(ch, r).note = OFF;
			if (o.ins < 0) continue;
			if (p !== null && (o.on || Math.abs(offset(p, o.note)) <= 128)) bend(ch, r, o, p);
			const op = s.voice.ops[k], differs = OP_EFFECTS.filter(([key]) => now[k][key] !== op[key]);
			if (!o.on && differs.length > 2) continue;
			const want = pan ? now[k].tl : 127, vol = want >= op.tl ? 127 - (want - op.tl) : 127;
			if (vol !== o.vol || strike) o.vol = cell(ch, r).vol = vol;
			if (!(want >= op.tl) && effect(ch, r, [18 + k, want])) op.tl = want;
			for (const [key, make] of differs) if (effect(ch, r, make(k, now[k][key]))) op[key] = now[k][key];
		}
		const v = s.voice;
		if (!v || !opSim.some((o) => o.on)) return;
		const pms = lfoNow ? lr & 7 : 0, ams = lfoNow ? lr >> 4 & 3 : 0;
		if (pan && pan !== s.pan && effect(5, r, [8, (pan & 2 ? 240 : 0) | (pan & 1 ? 15 : 0)])) s.pan = pan;
		if (alg !== v.alg && effect(5, r, [97, alg])) v.alg = alg;
		if (fb !== v.fb && effect(5, r, [17, fb])) v.fb = fb;
		if (pms !== v.pms && effect(5, r, [98, pms])) v.pms = pms;
		if (ams !== v.ams && effect(5, r, [99, ams])) v.ams = ams;
	};
	let i = 0;
	for (let r = 0; r < N; r++) {
		const until = r + 1 < N ? times[r + 1] - early : 1e400, struck = /* @__PURE__ */ new Uint8Array(6), drums = /* @__PURE__ */ new Set();
		let dump = 0, sample = null, sampleStop = false;
		for (; i < T.length && T[i] < until; i++) {
			const c = C[i], a = c >> 8 & 511, v = c & 255;
			if (i === loopIdx) loopRow = r;
			R[a] = v;
			if (a === 40) {
				if ((v & 3) === 3 || v & 4 && song.kind !== "opna") continue;
				const ch = (v & 3) + (v & 4 ? 3 : 0), s = fmSim[ch], slots = v >> 4;
				if (ch === 2 && split) struck[ch] |= slots & ~s.key;
				else if (slots && !s.key) struck[ch] = 1;
				s.key = slots;
			} else if (a === 13) envWrite[r] = 1;
			else if (a === 16) {
				for (let d = 0; d < 6; d++) if (v >> d & 1) {
					if (v & 128) {
						dump |= 1 << d;
						drums.delete(d);
					} else drums.add(d);
				}
			} else if (a === 256) {
				const V = (v & 224) === 160 ? adpAt.get(T[i]) : void 0;
				if (V) {
					sample = V;
					sampleStop = false;
					adpSim.end = v & 16 ? 1e400 : T[i] + V.data.length * 2 / ((R[265] | R[266] << 8) / 65536 * fmRate);
				} else if (v & 1 || !(v & 128)) sampleStop = true;
			}
		}
		const looped = r === loopRow && r > 0;
		if (looped) {
			for (const s of [
				...fmSim,
				...opSim,
				adpSim
			]) Object.assign(s, {
				vol: NaN,
				pan: NaN,
				pitch: NaN,
				legato: NaN,
				note: NaN
			});
			for (const s of rhythmSim) Object.assign(s, {
				vol: NaN,
				pan: NaN
			});
			for (const s of fmSim) s.voice?.ops.forEach((o) => o.tl = NaN);
			lfo = rhythmLevel = NaN;
		}
		if ((R[39] & 192) === 128) warnings.add("CSM mode (FM3 keyed by Timer A) is not reproduced");
		const lfoNow = R[34] & 8 ? R[34] & 15 : 0;
		if (song.kind !== "psg") for (let ch = 0; ch < 6; ch++) {
			const s = fmSim[ch], b = ch >= 3 ? 256 : 0, cc = ch % 3, column = fmColumn(ch), p = fmPitch(b + 160 + cc);
			if (ch === 2 && split) {
				splitFM3(r, struck[ch], looped, until, lfoNow);
				continue;
			}
			let strike = !!struck[ch];
			if (strike) {
				const keys = fm.chanKeys[ch];
				while (s.next + 1 < keys.length && keys[s.next + 1][0] < until) s.next++;
				const V = keys[s.next]?.[1], n = V && fmIndex.get(V);
				if (V && n !== void 0) {
					if (n !== s.ins) {
						s.voice = voiceOf(V);
						s.mask = 15;
						s.ins = n;
					}
				} else strike = !!s.voice;
			}
			if (!s.voice) continue;
			const v = s.voice;
			if (strike) {
				const x = cell(column, r);
				if (p !== null || Number.isNaN(s.note)) s.note = noteOf(p ?? 60);
				x.note = s.note;
				x.ins = s.ins;
				notes++;
				if (s.legato !== 0 && effect(column, r, [234, 0])) s.legato = 0;
				s.on = true;
				s.pendingOff = !s.key;
			} else if (s.on && (!s.key || s.pendingOff)) {
				cell(column, r).note = OFF;
				s.on = s.pendingOff = false;
			} else if (looped && !s.on) cell(column, r).note = OFF;
			const pan = R[b + 180 + cc] >> 6, alg = R[b + 176 + cc] & 7, fb = R[b + 176 + cc] >> 3 & 7, now = readOps(b + cc);
			if (p !== null && (s.on || Math.abs(offset(p, s.note)) <= 128)) bend(column, r, s, p);
			const differs = OP_EFFECTS.reduce((n, [key]) => n + now.filter((o, k) => o[key] !== v.ops[k][key]).length, 0);
			if (!s.on && (differs > 3 || alg !== v.alg || fb !== v.fb)) continue;
			if (alg !== v.alg && effect(column, r, [97, alg])) v.alg = alg;
			const car = CARRIERS[v.alg], want = now.map((o, k) => !pan && car.includes(k) ? 127 : o.tl), levels = solveLevels(v, s.vol, want);
			if (levels.vol !== s.vol || strike) s.vol = cell(column, r).vol = levels.vol;
			for (const [k, tl] of levels.tl) if (effect(column, r, [18 + k, tl])) v.ops[k].tl = tl;
			if (pan && pan !== s.pan && effect(column, r, [8, (pan & 2 ? 240 : 0) | (pan & 1 ? 15 : 0)])) s.pan = pan;
			if (s.key && s.key !== s.mask && effect(column, r, [96, s.key])) s.mask = s.key;
			if (!s.on && !differs) continue;
			if (fb !== v.fb && effect(column, r, [17, fb])) v.fb = fb;
			for (const [key, make] of OP_EFFECTS) for (let k = 0; k < 4; k++) if (now[k][key] !== v.ops[k][key] && effect(column, r, make(k, now[k][key]))) v.ops[k][key] = now[k][key];
			const lr = R[b + 180 + cc], pms = lfoNow ? lr & 7 : 0, ams = lfoNow ? lr >> 4 & 3 : 0;
			if (pms !== v.pms && effect(column, r, [98, pms])) v.pms = pms;
			if (ams !== v.ams && effect(column, r, [99, ams])) v.ams = ams;
		}
		if (lfoNow !== lfo && effect(0, r, [16, lfoNow ? 16 | lfoNow & 7 : 0])) lfo = lfoNow;
		for (let c = 0; c < 3; c++) {
			const L = R[8 + c], mode = (R[7] >> c & 1 ? 0 : 1) | (R[7] >> c + 3 & 1 ? 0 : 2) | (L & 16 ? 4 : 0), tp = Math.max(1, R[c * 2] | (R[c * 2 + 1] & 15) << 8);
			ssgRows[c].push({
				on: !!(mode & 3) && !!(L & 16 || L & 15),
				level: L & 16 ? 16 : L & 15,
				mode,
				pitch: midi(ssgClk / (16 * tp))
			});
		}
		noiseRow[r] = Math.min(31, Math.round((R[6] & 31) * SSG_CLOCK / ssgClk));
		envShape[r] = R[13] & 15;
		envPeriod[r] = Math.min(65535, Math.round((R[11] | R[12] << 8) * SSG_CLOCK / ssgClk));
		if (usesRhythm) {
			for (let d = 0; d < 6; d++) {
				const s = rhythmSim[d], ch = RHYTHM_CH + d, reg = R[24 + d], pan = reg >> 6, vol = pan ? reg & 31 : 0;
				if (drums.has(d)) {
					const x = cell(ch, r);
					x.note = 108;
					x.vol = s.vol = vol;
					later.push(() => x.ins = rhythmIns);
					notes++;
					s.on = true;
				} else if (dump >> d & 1 && s.on) {
					cell(ch, r).note = OFF;
					s.on = false;
				} else if (vol !== s.vol && s.on) s.vol = cell(ch, r).vol = vol;
				if (pan && pan !== s.pan && s.on && effect(ch, r, [8, (pan & 2 ? 240 : 0) | (pan & 1 ? 15 : 0)])) s.pan = pan;
			}
			if ((R[17] & 63) !== rhythmLevel && effect(RHYTHM_CH, r, [31, R[17] & 63])) rhythmLevel = R[17] & 63;
		}
		if (adp.length) {
			const s = adpSim, pan = R[257] >> 6, vol = pan ? R[267] : 0, dn = R[265] | R[266] << 8;
			if (sample) {
				const x = cell(ADPCM_CH, r), n = adp.indexOf(sample);
				s.base = sample.dn || 1;
				s.note = x.note = noteOf(60 + 12 * Math.log2((dn || 1) / s.base));
				x.vol = s.vol = vol;
				later.push(() => x.ins = adpBase + n);
				notes++;
				if (s.legato !== 0 && effect(ADPCM_CH, r, [234, 0])) s.legato = 0;
				s.on = true;
				s.pendingOff = sampleStop;
			} else if (s.on && (sampleStop || s.pendingOff)) {
				if (times[r] < s.end) cell(ADPCM_CH, r).note = OFF;
				s.on = s.pendingOff = false;
			} else if (looped) cell(ADPCM_CH, r).note = OFF;
			if (s.on) {
				if (dn && !Number.isNaN(s.note)) bend(ADPCM_CH, r, s, 60 + 12 * Math.log2(dn / s.base));
				if (vol !== s.vol) s.vol = cell(ADPCM_CH, r).vol = vol;
				if (pan && pan !== s.pan && effect(ADPCM_CH, r, [8, (pan & 2 ? 240 : 0) | (pan & 1 ? 15 : 0)])) s.pan = pan;
			}
		}
	}
	const segs = [];
	ssgRows.forEach((rows, ch) => {
		let cur = null, p0 = 0, moved = -1;
		rows.forEach((x, r) => {
			const was = rows[r - 1];
			if (!x.on) {
				cur = null;
				return;
			}
			const jump = was ? Math.abs(x.pitch - was.pitch) : 0, env = !!(x.mode & 4), restart = env && !!envWrite[r];
			if (!cur || restart || r === loopRow || cur.level.length >= 255 || env && !(was.mode & 4) || !env && !(was.mode & 4) && x.level - was.level >= 3 || jump > .4 && times[r] - moved >= .06) {
				p0 = x.pitch;
				cur = {
					ch,
					row: r,
					note: noteOf(p0),
					level: [],
					mode: [],
					arp: [],
					noise: [],
					peak: 0,
					restart,
					ins: null
				};
				segs.push(cur);
				moved = times[r];
			} else if (jump > .005) moved = times[r];
			cur.level.push(x.level);
			cur.mode.push(x.mode);
			cur.arp.push(x.mode & 1 ? Math.round(x.pitch - p0) : cur.arp.at(-1) ?? 0);
			cur.noise.push(noiseRow[r]);
			if (x.level < 16) cur.peak = Math.max(cur.peak, x.level);
		});
	});
	for (const s of segs) s.peak ||= 15;
	const drafts = groupSegments(segs).sort((a, b) => b.uses - a.uses);
	const kept = drafts.slice(0, ssgBudget).sort((a, b) => a.first - b.first);
	kept.forEach((d, n) => d.index = fmCount + n);
	adpBase = fmCount + kept.length;
	rhythmIns = adpBase + adp.length;
	plainIns = rhythmIns + (usesRhythm ? 1 : 0);
	const needsPlain = kept.length < drafts.length;
	for (const f of later) f();
	const byRow = [
		[],
		[],
		[]
	];
	for (const s of segs) byRow[s.ch][s.row] = s;
	const ssgSim = [
		0,
		1,
		2
	].map(() => ({
		seg: null,
		vol: 15,
		mode: 1,
		pitch: 0,
		note: NaN
	}));
	let noise = NaN, shape = NaN, period = 0;
	for (let r = 0; r < N; r++) {
		if (r === loopRow && r > 0) {
			for (const s of ssgSim) Object.assign(s, {
				vol: NaN,
				mode: NaN,
				pitch: NaN,
				note: NaN
			});
			noise = shape = period = NaN;
		}
		for (let c = 0; c < 3; c++) {
			const ch = SSG_CH + c, s = ssgSim[c], x = ssgRows[c][r], start = byRow[c][r];
			if (start) {
				s.seg = start;
				s.note = cell(ch, r).note = start.note;
				s.vol = cell(ch, r).vol = start.peak;
				cell(ch, r).ins = start.ins.index < 0 ? plainIns : start.ins.index;
				notes++;
			} else if (!x.on) {
				if (s.seg || r === loopRow && r > 0) cell(ch, r).note = OFF;
				s.seg = null;
				continue;
			}
			const seg = s.seg, d = seg.ins, j = r - seg.row;
			let arp = 0;
			if (d.index >= 0) {
				s.mode = d.mode[j];
				arp = d.arp[j];
			} else {
				const level = Math.min(15, x.level);
				if (level !== s.vol) s.vol = cell(ch, r).vol = level;
				if (x.mode !== s.mode && effect(ch, r, [32, x.mode - 1 & 7])) s.mode = x.mode;
				if (x.mode & 1 && Math.abs(offset(x.pitch, s.note)) > 127) s.note = cell(ch, r).note = noteOf(x.pitch);
			}
			if (x.mode & 1) {
				const e = Math.max(-128, Math.min(127, offset(x.pitch - arp, s.note)));
				if (e !== s.pitch && effect(ch, r, [229, e + 128])) s.pitch = e;
			}
			if (x.mode & 2) {
				if (d.index >= 0 && (j === 0 || d.noise.slice(j).some((n) => n !== d.noise[j - 1]))) noise = noiseRow[r];
				if (noise !== noiseRow[r] && effect(ch, r, [33, 31 - noiseRow[r]])) noise = noiseRow[r];
			}
			if (x.mode & 4) {
				if ((start?.restart || shape !== envShape[r]) && effect(ch, r, [34, envShape[r] << 4 | 1])) shape = envShape[r];
				const want = envPeriod[r];
				if ((want & 255) !== (period & 255) || Number.isNaN(period)) effect(ch, r, [35, want & 255]);
				if (want >> 8 !== period >> 8 || Number.isNaN(period)) effect(ch, r, [36, want >> 8]);
				period = want;
			}
		}
	}
	const { lead, length, highlight } = layout(times, opts.grid), place = (r) => lead && r >= lead ? [1 + Math.floor((r - lead) / length), (r - lead) % length] : lead ? [0, r] : [Math.floor(r / length), r % length];
	const busy = (ch) => cells[ch].some((x) => x && (x.note !== void 0 || x.ins !== void 0 || x.vol !== void 0 || x.fx.length > 0)), stereoOrLFO = ([code, v]) => code === 8 && v !== 255 || code === 16 && (v & 240) !== 0, opnaOnly = (ch) => cells[ch].some((x) => x?.fx.some(stereoOrLFO)), keep = [
		...Array.from({ length: 3 + extra }, (_, i) => i),
		SSG_CH,
		SSG_CH + 1,
		SSG_CH + 2
	], opn = (opts.chip ?? "auto") === "auto" && song.kind !== "psg" && !usesRhythm && adp.length === 0 && cells.every((_, ch) => keep.includes(ch) || !busy(ch)) && !keep.some(opnaOnly), CONTROL_CH = opn ? SSG_CH + 2 : ADPCM_CH;
	if (opn) {
		for (const ch of keep) for (const x of cells[ch]) if (x) x.fx = x.fx.filter(([code]) => code !== 8 && code !== 16);
	}
	const control = (r, e) => {
		const x = cell(CONTROL_CH, r);
		if (x.fx.length >= MAX_EFFECTS) x.fx.pop();
		x.fx.push(e);
	};
	const rates = hz === null ? tickRates(times, song.dur) : null;
	rates?.forEach((h, r) => {
		if (h !== rates[r - 1] || r === loopRow && r > 0) control(r, [192 | h >> 8, h & 255]);
	});
	if (lead) control(lead - 1, [13, 0]);
	if (loopRow >= 0) {
		const [o, row] = place(loopRow);
		control(N - 1, [11, o]);
		if (row) control(N - 1, [13, row]);
	} else control(N - 1, [255, 0]);
	const orderCount = place(N - 1)[0] + 1, patterns = [], out = opn ? keep.map((ch) => cells[ch]) : cells, orders = out.map((list, channel) => {
		const seen = /* @__PURE__ */ new Map();
		return Array.from({ length: orderCount }, (_, o) => {
			const from = lead ? o ? lead + (o - 1) * length : 0 : o * length, data = packPattern(list, from, Math.min(N, lead && !o ? lead : from + length)), key = data.join();
			let index = seen.get(key);
			if (index === void 0) {
				seen.set(key, index = seen.size);
				patterns.push({
					channel,
					index,
					data
				});
			}
			return index;
		});
	});
	if (dropped) warnings.add(`${dropped} effects found no free column and came a row or more later`);
	return {
		bytes: moduleBytes({
			name: opts.name ?? "",
			author: opts.author,
			hz: rates ? rates[0] : hz,
			speed: 1,
			patternLength: length,
			highlight,
			instruments: [
				...fm.voices.slice(0, fmCount).map((V) => furnaceFM(V, { lfoMacro: false })),
				...kept.map((d, n) => ssgMacroInstrument(`SSG ${n + 1}`, {
					vol: d.vol,
					wave: d.mode,
					arp: d.arp,
					noise: d.mode.some((m) => m & 2) ? d.noise : [],
					restart: d.restart
				})),
				...moduleSampleInstruments(adp),
				...usesRhythm ? [rhythmInstrument()] : [],
				...needsPlain ? [ssgMacroInstrument("SSG plain", null)] : []
			],
			adp,
			chip: opn ? "opn" : "opna",
			orders,
			effectColumns: out.map((l) => l.reduce((m, x) => Math.max(m, x?.fx.length ?? 0), 1)),
			patterns
		}),
		chip: opn ? "YM2203" : "YM2608",
		rows: N,
		orders: orderCount,
		notes,
		effects: cells.reduce((n, l) => n + l.reduce((m, x) => m + (x?.fx.length ?? 0), 0), 0),
		instruments: {
			fm: fmCount,
			ssg: kept.length,
			adpcm: adp.length
		},
		rowTimes: times,
		warnings: [...warnings]
	};
}
// src/harmony.ts
var pcOf = (p) => (Math.round(p) % 12 + 12) % 12;
var SHARP_NAMES = [
	"C",
	"C♯",
	"D",
	"D♯",
	"E",
	"F",
	"F♯",
	"G",
	"G♯",
	"A",
	"A♯",
	"B"
];
var FLAT_NAMES = [
	"C",
	"D♭",
	"D",
	"E♭",
	"E",
	"F",
	"G♭",
	"G",
	"A♭",
	"A",
	"B♭",
	"B"
];
/** Spells a pitch class with sharps or flats. */
var pcName = (pc, flats) => (flats ? FLAT_NAMES : SHARP_NAMES)[(pc % 12 + 12) % 12];
/** Note name with octave (MIDI 60 = C4). */
var noteName = (p, flats = false) => pcName(pcOf(p), flats) + (Math.floor(Math.round(p) / 12) - 1);
var Q = (id, iv, minor = false, basic = false) => ({
	id,
	iv,
	minor,
	basic
});
/** Chord qualities tried, simplest first (ties go to the simpler). */
var CHORD_QUALITIES = [
	Q("", [
		0,
		4,
		7
	], false, true),
	Q("m", [
		0,
		3,
		7
	], true, true),
	Q("5", [0, 7], false, true),
	Q("sus4", [
		0,
		5,
		7
	]),
	Q("sus2", [
		0,
		2,
		7
	]),
	Q("dim", [
		0,
		3,
		6
	], true, true),
	Q("aug", [
		0,
		4,
		8
	]),
	Q("7", [
		0,
		4,
		7,
		10
	], false, true),
	Q("maj7", [
		0,
		4,
		7,
		11
	], false, true),
	Q("m7", [
		0,
		3,
		7,
		10
	], true, true),
	Q("m7♭5", [
		0,
		3,
		6,
		10
	], true),
	Q("dim7", [
		0,
		3,
		6,
		9
	], true),
	Q("6", [
		0,
		4,
		7,
		9
	]),
	Q("m6", [
		0,
		3,
		7,
		9
	], true),
	Q("add9", [
		0,
		2,
		4,
		7
	]),
	Q("m(add9)", [
		0,
		2,
		3,
		7
	], true),
	Q("7sus4", [
		0,
		5,
		7,
		10
	]),
	Q("9", [
		0,
		2,
		4,
		7,
		10
	]),
	Q("maj9", [
		0,
		2,
		4,
		7,
		11
	]),
	Q("m9", [
		0,
		2,
		3,
		7,
		10
	], true),
	Q("9sus4", [
		0,
		2,
		5,
		7,
		10
	]),
	Q("m11", [
		0,
		2,
		3,
		5,
		7,
		10
	], true)
];
/** Below this share a template tone counts as missing. */
var PRESENT = .04;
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
function matchChord(profile, bass = -1) {
	let tot = 0;
	for (const v of profile) tot += v;
	if (tot <= 0) return null;
	const w = profile.map((v) => v / tot);
	let best = null;
	for (let r = 0; r < 12; r++) {
		if (w[r] < PRESENT * .5) continue;
		for (const q of CHORD_QUALITIES) {
			let covered = 0, missing = 0, bassIn = false;
			for (const i of q.iv) {
				const pc = (r + i) % 12;
				covered += w[pc];
				if (w[pc] < PRESENT) missing += i === 0 ? 1.5 : i === 7 ? .4 : 1;
				if (pc === bass) bassIn = true;
			}
			const score = covered - .09 * missing - .012 * q.iv.length + (bass === r ? .1 : bassIn ? .03 : 0);
			if (!best || score > best.score + 1e-9) best = {
				root: r,
				quality: q,
				bass,
				score
			};
		}
	}
	return best;
}
/** Chord symbol such as 'C♯m11' or 'B/C♯'. */
function chordName(c, flats) {
	const base = pcName(c.root, flats) + c.quality.id;
	return c.bass >= 0 && c.bass !== c.root ? `${base}/${pcName(c.bass, flats)}` : base;
}
var NUMERALS = [
	"I",
	"♭II",
	"II",
	"♭III",
	"III",
	"IV",
	"♭V",
	"V",
	"♭VI",
	"VI",
	"♭VII",
	"VII"
];
var NUMERAL_SUFFIX = {
	"": "",
	m: "",
	"5": "5",
	dim: "°",
	m7: "7",
	"m7♭5": "ø7",
	dim7: "°7",
	aug: "+"
};
/** Roman numeral of a chord in a key, e.g. 'ii7', '♭VII', 'V7sus4'. */
function romanNumeral(c, tonic) {
	const deg = ((c.root - tonic) % 12 + 12) % 12;
	const n = c.quality.minor ? NUMERALS[deg].toLowerCase() : NUMERALS[deg];
	const id = c.quality.id;
	return n + (id in NUMERAL_SUFFIX ? NUMERAL_SUFFIX[id] : c.quality.minor ? id.replace(/^m/, "") : id);
}
var KK_MAJOR = [
	6.35,
	2.23,
	3.48,
	2.33,
	4.38,
	4.09,
	2.52,
	5.19,
	2.39,
	3.66,
	2.29,
	2.88
];
var KK_MINOR = [
	6.33,
	2.68,
	3.52,
	5.38,
	2.6,
	3.53,
	2.54,
	4.75,
	3.98,
	2.69,
	3.34,
	3.17
];
function correlate(a, b, shift) {
	let ma = 0, mb = 0;
	for (let i = 0; i < 12; i++) {
		ma += a[(i + shift) % 12];
		mb += b[i];
	}
	ma /= 12;
	mb /= 12;
	let num = 0, da = 0, db = 0;
	for (let i = 0; i < 12; i++) {
		const x = a[(i + shift) % 12] - ma, y = b[i] - mb;
		num += x * y;
		da += x * x;
		db += y * y;
	}
	return da && db ? num / Math.sqrt(da * db) : 0;
}
/** All 24 keys ranked by correlation with the profile, best first. */
function estimateKeys(profile) {
	const out = [];
	for (let t = 0; t < 12; t++) {
		out.push({
			tonic: t,
			mode: "major",
			r: correlate(profile, KK_MAJOR, t)
		});
		out.push({
			tonic: t,
			mode: "minor",
			r: correlate(profile, KK_MINOR, t)
		});
	}
	return out.sort((a, b) => b.r - a.r);
}
var MAJOR_SCALE = [
	0,
	2,
	4,
	5,
	7,
	9,
	11
];
var MAJOR_PENTATONIC = [
	0,
	2,
	4,
	7,
	9
];
var MODE_NAMES = [
	"Ionian",
	"Dorian",
	"Phrygian",
	"Lydian",
	"Mixolydian",
	"Aeolian",
	"Locrian"
];
/** Share of the profile's weight inside a pitch-class set. */
function coverage(profile, root, set) {
	let tot = 0, inside = 0;
	for (let pc = 0; pc < 12; pc++) tot += profile[pc];
	for (const i of set) inside += profile[(root + i) % 12];
	return tot ? inside / tot : 0;
}
/** Best-fitting major-scale collection, and the mode it gives on `tonic`. */
function fitScale(profile, tonic) {
	let best = {
		ionian: 0,
		coverage: -1
	};
	for (let r = 0; r < 12; r++) {
		const c = coverage(profile, r, MAJOR_SCALE);
		const tieBreak = r === tonic || (r + 9) % 12 === tonic ? 1e-6 : 0;
		if (c + tieBreak > best.coverage) best = {
			ionian: r,
			coverage: c + tieBreak
		};
	}
	const deg = MAJOR_SCALE.indexOf(((tonic - best.ionian) % 12 + 12) % 12);
	return {
		ionian: best.ionian,
		coverage: Math.min(1, best.coverage),
		mode: deg >= 0 ? MODE_NAMES[deg] : null
	};
}
/** Best major pentatonic (root, share of weight inside). */
function fitPentatonic(profile) {
	let best = {
		root: 0,
		coverage: -1
	};
	for (let r = 0; r < 12; r++) {
		const c = coverage(profile, r, MAJOR_PENTATONIC);
		if (c > best.coverage) best = {
			root: r,
			coverage: c
		};
	}
	return best;
}
var SIGNATURE = [
	0,
	-5,
	2,
	-3,
	4,
	-1,
	6,
	1,
	-4,
	3,
	-2,
	5
];
/** Whether a key reads better with flats. Picks the enharmonic key with fewer accidentals. */
function prefersFlats(tonic, mode) {
	return SIGNATURE[mode === "major" ? tonic : (tonic + 3) % 12] < 0;
}
// src/song.ts
/**
* Whole-song musical analysis from a register log: beat grid and bars, key and mode,
* chord progression, sections, what each channel does in each section, doubled and
* echoed channels, and the arrangement tricks a chiptune composer used.
*
* Everything here is heuristic: it reads what the chip played, not the composer's score.
*/
/** Channel order matches the engine's mute bits: FM1–6, SSG A–C, ADPCM, rhythm. */
var CHANNEL_LABELS = [
	"FM1",
	"FM2",
	"FM3",
	"FM4",
	"FM5",
	"FM6",
	"SSG A",
	"SSG B",
	"SSG C",
	"ADPCM",
	"Rhythm"
];
var CHANNEL_COUNT = 11;
var DRUM_NAMES = [
	"BD",
	"SD",
	"TOP",
	"HH",
	"TOM",
	"RIM"
];
var channelKind = (ch) => ch < 6 ? "fm" : ch < 9 ? "ssg" : ch === 9 ? "adp" : "rhy";
var pitched = (ch) => ch < 9;
/** Beat position of a time (fractional; extrapolates past either end). */
function beatAt(g, t) {
	const B = g.beatTimes, n = B.length;
	if (t <= B[0]) return (t - B[0]) / (B[1] - B[0]);
	if (t >= B[n - 1]) return n - 1 + (t - B[n - 1]) / (B[n - 1] - B[n - 2]);
	let lo = 0, hi = n - 1;
	while (hi - lo > 1) {
		const m = lo + hi >> 1;
		if (B[m] <= t) lo = m;
		else hi = m;
	}
	return lo + (t - B[lo]) / (B[hi] - B[lo]);
}
/** Time of a (fractional) beat position. */
function timeAtBeat(g, u) {
	const B = g.beatTimes, n = B.length;
	if (u <= 0) return B[0] + u * (B[1] - B[0]);
	if (u >= n - 1) return B[n - 1] + (u - (n - 1)) * (B[n - 1] - B[n - 2]);
	const i = Math.floor(u);
	return B[i] + (u - i) * (B[i + 1] - B[i]);
}
/** 0-based bar of a time. */
/** 0-based bar of a time. Onsets up to 1/20 beat early count as on the bar line. */
var barAt = (g, t) => Math.floor((beatAt(g, t) + .05) / g.beatsPerBar);
/** Beat times from the tempo analysis (or a 120 BPM grid), covering the whole song. */
function rawBeats(tempo, dur) {
	if (tempo && !tempo.none && tempo.beats.length >= 2) return [...tempo.beats];
	const B = [];
	for (let t = 0; t <= dur + 1; t += .5) B.push(t);
	return B.length >= 2 ? B : [0, .5];
}
/**
* Nudges beat times so note onsets land on the 16th-note grid. Drivers' real tick rate
* often differs slightly from the timer maths, which drifts a fixed grid by a whole beat
* over a few minutes. Each beat moves by a linear fit of the onset offsets within 16 beats.
*/
function refineBeats(B, onsets) {
	if (onsets.length >= 8) {
		const g0 = {
			beatsPerBar: 4,
			beatTimes: B,
			bars: 0,
			bpm: null
		}, t0 = B[0], sample = onsets.length > 4e3 ? onsets.filter((_, i) => i % Math.ceil(onsets.length / 4e3) === 0) : onsets;
		let bestK = 1, bestR = -1;
		for (let k = .97; k <= 1.03 + 1e-9; k += 25e-5) {
			let c = 0, si = 0;
			for (const t of sample) {
				const a = 2 * Math.PI * 4 * beatAt(g0, t0 + (t - t0) / k);
				c += Math.cos(a);
				si += Math.sin(a);
			}
			const R = Math.hypot(c, si) - (Math.abs(k - 1) < 1e-9 ? 0 : 1e-9);
			if (R > bestR) {
				bestR = R;
				bestK = k;
			}
		}
		if (bestK !== 1) B = B.map((t) => t0 + (t - t0) * bestK);
	}
	for (let iter = 0; iter < 3; iter++) {
		{
			const g = {
				beatsPerBar: 4,
				beatTimes: B,
				bars: 0,
				bpm: null
			};
			let c = 0, si = 0;
			for (const t of onsets) {
				const a = 2 * Math.PI * beatAt(g, t) * 4;
				c += Math.cos(a);
				si += Math.sin(a);
			}
			const shift = Math.atan2(si, c) / (2 * Math.PI) / 4;
			if (Math.abs(shift) > 1e-4) B = B.map((t, j) => t + shift * ((B[j + 1] ?? t + (t - B[j - 1])) - t));
		}
		const g = {
			beatsPerBar: 4,
			beatTimes: B,
			bars: 0,
			bpm: null
		};
		const res = [];
		for (const t of onsets) {
			const u = beatAt(g, t), q = Math.round(u * 4) / 4;
			if (Math.abs(u - q) < .1) res.push({
				q,
				r: t - timeAtBeat(g, q)
			});
		}
		if (res.length < 8) return B;
		res.sort((a, b) => a.q - b.q);
		const corr = new Array(B.length).fill(0);
		let lo = 0, hi = 0;
		for (let j = 0; j < B.length; j++) {
			while (lo < res.length && res[lo].q < j - 16) lo++;
			while (hi < res.length && res[hi].q <= j + 16) hi++;
			if (hi - lo < 4) continue;
			let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
			for (let i = lo; i < hi; i++) {
				const x = res[i].q - j, y = res[i].r;
				n++;
				sx += x;
				sy += y;
				sxx += x * x;
				sxy += x * y;
			}
			const den = n * sxx - sx * sx, slope = den > 1e-9 ? (n * sxy - sx * sy) / den : 0;
			corr[j] = (sy - slope * sx) / n;
		}
		B = B.map((t, j) => t + corr[j]);
		for (let j = 1; j < B.length; j++) if (B[j] <= B[j - 1]) B[j] = B[j - 1] + .001;
	}
	return B;
}
/**
* Finds the bar line: the phase (in beats, mod 4) where long and low notes start.
* Sustained bass and pad notes nearly always start on a downbeat.
*/
function findBarPhase(notes, hits, u0) {
	const ev = [];
	for (const n of notes) if (pitched(n.ch)) ev.push({
		u: u0(n.t),
		w: n.d * (1 + Math.max(0, Math.min(1, (64 - n.p) / 24)))
	});
	for (const h of hits) if (h.drum === 0) ev.push({
		u: u0(h.t),
		w: .3
	});
	if (!ev.length) return 0;
	ev.sort((a, b) => b.w - a.w);
	const cands = ev.slice(0, 200).map((e) => (e.u % 4 + 4) % 4);
	let best = 0, bestS = -1;
	for (const c of cands) {
		let s = 0;
		for (const e of ev) {
			const x = ((e.u - c) % 4 + 4) % 4;
			if (!(Math.abs(x - Math.round(x)) < .06)) continue;
			const b = Math.round(x) % 4;
			s += e.w * (b === 0 ? 1 : b === 2 ? .4 : .15);
		}
		if (s > bestS + 1e-9) {
			bestS = s;
			best = c;
		}
	}
	return best;
}
function buildGrid(notes, hits, tempo, dur) {
	const onsets = [...notes.filter((n) => pitched(n.ch)).map((n) => n.t), ...hits.map((h) => h.t)];
	const rawGrid = {
		beatsPerBar: 4,
		beatTimes: refineBeats(rawBeats(tempo, dur), onsets),
		bars: 0,
		bpm: null
	}, u0 = (t) => beatAt(rawGrid, t), phase = findBarPhase(notes, hits, u0);
	let first = 1e400;
	for (const n of notes) first = Math.min(first, n.t);
	for (const h of hits) first = Math.min(first, h.t);
	if (!isFinite(first)) first = 0;
	const origin = phase + 4 * Math.floor((u0(first) - phase + .5) / 4), uEnd = u0(dur) - origin, bars = Math.max(1, Math.ceil(uEnd / 4 - .05));
	const beatTimes = [];
	let t = 0, lastU = u0(0);
	const step = .002;
	for (let j = 0; j <= bars * 4; j++) {
		const target = origin + j;
		if (target <= lastU) {
			const per = u0(1) - u0(0) > 0 ? 1 / (u0(1) - u0(0)) : .5;
			beatTimes.push((target - lastU) * per + t);
			continue;
		}
		while (u0(t + step) < target && t < dur + 600) t += step;
		const a = u0(t), b = u0(t + step);
		const x = b > a ? t + (target - a) / (b - a) * step : t;
		beatTimes.push(x);
		t = x;
		lastU = target;
	}
	const mid = beatTimes.slice(1).map((x, i) => x - beatTimes[i]).sort((a, b) => a - b)[beatTimes.length >> 1];
	return {
		beatsPerBar: 4,
		beatTimes,
		bars,
		bpm: tempo && !tempo.none && mid ? 60 / mid : null
	};
}
function collectNotes(fm, ssg, adp) {
	const by = Array.from({ length: 11 }, () => []);
	for (const v of fm) for (const n of v.notes) by[n.ch].push({
		t: n.t,
		d: n.d,
		p: n.p,
		ch: n.ch,
		voice: v.n
	});
	for (const v of ssg) for (const n of v.notes) by[6 + n.ch].push({
		t: n.t,
		d: n.d,
		p: n.p,
		ch: 6 + n.ch,
		voice: v.n
	});
	for (const v of adp) for (const n of v.notes) by[9].push({
		t: n.t,
		d: n.d,
		p: n.p,
		ch: 9,
		voice: v.n
	});
	for (const a of by) a.sort((x, y) => x.t - y.t);
	return by;
}
function scanRegisters(song) {
	const hits = [];
	const pan = Array.from({ length: 11 }, () => []);
	let ch3 = false;
	const C = song.cmds, T = song.times;
	for (let i = 0; i < C.length; i++) {
		const c = C[i], port = c >> 16, a = c >> 8 & 255, d = c & 255;
		if (port === 0 && a === 16 && !(d & 128)) {
			for (let b = 0; b < 6; b++) if (d & 1 << b) hits.push({
				t: T[i],
				drum: b
			});
		} else if (a >= 180 && a <= 182) pan[port * 3 + a - 180].push([T[i], d >> 6]);
		else if (port === 1 && a === 1) pan[9].push([T[i], d >> 6]);
		else if (port === 0 && a === 39 && d & 192) ch3 = true;
	}
	return {
		hits,
		pan,
		ch3
	};
}
function panAt(list, t) {
	let v = 3;
	for (const [tt, p] of list) {
		if (tt > t + 1e-4) break;
		v = p;
	}
	return v;
}
function summarisePan(notes, list) {
	if (!notes.length) return "C";
	const n = [
		0,
		0,
		0,
		0
	];
	for (const m of notes) n[panAt(list, m.t)]++;
	const tot = notes.length;
	if (n.filter((x) => x / tot >= .15).length > 1) return "moving";
	return [
		"off",
		"R",
		"L",
		"C"
	][n.indexOf(Math.max(...n))];
}
function findCopies(by, grid) {
	const U = by.map((a) => a.map((n) => beatAt(grid, n.t)));
	const out = [];
	for (let y = 0; y < 9; y++) {
		const Y = by[y];
		if (Y.length < 8) continue;
		let best = null;
		for (let x = 0; x < 9; x++) {
			const X = by[x];
			if (x === y || X.length < Y.length * .4) continue;
			const lagSets = /* @__PURE__ */ new Map(), cents = /* @__PURE__ */ new Map();
			let lo = 0;
			for (let i = 0; i < Y.length; i++) {
				const uy = U[y][i];
				while (lo < X.length && U[x][lo] < uy - 1.01) lo++;
				for (let j = lo; j < X.length && U[x][j] <= uy + .02; j++) {
					const dp = Y[i].p - X[j].p;
					if (Math.abs(dp) > .6) continue;
					const lag = Math.round((uy - U[x][j]) * 48) / 48;
					if (lag < 0) continue;
					let s = lagSets.get(lag);
					if (!s) lagSets.set(lag, s = /* @__PURE__ */ new Set());
					s.add(i);
					let c = cents.get(lag);
					if (!c) cents.set(lag, c = []);
					c.push(dp * 100);
				}
			}
			const ranked = [...lagSets.entries()].sort((a, b) => b[1].size - a[1].size);
			const union = /* @__PURE__ */ new Set(), lags = [];
			for (const [lag, s] of ranked.slice(0, 3)) {
				if (s.size < Y.length * .15) break;
				s.forEach((i) => union.add(i));
				lags.push({
					beats: lag,
					share: s.size / Y.length
				});
			}
			const coverage = union.size / Y.length;
			if (coverage < .6 || !lags.length) continue;
			const echo = lags.some((l) => l.beats > .03 && l.share >= .25);
			if (!echo && x > y) continue;
			const c = cents.get(lags[0].beats).sort((a, b) => a - b);
			const rel = {
				ch: y,
				of: x,
				kind: echo ? "echo" : "double",
				lags,
				detuneCents: Math.round(c[c.length >> 1]),
				coverage
			};
			if (!best || coverage > best.coverage + .02) best = rel;
		}
		if (best) out.push(best);
	}
	const first = (ch) => by[ch].length ? by[ch][0].t : 1e400;
	return out.filter((r) => {
		if (!out.find((q) => q.ch === r.of && q.of === r.ch)) return true;
		const a = first(r.ch), b = first(r.of);
		return Math.abs(a - b) > .001 ? a > b : r.ch > r.of;
	});
}
function profileOf(notes, U, u0, u1) {
	const prof = /* @__PURE__ */ new Float64Array(12);
	let lowP = 1e400, bass = -1, total = 0;
	for (let i = 0; i < notes.length; i++) {
		const [a, b] = U[i];
		if (b <= u0 || a >= u1) continue;
		const ov = Math.min(u1, b) - Math.max(u0, a);
		if (ov <= 0) continue;
		const n = notes[i];
		prof[pcOf(n.p)] += ov * (1 + .5 * Math.max(0, Math.min(1, (60 - n.p) / 24))) * (n.p > 72 ? .6 : 1);
		total += ov;
		if (ov >= Math.min(.25, (u1 - u0) / 2) && n.p < lowP) {
			lowP = n.p;
			bass = pcOf(n.p);
		}
	}
	return {
		prof,
		bass,
		total
	};
}
/** Recognises the chord in each bar or half bar, then merges repeats into segments. */
function detectChords(harmonyNotes, grid) {
	const U = harmonyNotes.map((n) => [beatAt(grid, n.t), beatAt(grid, n.t + n.d)]);
	const at = (u0, u1) => {
		const { prof, bass, total } = profileOf(harmonyNotes, U, u0, u1);
		if (total < .25 * (u1 - u0)) return null;
		return matchChord(prof, bass);
	};
	const same = (a, b) => !a && !b || !!a && !!b && a.root === b.root && a.quality === b.quality && a.bass === b.bass;
	const bpb = grid.beatsPerBar, raw = [];
	for (let bar = 0; bar < grid.bars; bar++) {
		const s = bar * bpb, m = s + bpb / 2, e = s + bpb;
		const whole = at(s, e), h1 = at(s, m), h2 = at(m, e);
		if (!same(h1, h2) && h1 && h2 && (h1.score + h2.score) / 2 > (whole?.score ?? 0) + .08) raw.push({
			start: s,
			end: m,
			c: h1
		}, {
			start: m,
			end: e,
			c: h2
		});
		else raw.push({
			start: s,
			end: e,
			c: whole
		});
	}
	const merge = (list) => {
		const out = [];
		for (const r of list) {
			const last = out[out.length - 1];
			if (last && same(last.c, r.c)) last.end = r.end;
			else out.push({ ...r });
		}
		return out;
	};
	let segs = merge(raw);
	for (let i = 1; i + 1 < segs.length; i++) if (segs[i].end - segs[i].start <= 2 && same(segs[i - 1].c, segs[i + 1].c)) segs[i].c = segs[i - 1].c;
	segs = merge(segs);
	return segs.map((s) => ({
		start: s.start,
		end: s.end,
		t: timeAtBeat(grid, s.start),
		tEnd: timeAtBeat(grid, s.end),
		root: s.c ? s.c.root : -1,
		quality: s.c ? s.c.quality.id : "",
		bass: s.c ? s.c.bass : -1,
		score: s.c ? s.c.score : 0
	}));
}
var qualityById = new Map(CHORD_QUALITIES.map((q) => [q.id, q]));
/** The chord segments that overlap a bar. */
function chordsInBar(a, bar) {
	const s = bar * a.grid.beatsPerBar, e = s + a.grid.beatsPerBar;
	return a.chords.filter((c) => c.end > s + 1e-6 && c.start < e - 1e-6);
}
var ROLE_NAMES = {
	bass: "Bass",
	pad: "Pad",
	arpeggio: "Arpeggio",
	ostinato: "Ostinato",
	melody: "Melody",
	counter: "Countermelody",
	double: "Double",
	echo: "Echo",
	drums: "Drums",
	samples: "Samples",
	rest: "—"
};
function barFeatures(by, hits, grid) {
	const bpb = grid.beatsPerBar, F = Array.from({ length: grid.bars }, () => ({
		sound: new Array(11).fill(0),
		onsets: new Array(11).fill(0),
		voices: Array.from({ length: 11 }, () => /* @__PURE__ */ new Map())
	}));
	for (const list of by) for (const n of list) {
		const a = beatAt(grid, n.t), b = beatAt(grid, n.t + n.d), b0 = Math.floor((a + .05) / bpb);
		if (b0 >= 0 && b0 < grid.bars) {
			F[b0].onsets[n.ch]++;
			F[b0].voices[n.ch].set(n.voice, (F[b0].voices[n.ch].get(n.voice) || 0) + 1);
		}
		for (let bar = Math.max(0, b0); bar < grid.bars && bar * bpb < b; bar++) F[bar].sound[n.ch] += Math.min(b, (bar + 1) * bpb) - Math.max(a, bar * bpb);
	}
	for (const h of hits) {
		const bar = barAt(grid, h.t);
		if (bar >= 0 && bar < grid.bars) {
			F[bar].onsets[10]++;
			F[bar].sound[10] += .25;
		}
	}
	return F;
}
var activeIn = (F, ch, a, b) => {
	let n = 0, tot = 0;
	for (let i = Math.max(0, a); i < Math.min(F.length, b); i++) {
		tot++;
		if (F[i].sound[ch] >= .5 || F[i].onsets[ch] >= 2) n++;
	}
	return tot > 0 && n * 2 >= tot;
};
var domVoices = (F, ch, a, b) => {
	const m = /* @__PURE__ */ new Map();
	let tot = 0;
	for (let i = Math.max(0, a); i < Math.min(F.length, b); i++) for (const [v, c] of F[i].voices[ch]) {
		m.set(v, (m.get(v) || 0) + c);
		tot += c;
	}
	return new Set([...m].filter(([, c]) => c >= tot * .3).map(([v]) => v));
};
var rate = (F, ch, a, b) => {
	let n = 0, k = 0;
	for (let i = Math.max(0, a); i < Math.min(F.length, b); i++, k++) n += F[i].onsets[ch];
	return k ? n / k : 0;
};
function medianChordLen(chords, u0, u1) {
	const L = chords.filter((c) => c.start >= u0 - 1e-6 && c.start < u1 - 1e-6 && c.root >= 0).map((c) => Math.min(c.end, u1) - c.start).sort((a, b) => a - b);
	return L.length ? L[L.length >> 1] : 0;
}
/** Scores how much the texture changes at bar `b` (4 bars before vs 4 after). */
function noveltyAt(F, chords, b, bpb) {
	let s = 0;
	for (let ch = 0; ch < 11; ch++) {
		const before = activeIn(F, ch, b - 4, b);
		if (before !== activeIn(F, ch, b, b + 4)) {
			s++;
			continue;
		}
		if (!before) continue;
		if (ch < 6 || ch === 9) {
			const vb = domVoices(F, ch, b - 4, b);
			if ([...domVoices(F, ch, b, b + 4)].some((v) => !vb.has(v))) s++;
		}
		const rb = rate(F, ch, b - 4, b), ra = rate(F, ch, b, b + 4), hi = Math.max(ra, rb), lo = Math.min(ra, rb);
		if (hi - lo >= 1.5 && hi >= 2.5 * Math.max(lo, .1)) s++;
	}
	const hb = medianChordLen(chords, (b - 4) * bpb, b * bpb), ha = medianChordLen(chords, b * bpb, (b + 4) * bpb);
	if (ha && hb && Math.max(ha, hb) >= 2 * Math.min(ha, hb)) s += .5;
	return s;
}
function findBoundaries(F, chords, bpb) {
	const bars = F.length, cands = [];
	for (let b = 2; b <= bars - 2; b += 2) {
		const s = noveltyAt(F, chords, b, bpb);
		if (s >= (b % 4 ? 3 : 1)) cands.push({
			b,
			s: s + (b % 8 === 0 ? .5 : b % 4 === 0 ? .2 : 0)
		});
	}
	cands.sort((a, b) => b.s - a.s);
	const chosen = [];
	for (const c of cands) if (chosen.every((x) => Math.abs(x - c.b) >= 4) && c.b >= 4 && bars - c.b >= 2) chosen.push(c.b);
	return [
		0,
		...chosen.sort((a, b) => a - b),
		bars
	];
}
function rolesFor(by, hits, copies, grid, a, b) {
	const bpb = grid.beatsPerBar, u0 = a * bpb, u1 = b * bpb, bars = b - a;
	const roles = [];
	const feats = [];
	for (let ch = 0; ch < 11; ch++) {
		if (ch === 10) {
			const n = hits.filter((h) => {
				const u = beatAt(grid, h.t);
				return u >= u0 - .05 && u < u1 - .05;
			}).length;
			roles.push({
				ch,
				role: n ? "drums" : "rest",
				voices: [],
				notes: n,
				range: null
			});
			continue;
		}
		const ns = by[ch].filter((n) => {
			const u = beatAt(grid, n.t);
			return u >= u0 - .05 && u < u1 - .05;
		});
		let sounding = 0;
		for (const n of by[ch]) {
			const s = beatAt(grid, n.t), e = beatAt(grid, n.t + n.d);
			sounding += Math.max(0, Math.min(e, u1) - Math.max(s, u0));
		}
		const voices = [...new Set(ns.map((n) => n.voice))].sort((x, y) => x - y);
		const range = ns.length ? [Math.min(...ns.map((n) => n.p)), Math.max(...ns.map((n) => n.p))] : null;
		const base = {
			ch,
			role: "rest",
			voices: ch < 6 || ch === 9 ? voices : [],
			notes: ns.length,
			range
		};
		roles.push(base);
		if (sounding < .1 * (u1 - u0) && ns.length < bars || ns.length < 2 && sounding < .5 * (u1 - u0)) continue;
		const cp = copies.find((c) => c.ch === ch);
		if (cp && activeInRange(by[cp.of], grid, u0, u1)) {
			base.role = cp.kind;
			base.of = cp.of;
			continue;
		}
		if (ch === 9) {
			base.role = ns.length / bars >= 1 ? "drums" : "samples";
			continue;
		}
		const ps = ns.map((n) => n.p).sort((x, y) => x - y), durs = ns.map((n) => n.d).sort((x, y) => x - y), med = ps.length ? ps[ps.length >> 1] : 0, medDur = durs.length ? beatAt(grid, ns[0].t + durs[durs.length >> 1]) - beatAt(grid, ns[0].t) : 0;
		const seqs = /* @__PURE__ */ new Map(), pcsPerBar = /* @__PURE__ */ new Map();
		let leaps = 0;
		ns.forEach((n, i) => {
			const bar = Math.floor((beatAt(grid, n.t) + .05) / bpb);
			seqs.set(bar, (seqs.get(bar) || "") + Math.round(n.p) + ",");
			let s = pcsPerBar.get(bar);
			if (!s) pcsPerBar.set(bar, s = /* @__PURE__ */ new Set());
			s.add(Math.round(n.p));
			if (i) leaps += Math.abs(Math.round(n.p) - Math.round(ns[i - 1].p));
		});
		let rep = 0, reps = 0;
		for (const [bar, s] of seqs) {
			if (!seqs.has(bar - 1) && !seqs.has(bar - 2)) continue;
			reps++;
			if (seqs.get(bar - 1) === s || seqs.get(bar - 2) === s) rep++;
		}
		const distinctPerBar = pcsPerBar.size ? [...pcsPerBar.values()].reduce((x, s) => x + s.size, 0) / pcsPerBar.size : 0;
		feats.push({
			ch,
			med,
			medDur,
			perBar: ns.length / bars,
			distinctPerBar,
			leap: ns.length > 1 ? leaps / (ns.length - 1) : 0,
			rep: reps ? rep / reps : 0,
			distinct: new Set(ps.map(Math.round)).size
		});
	}
	const byCh = new Map(roles.map((r) => [r.ch, r]));
	const open = new Set(feats.map((f) => f.ch));
	const low = [...feats].sort((x, y) => x.med - y.med)[0];
	if (low && low.med < 55) {
		const r = byCh.get(low.ch);
		r.role = "bass";
		r.sustained = low.medDur >= 2;
		open.delete(low.ch);
	}
	for (const f of feats) {
		if (!open.has(f.ch)) continue;
		const r = byCh.get(f.ch);
		if (f.perBar >= 6 && f.distinctPerBar <= 5 && f.leap >= 2.5) r.role = "arpeggio";
		else if (f.rep >= .6 && f.distinct <= 4 && f.perBar >= 2) r.role = "ostinato";
		else if (f.medDur >= 2 && f.perBar <= 1.5) r.role = "pad";
		else continue;
		open.delete(f.ch);
	}
	const mel = feats.filter((f) => open.has(f.ch) && f.distinct >= 3 && f.perBar >= .5).sort((x, y) => y.med - x.med)[0];
	if (mel) {
		byCh.get(mel.ch).role = "melody";
		open.delete(mel.ch);
	}
	for (const ch of open) byCh.get(ch).role = "counter";
	return roles;
}
function activeInRange(notes, grid, u0, u1) {
	for (const n of notes) {
		const u = beatAt(grid, n.t);
		if (u >= u0 - .05 && u < u1 - .05) return true;
	}
	return false;
}
/** Similarity of two sections (0–1): per-channel pitch content and rhythm, and chords. */
function sectionSimilarity(by, chords, grid, A, B) {
	const bpb = grid.beatsPerBar;
	const prof = (ch, [a, b]) => {
		const v = /* @__PURE__ */ new Float64Array(13);
		for (const n of by[ch]) {
			const u = beatAt(grid, n.t);
			if (u < a * bpb - .05 || u >= b * bpb - .05) continue;
			v[pcOf(n.p)] += Math.min(n.d, 2);
			v[12] += 1;
		}
		v[12] /= Math.max(1, b - a);
		return v;
	};
	let sum = 0, k = 0;
	for (let ch = 0; ch < 9; ch++) {
		const x = prof(ch, A), y = prof(ch, B);
		const ax = x.slice(0, 12).some((v) => v > 0), ay = y.slice(0, 12).some((v) => v > 0);
		if (!ax && !ay) continue;
		k++;
		if (!ax || !ay) continue;
		let dot = 0, nx = 0, ny = 0;
		for (let i = 0; i < 12; i++) {
			dot += x[i] * y[i];
			nx += x[i] * x[i];
			ny += y[i] * y[i];
		}
		const cos = dot / Math.sqrt(nx * ny), dens = Math.min(x[12], y[12]) / Math.max(x[12], y[12], 1e-9);
		sum += cos * (.6 + .4 * dens);
	}
	const chanSim = k ? sum / k : 1;
	const len = Math.min(A[1] - A[0], B[1] - B[0]) * bpb;
	const chordAt = (u) => chords.find((c) => c.start <= u + 1e-6 && c.end > u + 1e-6);
	let match = 0;
	for (let i = 0; i < len; i++) {
		const p = chordAt(A[0] * bpb + i), q = chordAt(B[0] * bpb + i);
		if (p && q && p.root === q.root && p.quality === q.quality) match++;
	}
	const chordSim = len ? match / len : 0;
	return .7 * chanSim + .3 * chordSim;
}
var fmtLag = (beats) => {
	const s = beats * 4;
	if (Math.abs(s - Math.round(s)) < .05) {
		const n = Math.round(s);
		return n === 0 ? "in unison" : `${n}/16`;
	}
	return `${beats.toFixed(2)} beats`;
};
/**
* Analyses a whole song. Pass scans you already have to skip rescanning.
*
* @param song a parsed register log (`parseSong` from `@opna/formats`), with `loopIdx` and `loopT` if known
*/
function analyseSong(song, pre = {}) {
	const fm = pre.fm ?? scanFM(song), ssg = pre.ssg ?? (song.kind === "psg" || song.kind === "opn" || song.kind === "opna" ? scanSSG(song) : []), adp = pre.adp ?? scanADPCM(song), tempo = pre.tempo !== void 0 ? pre.tempo : analyseTempo(song, ssg);
	const by = collectNotes(fm.voices, ssg, adp), { hits, pan, ch3 } = scanRegisters(song), grid = buildGrid(by.flat(), hits, tempo, song.dur), bpb = grid.beatsPerBar;
	const copies = findCopies(by, grid), copied = new Set(copies.map((c) => c.ch));
	const harmonyNotes = by.slice(0, 9).flatMap((a, ch) => copied.has(ch) ? [] : a);
	const rawChords = detectChords(harmonyNotes, grid);
	const prof = /* @__PURE__ */ new Float64Array(12);
	for (const n of harmonyNotes) prof[pcOf(n.p)] += Math.min(n.d, 4) * (1 + .5 * Math.max(0, Math.min(1, (60 - n.p) / 24)));
	const keys = estimateKeys(prof), k = keys[0], flats = prefersFlats(k.tonic, k.mode), keyName = (x) => `${pcName(x.tonic, flats)} ${x.mode}`;
	const fit = fitScale(prof, k.tonic);
	const chords = rawChords.map((c) => {
		const q = qualityById.get(c.quality);
		return {
			...c,
			name: c.root < 0 ? "N.C." : chordName({
				root: c.root,
				quality: q,
				bass: c.bass
			}, flats),
			roman: c.root < 0 ? "" : romanNumeral({
				root: c.root,
				quality: q
			}, k.tonic)
		};
	});
	const rootTime = /* @__PURE__ */ new Float64Array(12);
	for (const c of chords) if (c.root >= 0) rootTime[c.root] += c.end - c.start;
	const centrePc = rootTime.indexOf(Math.max(...rootTime));
	const lens = chords.filter((c) => c.root >= 0).map((c) => c.end - c.start).sort((a, b) => a - b);
	const F = barFeatures(by, hits, grid), bounds = findBoundaries(F, rawChords, bpb), sections = [];
	const spans = bounds.slice(0, -1).map((b, i) => [b, bounds[i + 1]]);
	const letters = [];
	let nextLetter = 0;
	spans.forEach((sp, i) => {
		let label = "", similarity;
		let best = -1, bestSim = 0;
		for (let j = 0; j < i; j++) {
			if (letters[j] === "Intro") continue;
			const s = sectionSimilarity(by, rawChords, grid, spans[j], sp);
			if (s > bestSim) {
				bestSim = s;
				best = j;
			}
		}
		const active = (s) => {
			let n = 0;
			for (let ch = 0; ch < 11; ch++) if (activeIn(F, ch, s[0], s[1])) n++;
			return n;
		};
		if (i === 0 && spans.length > 2 && active(sp) < active(spans[1])) label = "Intro";
		else if (best >= 0 && bestSim >= .88) {
			label = letters[best].replace(/′+$/, "");
			similarity = bestSim;
		} else if (best >= 0 && bestSim >= .7) {
			const root = letters[best].replace(/′+$/, ""), primes = letters.filter((l) => l.replace(/′+$/, "") === root).length;
			label = root + "′".repeat(primes);
			similarity = bestSim;
		} else label = String.fromCharCode(65 + nextLetter++);
		letters.push(label);
		const roles = rolesFor(by, hits, copies, grid, sp[0], sp[1]);
		sections.push({
			label,
			startBar: sp[0],
			endBar: sp[1],
			t: timeAtBeat(grid, sp[0] * bpb),
			tEnd: timeAtBeat(grid, sp[1] * bpb),
			roles,
			changes: [],
			harmonicRhythm: medianChordLen(rawChords, sp[0] * bpb, sp[1] * bpb),
			similarity
		});
	});
	for (let i = 1; i < sections.length; i++) {
		const P = sections[i - 1], S = sections[i], ch = [];
		for (let c = 0; c < 11; c++) {
			const a = P.roles[c], b = S.roles[c], lab = CHANNEL_LABELS[c];
			if (a.role === "rest" && b.role !== "rest") ch.push(`${lab} enters (${ROLE_NAMES[b.role].toLowerCase()})`);
			else if (a.role !== "rest" && b.role === "rest") ch.push(`${lab} drops out`);
			else if (a.role !== b.role) ch.push(`${lab}: ${ROLE_NAMES[a.role].toLowerCase()} → ${ROLE_NAMES[b.role].toLowerCase()}`);
			if (c < 6 && a.voices.length && b.voices.length && b.voices.some((v) => !a.voices.includes(v))) ch.push(`${lab}: voice ${a.voices.join("/")} → ${b.voices.join("/")}`);
		}
		if (P.harmonicRhythm && S.harmonicRhythm && P.harmonicRhythm !== S.harmonicRhythm) ch.push(`Chords change every ${P.harmonicRhythm} → ${S.harmonicRhythm} beats`);
		S.changes = ch;
	}
	const channels = by.map((list, ch) => {
		if (ch === 10) return {
			ch,
			label: CHANNEL_LABELS[ch],
			kind: "rhy",
			notes: hits.length,
			range: null,
			pan: "C",
			voices: new Set(hits.map((h) => h.drum)).size
		};
		return {
			ch,
			label: CHANNEL_LABELS[ch],
			kind: channelKind(ch),
			notes: list.length,
			range: list.length ? [Math.min(...list.map((n) => n.p)), Math.max(...list.map((n) => n.p))] : null,
			pan: ch < 6 || ch === 9 ? summarisePan(list, pan[ch]) : "C",
			voices: new Set(list.map((n) => n.voice)).size
		};
	});
	const loopBar = song.loopIdx !== void 0 && song.loopIdx >= 0 && song.loopT !== void 0 ? barAt(grid, song.loopT) : null;
	const drumHits = DRUM_NAMES.map((_, d) => hits.filter((h) => h.drum === d).length);
	const techniques = findTechniques({
		by,
		copies,
		chords,
		sections,
		channels,
		grid,
		fm: fm.voices,
		ssg,
		adp,
		hits,
		ch3,
		key: k,
		fit,
		flats,
		loopBar,
		pan
	});
	return {
		grid,
		key: {
			...k,
			name: keyName(k),
			flats
		},
		keyAlternatives: keys.slice(1, 4).map((x) => ({
			name: keyName(x),
			r: x.r
		})),
		scale: {
			collection: `${pcName(fit.ionian, flats)} major`,
			mode: fit.mode,
			coverage: fit.coverage
		},
		centre: {
			pc: centrePc,
			name: pcName(centrePc, flats)
		},
		chords,
		harmonicRhythm: lens.length ? lens[lens.length >> 1] : 0,
		sections,
		channels,
		copies,
		techniques,
		loopBar,
		drumHits,
		notes: by
	};
}
var barsOf = (secs) => {
	const parts = secs.map((s) => `${s.startBar + 1}–${s.endBar}`);
	return parts.length > 3 ? `${parts.slice(0, 3).join(", ")}…` : parts.join(", ");
};
function findTechniques(x) {
	const T = [], L = CHANNEL_LABELS, name = (pc) => pcName(pc, x.flats);
	for (const c of x.copies) {
		const pans = `${x.channels[c.of].pan} / ${x.channels[c.ch].pan}`;
		const wide = x.channels[c.of].pan !== x.channels[c.ch].pan;
		if (c.kind === "echo") T.push({
			id: "echo",
			title: `Software echo: ${L[c.ch]} repeats ${L[c.of]}`,
			detail: `Delays ${c.lags.map((l) => `${fmtLag(l.beats)} (${Math.round(l.share * 100)}%)`).join(", ")}${c.detuneCents ? `, detuned ${c.detuneCents > 0 ? "+" : ""}${c.detuneCents} cents` : ""}. The chip has no delay effect, so a spare channel replays the line later, usually quieter.${wide ? ` Pan ${pans}.` : ""}`
		});
		else if (Math.abs(c.detuneCents) >= 3) T.push({
			id: "chorus",
			title: `Detuned double (chorus): ${L[c.ch]} + ${L[c.of]}`,
			detail: `${L[c.ch]} plays ${L[c.of]}'s notes ${c.detuneCents > 0 ? "+" : ""}${c.detuneCents} cents off, so the two beat against each other like a chorus effect.${wide ? ` Panned ${pans} for stereo width.` : ""}`
		});
		else T.push({
			id: "double",
			title: `Unison double: ${L[c.ch]} + ${L[c.of]}`,
			detail: `Same notes on two channels for weight${wide ? `, panned ${pans}` : ""}${x.fm.length ? "; often with a different voice to thicken the timbre" : ""}.`
		});
	}
	for (const ch of x.channels) if (ch.pan === "moving" && ch.notes) T.push({
		id: "autopan",
		title: `Auto-pan on ${ch.label}`,
		detail: "The output side (L, R, both) changes during the song."
	});
	for (const role of ["arpeggio", "ostinato"]) {
		const where = /* @__PURE__ */ new Map();
		for (const s of x.sections) for (const r of s.roles) if (r.role === role) where.set(r.ch, [...where.get(r.ch) || [], s]);
		for (const [ch, secs] of where) T.push({
			id: role,
			title: `${role === "arpeggio" ? "Arpeggio" : "Ostinato"} on ${L[ch]}`,
			detail: role === "arpeggio" ? `Fast broken chords (bars ${barsOf(secs)}): one channel spells out a whole chord, the classic chiptune way to get harmony from few voices.` : `A short figure repeated bar after bar (bars ${barsOf(secs)}).`
		});
	}
	const C = x.chords.filter((c) => c.root >= 0), pairs = C.slice(1).map((c, i) => [C[i], c]);
	if (x.loopBar !== null && C.length > 1) {
		const first = C.find((c) => c.end > x.loopBar * x.grid.beatsPerBar);
		if (first) pairs.push([C[C.length - 1], first]);
	}
	const seen = /* @__PURE__ */ new Set();
	for (const [a, b] of pairs) {
		const qa = qualityById.get(a.quality), qb = qualityById.get(b.quality), up = ((b.root - a.root) % 12 + 12) % 12;
		if (a.quality === b.quality && a.root !== b.root && !qa.basic) {
			const key = `planing ${a.name} ${b.name}`;
			if (!seen.has(key)) {
				seen.add(key);
				const step = Math.min(up, 12 - up);
				T.push({
					id: "planing",
					title: `Planing: ${a.name} → ${b.name}`,
					detail: `The same ${a.quality || "major"} chord shape moved ${step === 1 ? "a half step" : step === 2 ? "a whole step" : `${step} semitones`} ${up <= 6 ? "up" : "down"}, not following one scale (as in Debussy or modal jazz).`
				});
			}
		}
		if (qa.minor && up === 5 && !qb.minor && [
			"",
			"7",
			"9",
			"7sus4",
			"9sus4",
			"6",
			"5",
			"add9"
		].includes(b.quality)) {
			const key = `iiV ${a.root} ${b.root}`;
			if (!seen.has(key)) {
				seen.add(key);
				T.push({
					id: "ii-V",
					title: `ii–V: ${a.name} → ${b.name}`,
					detail: `Points to ${name((b.root + 5) % 12)} as the next chord.`
				});
			}
		}
		if ((b.root - a.root + 12) % 12 === 5 && ["7", "9"].includes(a.quality)) {
			const key = `VI ${a.root}`;
			if (!seen.has(key)) {
				seen.add(key);
				T.push({
					id: "V-I",
					title: `Dominant resolution: ${a.name} → ${b.name}`,
					detail: "A dominant seventh falling a fifth."
				});
			}
		}
	}
	for (let i = 0; i < C.length;) {
		let j = i;
		const names = /* @__PURE__ */ new Set();
		while (j < C.length && C[j].bass === C[i].bass && C[i].bass >= 0) names.add(C[j++].name.split("/")[0]);
		if (names.size >= 3) T.push({
			id: "pedal",
			title: `Pedal point on ${name(C[i].bass)}`,
			detail: `Bars ${Math.floor(C[i].start / x.grid.beatsPerBar) + 1}–${Math.ceil(C[j - 1].end / x.grid.beatsPerBar)}: the bass holds while ${names.size} chords change above it.`
		});
		i = Math.max(j, i + 1);
	}
	for (let i = 1; i < x.sections.length; i++) {
		const a = x.sections[i - 1].harmonicRhythm, b = x.sections[i].harmonicRhythm;
		if (a && b && Math.max(a, b) >= 2 * Math.min(a, b)) T.push({
			id: "harmonic-rhythm",
			title: `Harmonic rhythm ${b < a ? "speeds up" : "slows down"} at bar ${x.sections[i].startBar + 1}`,
			detail: `Chords change every ${a} beats, then every ${b}${b < a ? ": a common way to build tension before a loop or climax" : ""}.`
		});
	}
	const melNotes = [];
	for (const s of x.sections) for (const r of s.roles) if (r.role === "melody") for (const n of x.by[r.ch]) {
		const u = beatAt(x.grid, n.t);
		if (u >= s.startBar * x.grid.beatsPerBar - .05 && u < s.endBar * x.grid.beatsPerBar - .05) melNotes.push(n);
	}
	if (melNotes.length >= 8) {
		const prof = /* @__PURE__ */ new Float64Array(12);
		for (const n of melNotes) prof[pcOf(n.p)] += Math.min(n.d, 2);
		const pen = fitPentatonic(prof);
		if (pen.coverage >= .9) T.push({
			id: "pentatonic",
			title: `Pentatonic melody (${name(pen.root)} major pentatonic)`,
			detail: `${Math.round(pen.coverage * 100)}% of the melody uses those five notes (${[
				0,
				2,
				4,
				7,
				9
			].map((i) => name((pen.root + i) % 12)).join(" ")}); pentatonic lines float over changing chords without clashing hard.`
		});
	}
	if (x.fit.mode && x.fit.mode !== "Ionian" && x.fit.mode !== "Aeolian" && x.fit.coverage >= .85) T.push({
		id: "modal",
		title: `Modal colour: ${name(x.key.tonic)} ${x.fit.mode}`,
		detail: `${Math.round(x.fit.coverage * 100)}% of the notes fit the ${name(x.fit.ionian)} major collection, heard from ${name(x.key.tonic)}.`
	});
	const drums = x.hits.length;
	if (drums) T.push({
		id: "rhythm-unit",
		title: "Rhythm unit drums",
		detail: DRUM_NAMES.map((d, i) => [d, x.hits.filter((h) => h.drum === i).length]).filter(([, n]) => n).map(([d, n]) => `${d} ×${n}`).join(", ")
	});
	if (x.adp.length) T.push({
		id: "adpcm",
		title: `ADPCM samples (${x.adp.length})`,
		detail: `${x.adp.reduce((s, a) => s + a.count, 0)} plays.`
	});
	const noisy = x.ssg.filter((v) => {
		for (let i = 3; i < v.f.length; i += 5) if (v.f[i]) return true;
		return false;
	});
	if (noisy.length) T.push({
		id: "ssg-noise",
		title: "SSG noise",
		detail: `${noisy.length} SSG instruments use the noise generator (hats, snares, effects).`
	});
	if (!drums && !x.adp.length && !noisy.length) T.push({
		id: "no-drums",
		title: "No percussion",
		detail: "Neither the rhythm unit, ADPCM nor SSG noise is used: rhythm comes from the notes alone."
	});
	const hw = x.ssg.filter((v) => v.hw);
	if (hw.length) T.push({
		id: "ssg-envelope",
		title: "SSG hardware envelope",
		detail: `${hw.length} instruments use the envelope generator (buzz bass or fast decays).`
	});
	if (x.ssg.length >= 8 && !hw.length) T.push({
		id: "ssg-software-envelope",
		title: "SSG software envelopes",
		detail: `${x.ssg.length} distinct SSG volume shapes: the driver rewrites each note's level every tick for fades and accents.`
	});
	const vib = x.fm.filter((v) => v.lfo & 8 && v.pms), trem = x.fm.filter((v) => v.lfo & 8 && v.ams && v.ops.some((o) => o.am)), seg = x.fm.filter((v) => v.ops.some((o) => o.ssg & 8));
	if (vib.length) T.push({
		id: "vibrato",
		title: "LFO vibrato",
		detail: `FM voices ${vib.map((v) => v.n).join(", ")}.`
	});
	if (trem.length) T.push({
		id: "tremolo",
		title: "LFO tremolo",
		detail: `FM voices ${trem.map((v) => v.n).join(", ")}.`
	});
	if (seg.length) T.push({
		id: "ssg-eg",
		title: "SSG-EG envelopes on FM",
		detail: `FM voices ${seg.map((v) => v.n).join(", ")}.`
	});
	if (x.ch3) T.push({
		id: "ch3",
		title: "CH3 special mode",
		detail: "FM3 runs its four operators at separate pitches."
	});
	return T;
}
/** Lead-sheet line for a range of bars: chords per bar, '%' for a repeat. */
function leadSheet(a, startBar, endBar, perLine = 4) {
	const lines = [];
	let line = "|", prev = "";
	for (let bar = startBar; bar < endBar; bar++) {
		const cell = chordsInBar(a, bar).map((c) => c.name).join(" ") || "N.C.";
		line += ` ${cell === prev ? "%" : cell} |`;
		prev = cell;
		if ((bar - startBar + 1) % perLine === 0 || bar === endBar - 1) {
			lines.push(line);
			line = "|";
		}
	}
	return lines.join("\n");
}
var mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
/** The analysis as Markdown. */
function formatSongAnalysis(a, title = "Song analysis") {
	const L = CHANNEL_LABELS, o = [];
	o.push(`# ${title}`, "");
	o.push(`- **Key:** ${a.key.name} (r = ${a.key.r.toFixed(2)}; also ${a.keyAlternatives.map((k) => k.name).join(", ")})`, `- **Scale:** ${a.scale.collection} collection${a.scale.mode ? `, ${a.key.name.split(" ")[0]} ${a.scale.mode}` : ""} (${Math.round(a.scale.coverage * 100)}% of notes)`, `- **Tonal centre (longest chord root):** ${a.centre.name}`, `- **Tempo:** ${a.grid.bpm ? `${Math.round(a.grid.bpm * 10) / 10} BPM` : "unknown"}, ${a.grid.beatsPerBar}/4, ${a.grid.bars} bars${a.loopBar !== null ? `, loops from bar ${a.loopBar + 1}` : ""}`, `- **Harmonic rhythm:** a chord every ${a.harmonicRhythm} beats (median)`, "");
	o.push("## Form", "", "| Section | Bars | Time | Changes |", "|---|---|---|---|");
	for (const s of a.sections) o.push(`| ${s.label} | ${s.startBar + 1}–${s.endBar} | ${mmss(s.t)}–${mmss(s.tEnd)} | ${s.changes.join("; ") || "—"} |`);
	o.push("", "## Chord progression", "");
	for (const s of a.sections) o.push(`**${s.label}** (bars ${s.startBar + 1}–${s.endBar})`, "```", leadSheet(a, s.startBar, s.endBar), "```");
	const romans = [];
	for (const c of a.chords) if (c.root >= 0 && romans[romans.length - 1] !== c.roman) romans.push(c.roman);
	o.push(`Roman numerals in ${a.key.name}: ${romans.slice(0, 32).join(" – ")}${romans.length > 32 ? " …" : ""}`, "");
	o.push("## Arrangement", "", `| Channel | ${a.sections.map((s) => s.label).join(" | ")} | Pan |`, `|---|${a.sections.map(() => "---|").join("")}---|`);
	for (let ch = 0; ch < 11; ch++) {
		if (!a.channels[ch].notes) continue;
		const cells = a.sections.map((s) => {
			const r = s.roles[ch];
			if (r.role === "rest") return "—";
			return ROLE_NAMES[r.role] + (r.of !== void 0 ? ` of ${L[r.of]}` : "") + (r.sustained ? " (held)" : "") + (r.voices.length && ch < 6 ? ` · v${r.voices.join("/")}` : "");
		});
		o.push(`| ${L[ch]} | ${cells.join(" | ")} | ${a.channels[ch].pan} |`);
	}
	o.push("", "## Techniques", "");
	for (const t of a.techniques) o.push(`- **${t.title}.** ${t.detail}`);
	o.push("", "_Read from the register log; chord names, key and sections are estimates._");
	return o.join("\n");
}
// src/midi.ts
/**
* Standard MIDI File export tuned for the Casio WK-1800 / WK-1600 / WK-1630 used as a
* 16-channel GM sound module (and the WK-1800 Composer app, which imports these files).
*
* - Format 0, 480 PPQ, one tempo: the beat grid is mapped onto the bar lines, so the file
*   edits cleanly (bars line up) and the keyboard's floppy player accepts it.
* - Every chip channel keeps its own MIDI channel: FM1–6 → 1–6, SSG A–C → 7–9,
*   drums (rhythm unit, drum-like ADPCM samples, SSG noise) → 10, other ADPCM → 11.
* - Each FM voice / SSG instrument / ADPCM sample is matched to a keyboard tone from its
*   envelope, brightness and the part it plays (bass, pad, melody…). A voice change
*   mid-song is a bank select + program change on the same channel; the app splits it
*   onto a free channel when imported.
* - Levels become velocities (carrier TL, SSG volume, rhythm and ADPCM levels); level
*   moves inside notes (SSG software envelopes, FM volume changes) become expression (CC11).
* - Pitch moves inside notes (driver vibrato, slides) become pitch bend (range ±2);
*   a channel's constant detune (chorus doubles) becomes fine tune (RPN 1).
* - Pan L / R / both becomes CC10; FM LFO vibrato depth (PMS) becomes CC1.
* - One DSP effect for the whole song (system exclusive F0 44 0B 09 xx F7), as the keyboard has one.
*/
var MIDI_PPQ = 480;
var DRUM = 9;
var ADPCM_MIDI = 10;
/** Keyboard tone numbers (panel numbers; 0–127 are the GM programs) used by the matcher. */
var WK1800_TONES = {
	4: "Electric Piano 1",
	5: "Electric Piano 2",
	6: "Harpsichord",
	7: "Clavi",
	8: "Celesta",
	9: "Glockenspiel",
	12: "Marimba",
	13: "Xylophone",
	14: "Tubular Bells",
	16: "Drawbar Organ",
	33: "Electric Bass (finger)",
	38: "Synth Bass 1",
	39: "Synth Bass 2",
	48: "String Ensemble 1",
	50: "Synth Strings 1",
	52: "Choir Aahs",
	55: "Orchestra Hit",
	62: "Synth Brass 1",
	73: "Flute",
	80: "Lead 1 (Square)",
	81: "Lead 2 (Sawtooth)",
	89: "Pad 2 (Warm)",
	192: "Standard Set"
};
/** GM drum keys for the rhythm unit: BD, SD, TOP, HH, TOM, RIM. */
var RHYTHM_KEYS = [
	36,
	38,
	49,
	42,
	45,
	37
];
var clamp$2 = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
/** Level in dB (0 = full) → velocity or CC on the GM 40·log10 curve. */
var dbTo127 = (db, floor = 1) => clamp$2(Math.round(127 * Math.pow(10, db / 40)), floor, 127);
var median$2 = (a) => {
	if (!a.length) return 0;
	const s = [...a].sort((x, y) => x - y);
	return s[s.length >> 1];
};
/** Time to fall 96 dB at an envelope rate (0–31), roughly. */
var fall96 = (rate) => rate <= 0 ? 1e400 : 68e-5 * Math.pow(2, (63 - 2 * rate) / 4);
/** Attenuation of an operator `t` seconds after key-on (decay, then sustain). */
function dbAfter(o, t) {
	const slDb = o.sl === 15 ? 93 : o.sl * 3;
	const t1 = fall96(o.dr) * slDb / 96;
	if (t < t1) return 96 * t / fall96(o.dr);
	return Math.min(96, slDb + 96 * (t - t1) / fall96(o.sr));
}
/** Matches an FM voice to a keyboard tone. */
function fmTone(V, role, medianPitch) {
	const car = V.ops.filter((o) => o.car), mod = V.ops.filter((o) => !o.car);
	const main = car.reduce((a, b) => b.tl < a.tl ? b : a);
	const perc = dbAfter(main, .6) >= 15, short = dbAfter(main, .25) >= 30, slow = Math.min(...car.map((o) => o.ar)) < 18, bright = mod.some((o) => o.tl < 22) || V.fb >= 6, mellow = mod.every((o) => o.tl >= 35) && V.fb <= 3, ratio = (o) => (o.ml || .5) / (main.ml || .5), bell = mod.some((o) => o.tl < 40 && (ratio(o) >= 3.5 || Math.abs(ratio(o) - Math.round(ratio(o))) > .2));
	if (role === "bass" || medianPitch < 48) return perc ? bright ? 38 : 33 : 39;
	if (perc) {
		if (bell) return medianPitch >= 72 ? 9 : medianPitch < 60 ? 14 : 8;
		if (short && medianPitch >= 60) return bright ? 13 : 12;
		if (V.fb >= 6) return 7;
		return mellow ? 4 : 5;
	}
	if (V.alg === 7) return 16;
	if (slow) return bright ? 50 : 89;
	if (role === "pad") return bright ? 48 : 89;
	if (bright) return V.alg >= 4 ? 62 : 81;
	if (mellow) return 73;
	return 80;
}
/**
* Octaves an FM voice sounds above its F-number pitch: its loudest carriers' frequency
* multiplier (ML 0 = ½), kept within the keyboard's range.
*/
function fmOctaveShift(V, medianPitch) {
	const car = V.ops.filter((o) => o.car), loud = Math.min(...car.map((o) => o.tl)), mul = Math.min(...car.filter((o) => o.tl <= loud + 6).map((o) => o.ml || .5));
	let shift = 12 * Math.round(Math.log2(mul));
	while (medianPitch + shift > 96 && shift > -24) shift -= 12;
	while (medianPitch + shift < 24 && shift < 36) shift += 12;
	return shift;
}
/** GM drum key for a short ADPCM sample, from its zero-crossing rate and length. */
function adpcmDrumKey(V) {
	const pcm = decodeADPCM(V.data), rate = V.rate || 16e3, dur = pcm.length / rate, n = Math.min(pcm.length, Math.round(rate * .1));
	let z = 0, e = 0;
	for (let i = 1; i < n; i++) {
		const w = Math.abs(pcm[i]);
		e += w;
		if (pcm[i] >= 0 !== pcm[i - 1] >= 0) z += w;
	}
	const zcr = e ? z / e : 0;
	if (zcr < .035) return dur > .25 ? 36 : 36;
	if (zcr < .07) return dur > .25 ? 45 : 36;
	if (zcr < .25) return 38;
	return dur > .35 ? 49 : dur > .15 ? 46 : 42;
}
var isDrumSample = (V) => {
	const dur = V.data.length * 2 / (V.rate || 16e3);
	const ps = V.notes.map((n) => n.p);
	return dur < .7 && (ps.length < 2 || Math.max(...ps) - Math.min(...ps) < 1);
};
/** Level and pitch history of the chip, from the register writes. */
function readRegisters(song) {
	const R = /* @__PURE__ */ new Uint8Array(512), T = song.times, C = song.cmds, fmRate = song.clock / (72 * song.pd), ssgClk = song.clock * 2 / (4 * song.pd);
	/** Per chip channel (0–9): [time, dB] whenever the level changes. */
	const level = Array.from({ length: 10 }, () => []);
	/** Per FM / SSG channel: [time, fractional pitch]. */
	const pitch = Array.from({ length: 9 }, () => []);
	/** Per channel: [time, 0 off | 1 R | 2 L | 3 both]. */
	const pan = Array.from({ length: 10 }, () => []);
	/** SSG mixer per channel: [time, tone on, noise on, noise period]. */
	const mix = [
		[],
		[],
		[]
	];
	const hits = [];
	const push = (a, x) => {
		const last = a[a.length - 1];
		if (!last || last.slice(1).some((v, k) => v !== x[k + 1])) a.push(x);
	};
	const fmDb = (ch) => {
		const b = ch >= 3 ? 256 : 0, cc = ch % 3, car = CARRIERS[R[b + 176 + cc] & 7];
		let tl = 127;
		for (const k of car) tl = Math.min(tl, R[b + 64 + SLOT_OFFSETS[k] + cc] & 127);
		return -.75 * tl;
	};
	const fmPitch = (ch) => {
		const b = ch >= 3 ? 256 : 0, cc = ch % 3, hi = R[b + 164 + cc], fn = R[b + 160 + cc] | (hi & 7) << 8;
		return fn ? 69 + 12 * Math.log2(fn * fmRate * Math.pow(2, (hi >> 3 & 7) - 1) / 1048576 / 440) : null;
	};
	for (let i = 0; i < T.length; i++) {
		const c = C[i], port = c >> 16 & 1, a = c >> 8 & 255, v = c & 255, t = T[i];
		R[port * 256 + a] = v;
		if (!port && a < 16) {
			if (a < 6) {
				const ch = a >> 1, tp = Math.max(1, R[ch * 2] | (R[ch * 2 + 1] & 15) << 8);
				push(pitch[6 + ch], [t, 69 + 12 * Math.log2(ssgClk / (16 * tp) / 440)]);
			} else if (a === 6 || a === 7) for (let ch = 0; ch < 3; ch++) push(mix[ch], [
				t,
				!(R[7] >> ch & 1),
				!(R[7] >> ch + 3 & 1),
				R[6] & 31
			]);
			else if (a >= 8 && a <= 10) {
				const L = v & 16 ? 15 : v & 15;
				push(level[6 + a - 8], [t, L ? 3 * (L - 15) - 6 : -96]);
			}
			continue;
		}
		if (!port && a === 16 && !(v & 128)) {
			for (let d = 0; d < 6; d++) if (v & 1 << d) hits.push({
				t,
				drum: d,
				db: -.75 * (63 - (R[17] & 63)) - .75 * (31 - (R[24 + d] & 31))
			});
			continue;
		}
		if (port && a === 11) {
			push(level[9], [t, v ? 20 * Math.log10(v / 255) : -96]);
			continue;
		}
		if (port && a === 1) {
			push(pan[9], [t, v >> 6]);
			continue;
		}
		if (port && song.kind !== "opna") continue;
		const cc = a & 3;
		if (cc === 3) continue;
		const ch = cc + port * 3;
		if (a >= 64 && a < 80 || a >= 176 && a <= 178) push(level[ch], [t, fmDb(ch)]);
		else if (a >= 160 && a <= 162) {
			const p = fmPitch(ch);
			if (p != null) push(pitch[ch], [t, p]);
		} else if (a >= 180 && a <= 182) push(pan[ch], [t, v >> 6]);
	}
	return {
		level,
		pitch,
		pan,
		mix,
		hits
	};
}
/** Value of a [time, value…] history at a time (the last change at or before it). */
function historyAt(h, t, fallback) {
	return at(h, t, fallback);
}
function at(h, t, fallback) {
	let lo = 0, hi = h.length - 1, r = -1;
	while (lo <= hi) {
		const m = lo + hi >> 1;
		if (h[m][0] <= t + 1e-6) {
			r = m;
			lo = m + 1;
		} else hi = m - 1;
	}
	return r < 0 ? fallback : h[r];
}
/** Changes strictly inside (t0, t1). */
function within(h, t0, t1) {
	const out = [];
	for (const x of h) if (x[0] > t0 + 1e-6 && x[0] < t1 - 1e-6) out.push(x);
	return out;
}
var varLen = (value) => {
	const b = [value & 127];
	for (let v = value >>> 7; v > 0; v >>>= 7) b.unshift(v & 127 | 128);
	return b;
};
var u32 = (n) => [
	n >>> 24 & 255,
	n >>> 16 & 255,
	n >>> 8 & 255,
	n & 255
];
var text = (s) => Array.from(new TextEncoder().encode(s));
var cc = (ch, c, v) => [
	176 | ch,
	c,
	clamp$2(Math.round(v), 0, 127)
];
var rpn = (ch, p, msb, lsb) => [
	cc(ch, 101, 0),
	cc(ch, 100, p),
	cc(ch, 6, msb),
	cc(ch, 38, lsb),
	cc(ch, 101, 127),
	cc(ch, 100, 127)
];
var bendMsg = (ch, semis) => {
	const v = clamp$2(Math.round(8192 + semis / 2 * 8192), 0, 16383);
	return [
		224 | ch,
		v & 127,
		v >> 7
	];
};
var toneMsgs = (ch, tone) => ch === DRUM ? [[192 | ch, Math.max(0, tone - 192)]] : [
	cc(ch, 0, tone < 128 ? 0 : tone < 192 ? 1 : tone < 200 ? 2 : 3),
	cc(ch, 32, 0),
	[192 | ch, tone & 127]
];
var PAN_VALUE = [
	64,
	127,
	0,
	64
];
/**
* Converts a parsed song and its analysis to a WK-1800 friendly Standard MIDI File.
* @param song the parsed register log (`parseSong`)
* @param a `analyseSong(song)`
*/
function exportMidiWK1800(song, a, opt = {}) {
	const fm = opt.fm ?? scanFM(song), ssg = opt.ssg ?? scanSSG(song), adp = opt.adp ?? scanADPCM(song), envelopes = opt.envelopes ?? true, bends = opt.bends ?? true, send = opt.effectSend ?? 40;
	const regs = readRegisters(song);
	const g = a.grid, bpb = g.beatsPerBar;
	const bpm = Math.round((g.bpm ?? 120) * 100) / 100;
	const firstT = Math.min(...a.notes.flat().map((n) => n.t), ...regs.hits.map((h) => h.t), song.dur);
	const b0 = Math.min(0, Math.floor(beatAt(g, firstT) / bpb) * bpb);
	const tick = (t) => Math.max(0, Math.round((beatAt(g, t) - b0) * 480));
	const roleAt = (ch, t) => {
		const s = a.sections.find((x) => t >= x.t - .02 && t < x.tEnd - .02) ?? a.sections[a.sections.length - 1];
		let r = s?.roles[ch];
		if (r && (r.role === "double" || r.role === "echo") && r.of !== void 0) r = s.roles[r.of];
		return r?.role ?? "melody";
	};
	const toneOf = /* @__PURE__ */ new Map();
	const voiceTone = (kind, n, notes) => {
		const key = `${kind}${n}`;
		const known = toneOf.get(key);
		if (known) return known;
		let tone, shift = 0;
		const roles = /* @__PURE__ */ new Map();
		for (const m of notes) {
			const r = roleAt(kind === "fm" ? m.ch : 6 + m.ch, m.t);
			roles.set(r, (roles.get(r) ?? 0) + 1);
		}
		const role = [...roles].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "melody";
		const raw = median$2(notes.map((m) => m.p));
		if (kind === "fm") {
			shift = fmOctaveShift(fm.voices[n - 1], raw);
			tone = fmTone(fm.voices[n - 1], role, raw + shift);
		} else {
			const med = raw;
			const I = ssg[n - 1];
			tone = I?.hw && (I.hw[0] & 15) >= 8 && (I.hw[0] & 2) === 0 ? 81 : role === "bass" || med < 45 ? 38 : 80;
		}
		const r = {
			tone,
			shift
		};
		toneOf.set(key, r);
		return r;
	};
	const noteTone = /* @__PURE__ */ new Map();
	const extra = [];
	const mainTone = [];
	for (let ch = 0; ch < 9; ch++) {
		const counts = /* @__PURE__ */ new Map();
		for (const n of a.notes[ch]) {
			const isFM = ch < 6;
			const V = isFM ? fm.voices[n.voice - 1] : ssg[n.voice - 1];
			if (!V) continue;
			const x = voiceTone(isFM ? "fm" : "ssg", n.voice, V.notes);
			noteTone.set(n, x);
			counts.set(x.tone, (counts.get(x.tone) ?? 0) + 1);
		}
		const sorted = [...counts].sort((x, y) => y[1] - x[1]);
		mainTone[ch] = sorted[0]?.[0] ?? 80;
		for (const [tone, notes] of sorted.slice(1)) extra.push({
			ch,
			tone,
			notes
		});
	}
	const kept = new Set(extra.sort((x, y) => y.notes - x.notes).slice(0, Math.max(0, 6 - (a.notes[9].some((n) => adp[n.voice - 1] && !isDrumSample(adp[n.voice - 1])) ? 1 : 0))).map((x) => `${x.ch}:${x.tone}`));
	const toneFor = (ch, n) => {
		const x = noteTone.get(n);
		return x.tone === mainTone[ch] || kept.has(`${ch}:${x.tone}`) ? x : {
			tone: mainTone[ch],
			shift: x.shift
		};
	};
	const ev = [];
	const add = (t, rank, data) => ev.push({
		tick: typeof t === "number" ? t : 0,
		rank,
		data
	});
	const plans = /* @__PURE__ */ new Map();
	const plan = (midi) => {
		let p = plans.get(midi);
		if (!p) plans.set(midi, p = {
			midi,
			sources: [],
			tones: [],
			notes: 0,
			tune: 0,
			pan: 64,
			modulation: 0
		});
		return p;
	};
	const useTone = (p, tone, from) => {
		let x = p.tones.find((y) => y.tone === tone);
		if (!x) p.tones.push(x = {
			tone,
			name: WK1800_TONES[tone] ?? `Tone ${tone}`,
			notes: 0,
			from: []
		});
		x.notes++;
		if (!x.from.includes(from)) x.from.push(from);
		p.notes++;
	};
	const drumNote = (t, key, db, d = .1, from = "Rhythm") => {
		const p = plan(DRUM);
		if (!p.sources.includes(from)) p.sources.push(from);
		useTone(p, 192, from);
		const k = tick(t);
		add(k, 2, [
			153,
			key,
			dbTo127(db, 20)
		]);
		add(Math.max(k + 30, tick(t + d)), 0, [
			137,
			key,
			0
		]);
	};
	for (let ch = 0; ch < 9; ch++) {
		const notes = a.notes[ch];
		if (!notes.length) continue;
		const isFM = ch < 6, midi = ch, p = plan(midi), label = CHANNEL_LABELS[ch], panH = regs.pan[ch], lvl = regs.level[ch], pit = regs.pitch[ch];
		p.sources.push(label);
		const tune = median$2(notes.map((n) => n.p - Math.round(n.p)));
		const tuneSemis = Math.abs(tune) * 100 >= 3 ? tune : 0;
		p.tune = Math.round(tuneSemis * 100);
		if (isFM) {
			const pms = median$2(notes.map((n) => fm.voices[n.voice - 1]?.pms ?? 0));
			p.modulation = fm.voices.some((V) => V.lfo & 8) ? [
				0,
				8,
				16,
				26,
				40,
				56,
				76,
				100
			][pms] : 0;
		}
		let curTone = -1, lastMod = p.modulation, lastBend = 0, lastExpr = 127, lastPan = -1, lastExprTick = -1;
		const varies = envelopes && notes.some((n) => within(lvl, n.t, n.t + n.d).some(([, db]) => Math.abs(db - at(lvl, n.t, [0, 0])[1]) > 1.5));
		for (const n of notes) {
			const panV = at(panH, n.t, [0, 3])[1];
			if (panV === 0) continue;
			const k0 = tick(n.t), k1 = Math.max(k0 + 1, tick(n.t + n.d));
			if (!isFM) {
				const [, tone, noise, per] = at(regs.mix[ch - 6], n.t + .002, [
					0,
					true,
					false,
					0
				]);
				if (noise && !tone) {
					drumNote(n.t, per < 8 ? 42 : per < 18 ? 38 : 36, at(lvl, n.t + .005, [0, 0])[1], Math.min(n.d, .3), label + " noise");
					continue;
				}
			}
			if (!noteTone.has(n)) continue;
			const { tone, shift } = toneFor(ch, n);
			if (tone !== curTone) {
				for (const m of toneMsgs(midi, tone)) add(k0, 1, m);
				curTone = tone;
			}
			useTone(p, tone, `${label} ${isFM ? "voice" : "inst"} ${n.voice}`);
			const pv = PAN_VALUE[panV];
			if (pv !== lastPan) {
				if (lastPan < 0) p.pan = pv;
				else add(k0, 1, cc(midi, 10, pv));
				lastPan = pv;
			}
			const start = at(lvl, n.t + .003, [0, 0]);
			const moves = within(lvl, n.t + .003, n.t + n.d);
			const peak = Math.max(start[1], ...moves.map((m) => m[1]));
			const vel = dbTo127(peak, 8);
			if (varies) {
				const e0 = dbTo127(start[1] - peak, 0);
				if (e0 !== lastExpr) add(k0, 1, cc(midi, 11, lastExpr = e0));
				lastExprTick = k0;
				for (const [t, db] of moves) {
					const k = tick(t), e = dbTo127(db - peak, 0);
					if (e === lastExpr || k - lastExprTick < 15 || k >= k1) continue;
					add(k, 1, cc(midi, 11, lastExpr = e));
					lastExprTick = k;
				}
			}
			const m = clamp$2(Math.round(n.p + shift - tuneSemis), 0, 127);
			if (bends) {
				const b = (pp) => clamp$2(pp + shift - m - tuneSemis, -2, 2);
				const s0 = b(at(pit, n.t + .003, [0, n.p])[1]);
				const sb = Math.abs(s0) >= .08 ? s0 : 0;
				if (Math.abs(sb - lastBend) >= .02) add(k0, 1, bendMsg(midi, lastBend = sb));
				const moves = within(pit, n.t + .003, n.t + n.d).map(([t, pp]) => [t, b(pp) - sb]);
				let turns = 0, mean = 0, amp = 0;
				for (let i = 0; i < moves.length; i++) {
					mean += moves[i][1] / moves.length;
					amp = Math.max(amp, Math.abs(moves[i][1]));
					if (i >= 2 && (moves[i][1] - moves[i - 1][1]) * (moves[i - 1][1] - moves[i - 2][1]) < 0) turns++;
				}
				const vib = turns >= 3 && Math.abs(mean) < Math.max(.06, amp * .4);
				const depth = vib ? clamp$2(Math.round(amp * 100 * 1.6), 10, 127) : p.modulation;
				if (depth !== lastMod) add(k0, 1, cc(midi, 1, lastMod = depth));
				if (!vib) {
					let lastK = k0;
					for (const [t, v0] of moves) {
						const k = tick(t), v = v0 + sb;
						if (Math.abs(v - lastBend) < .08 || k - lastK < 30 || k >= k1) continue;
						add(k, 1, bendMsg(midi, lastBend = v));
						lastK = k;
					}
				}
			}
			add(k0, 2, [
				144 | midi,
				m,
				vel
			]);
			add(k1, 0, [
				128 | midi,
				m,
				0
			]);
		}
	}
	for (const h of regs.hits) drumNote(h.t, RHYTHM_KEYS[h.drum], h.db, .12);
	{
		const notes = a.notes[9], lvl = regs.level[9];
		const keyOf = /* @__PURE__ */ new Map();
		const mel = notes.filter((n) => adp[n.voice - 1] && !isDrumSample(adp[n.voice - 1]));
		const adpcmTone = mel.filter((n) => adp[n.voice - 1].data.length * 2 / (adp[n.voice - 1].rate || 16e3) >= .6).length * 2 >= mel.length ? 52 : 55;
		let curTone = -1, lastPan = -1;
		for (const n of notes) {
			const V = adp[n.voice - 1];
			if (!V) continue;
			const panV = at(regs.pan[9], n.t, [0, 3])[1];
			if (panV === 0) continue;
			const db = at(lvl, n.t + .001, [0, 0])[1];
			if (isDrumSample(V)) {
				let key = keyOf.get(V.n);
				if (key === void 0) keyOf.set(V.n, key = adpcmDrumKey(V));
				drumNote(n.t, key, db, n.d, `ADPCM sample ${V.n}`);
				continue;
			}
			const p = plan(ADPCM_MIDI);
			if (!p.sources.includes("ADPCM")) p.sources.push("ADPCM");
			const tone = adpcmTone;
			const k0 = tick(n.t), k1 = Math.max(k0 + 1, tick(n.t + n.d));
			if (tone !== curTone) {
				for (const m of toneMsgs(ADPCM_MIDI, tone)) add(k0, 1, m);
				curTone = tone;
			}
			const pv = PAN_VALUE[panV];
			if (pv !== lastPan) {
				if (lastPan < 0) p.pan = pv;
				else add(k0, 1, cc(ADPCM_MIDI, 10, pv));
				lastPan = pv;
			}
			useTone(p, tone, `ADPCM sample ${V.n}`);
			const m = clamp$2(Math.round(n.p), 0, 127);
			add(k0, 2, [
				154,
				m,
				dbTo127(db, 8)
			]);
			add(k1, 0, [
				138,
				m,
				0
			]);
		}
	}
	const channels = [...plans.values()].sort((x, y) => x.midi - y.midi);
	for (const p of channels) p.tones.sort((x, y) => y.notes - x.notes);
	const setup = [];
	for (const p of channels) {
		const ch = p.midi, first = ev.find((e) => (e.data[0] & 240) === 192 && (e.data[0] & 15) === ch);
		if (ch === DRUM) setup.push([192 | ch, 0]);
		else if (!first) setup.push(...toneMsgs(ch, p.tones[0]?.tone ?? 0));
		setup.push(cc(ch, 7, 100), cc(ch, 10, p.pan), cc(ch, 91, ch === DRUM ? Math.round(send * .75) : send), cc(ch, 1, p.modulation), cc(ch, 11, 127), bendMsg(ch, 0), ...rpn(ch, 0, 2, 0));
		if (ch !== DRUM && p.tune) {
			const v = clamp$2(Math.round(8192 + p.tune * 8192 / 100), 0, 16383);
			setup.push(...rpn(ch, 1, v >> 7, v & 127));
		}
	}
	ev.sort((x, y) => x.tick - y.tick || x.rank - y.rank);
	const lastTick = ev.length ? ev[ev.length - 1].tick : 0;
	const barTicks = 480 * bpb, bars = Math.max(1, Math.ceil((lastTick + 1) / barTicks));
	const trk = [];
	let prev = 0;
	const put = (k, bytes) => {
		trk.push(...varLen(k - prev), ...bytes);
		prev = k;
	};
	const name = text(opt.name ?? "OPNA song");
	put(0, [
		255,
		3,
		...varLen(name.length),
		...name
	]);
	const us = Math.round(6e7 / bpm);
	put(0, [
		255,
		81,
		3,
		us >> 16 & 255,
		us >> 8 & 255,
		us & 255
	]);
	put(0, [
		255,
		88,
		4,
		bpb,
		2,
		24,
		8
	]);
	put(0, [
		240,
		5,
		126,
		127,
		9,
		1,
		247
	]);
	put(0, [
		240,
		5,
		68,
		11,
		9,
		(opt.effect ?? 0) & 127,
		247
	]);
	for (const p of channels) {
		const s = text(`Ch${p.midi + 1}: ${p.sources.join(" + ")} → ${p.tones.map((x) => x.name).join(", ")}`);
		put(0, [
			255,
			1,
			...varLen(s.length),
			...s
		]);
	}
	for (const m of setup) put(0, m);
	for (const e of ev) put(e.tick, e.data);
	put(bars * barTicks, [
		255,
		47,
		0
	]);
	return {
		bytes: new Uint8Array([
			...text("MThd"),
			...u32(6),
			0,
			0,
			0,
			1,
			1,
			224,
			...text("MTrk"),
			...u32(trk.length),
			...trk
		]),
		bpm,
		bars,
		channels,
		report: [`${bpm} BPM, ${bars} bars, ${channels.reduce((s, p) => s + p.notes, 0)} notes`, ...channels.map((p) => `MIDI ${String(p.midi + 1).padStart(2)}  ${p.sources.join(" + ").padEnd(28)} ${p.tones.map((x) => `${String(x.tone).padStart(3, "0")} ${x.name} (${x.notes})`).join(", ")}` + (p.tune ? `  tune ${p.tune > 0 ? "+" : ""}${p.tune}¢` : "") + (p.pan !== 64 ? `  pan ${p.pan === 0 ? "L" : "R"}` : "") + (p.modulation ? `  mod ${p.modulation}` : ""))].join("\n")
	};
}
// src/remix.ts
/**
* Register-level remixes of an OPNA song: the original register log is cut at bar lines
* and re-sequenced, so every FM voice, SSG envelope, ADPCM sample and driver trick sounds
* exactly as the composer programmed it. On top of the cut, each part can:
*
* - transpose (F-numbers, SSG periods and melodic ADPCM delta-N rewritten; drums untouched)
* - mute chip channels (stripped intro, breakdown)
* - echo a channel onto a free (or doubling) channel, delayed and quieter, panned opposite:
*   the PC-98 software echo, done with the song's own voice
* - add an SSG arpeggio of the analysed chords on a free SSG channel, with one of the
*   song's own SSG envelopes
* - add a rhythm-unit groove
* - change tempo, slow down (ritardando) and fade out
*
* `planRemix` picks a form and these variations from the analysis; `renderRemix` turns a
* plan into a register log (write it with `writeVGM` from @opna/formats).
*/
var ROLE_LABEL = {
	bass: "bass",
	pad: "pad",
	arpeggio: "arpeggio",
	ostinato: "ostinato",
	melody: "melody",
	counter: "countermelody",
	double: "double",
	echo: "echo",
	drums: "drums",
	samples: "samples",
	rest: "rest"
};
var KEEP_STRIPPED = ["bass", "pad"];
var KEEP_BREAKDOWN = ["melody", "pad"];
/** Channels to mute so that only roles in `keep` (and their doubles / echoes) play. */
function muteAllBut(s, keep) {
	const role = (ch) => {
		const r = s.roles[ch];
		return (r.role === "double" || r.role === "echo") && r.of !== void 0 ? s.roles[r.of].role : r.role;
	};
	return s.roles.map((r) => r.ch).filter((ch) => s.roles[ch].role !== "rest" && !keep.includes(role(ch)));
}
/**
* A channel of the same kind (FM or SSG) that can be given a new job: resting, else one
* that only doubles another, else the last of two or more holding the same pad.
*/
function spareChannel(s, fm, not = []) {
	const pool = s.roles.filter((r) => (fm ? r.ch < 6 : r.ch >= 6 && r.ch < 9) && !not.includes(r.ch));
	const rest = pool.find((r) => r.role === "rest");
	if (rest) return rest.ch;
	const dbl = pool.find((r) => r.role === "double" && !not.includes(r.of ?? -1));
	if (dbl) return dbl.ch;
	const pads = pool.filter((r) => r.role === "pad");
	return pads.length >= 2 ? pads[pads.length - 1].ch : null;
}
/** SSG instrument best suited to arpeggios: the one used most in arpeggio / ostinato parts. */
function arpInstrument(a, ssg) {
	const score = /* @__PURE__ */ new Map();
	for (const s of a.sections) for (const r of s.roles) if (r.ch >= 6 && r.ch < 9 && (r.role === "arpeggio" || r.role === "ostinato" || r.role === "melody")) {
		for (const n of a.notes[r.ch]) if (n.t >= s.t && n.t < s.tEnd) score.set(n.voice, (score.get(n.voice) ?? 0) + (r.role === "arpeggio" ? 3 : 1));
	}
	const best = [...score].sort((x, y) => y[1] - x[1])[0];
	if (best) return best[0];
	return ssg.reduce((m, I) => I.count > (ssg[m - 1]?.count ?? 0) ? I.n : m, 1);
}
/**
* Plans a remix from the analysis: a stripped intro, the first half of the song with
* added echo, arpeggio and drums, a breakdown, a lifted (+2) climax and a slowing fade-out.
*/
function planRemix(song, a, opt = {}) {
	const ssg = scanSSG(song);
	const tempo = opt.tempo ?? 1.05, lift = opt.lift ?? 2;
	const body = a.sections.filter((s) => s.label !== "Intro");
	if (!body.length) throw new Error("no sections to remix");
	const n = body.length, firstHalf = body.slice(0, Math.max(1, Math.ceil(n / 2))), secondHalf = body.slice(firstHalf.length), last = body[n - 1];
	const inst = arpInstrument(a, ssg);
	const parts = [];
	const notes = [];
	const name = (s) => `${s.label} (bars ${s.startBar + 1}–${s.endBar})`;
	const active = (s) => s.roles.filter((r) => r.role !== "rest").length;
	const hasDrums = (s) => s.roles[10].role !== "rest" || s.roles[9].role === "drums";
	const melodyCh = (s) => s.roles.find((r) => r.role === "melody")?.ch;
	const chordsIn = (s) => a.chords.filter((c) => c.root >= 0 && c.t < s.tEnd && c.tEnd > s.t).length;
	const rhythmRests = (s) => s.roles[10].role === "rest" || s.roles[10].notes <= 2;
	const addEcho = (s, part, why) => {
		const mel = melodyCh(s);
		if (mel === void 0) return;
		const dst = spareChannel(s, mel < 6, [mel]);
		if (dst === null) return;
		const was = s.roles[dst].role;
		part.echo = {
			src: mel,
			dst,
			beats: .75,
			db: 9
		};
		why.push(`${CHANNEL_LABELS[mel]} echoed 3/16 later on ${CHANNEL_LABELS[dst]}${was === "rest" ? "" : ` (was ${ROLE_LABEL[was]})`}`);
	};
	const addArp = (s, part, why) => {
		if (chordsIn(s) < 2) return;
		const ch = spareChannel(s, false, part.echo ? [part.echo.dst, part.echo.src] : []);
		if (ch === null) return;
		const was = s.roles[ch].role;
		part.arp = {
			ch: ch - 6,
			inst,
			db: 6
		};
		why.push(`SSG arpeggio of the chords on ${CHANNEL_LABELS[ch]}${was === "rest" ? "" : ` (was ${ROLE_LABEL[was]})`}`);
	};
	const addDrums = (s, part, why) => {
		if (!hasDrums(s) && active(s) >= 4) {
			part.drums = true;
			why.push("rhythm-unit groove");
		} else if (hasDrums(s) && rhythmRests(s)) {
			part.drums = "hats";
			why.push("rhythm-unit hi-hats over the ADPCM drums");
		}
	};
	const enhance = (s, i, part, why) => {
		if (i % 2 === 0) addEcho(s, part, why);
		else addArp(s, part, why);
		if (i >= 2) addDrums(s, part, why);
	};
	{
		const s = body[0];
		const mute = muteAllBut(s, KEEP_STRIPPED);
		if (mute.length && mute.length < active(s)) {
			const part = {
				label: `${s.label} (stripped)`,
				from: s.startBar,
				to: s.endBar,
				mute,
				tempo
			};
			const why = [];
			addArp(s, part, why);
			parts.push(part);
			notes.push(`Intro: ${name(s)} with only bass and pads${why.length ? "; " + why.join("; ") : ""}`);
		}
	}
	firstHalf.forEach((s, i) => {
		const part = {
			label: s.label,
			from: s.startBar,
			to: s.endBar,
			tempo
		};
		const why = [];
		enhance(s, i, part, why);
		if (i === firstHalf.length - 1) {
			part.fill = true;
			why.push("tom fill into the breakdown");
		}
		parts.push(part);
		notes.push(`${name(s)}${why.length ? ": " + why.join("; ") : ""}`);
	});
	const melodyNotes = (s) => s.roles.filter((r) => r.role === "melody").reduce((x, r) => x + r.notes, 0);
	const climaxPool = secondHalf.slice(0, -1).length ? secondHalf.slice(0, -1) : [last];
	const weight = (s) => active(s) * 2 + (s.endBar - s.startBar) + melodyNotes(s) / 20;
	const climax = [...climaxPool].sort((x, y) => weight(y) - weight(x))[0];
	const pool = climaxPool.filter((s) => s !== climax && s.label !== climax.label);
	const brk = [...pool.length ? pool : firstHalf].sort((x, y) => melodyNotes(y) - melodyNotes(x))[0];
	{
		const mute = muteAllBut(brk, KEEP_BREAKDOWN);
		parts.push({
			label: `${brk.label} (breakdown)`,
			from: brk.startBar,
			to: brk.endBar,
			mute,
			tempo
		});
		notes.push(`Breakdown: ${name(brk)} with melody and pads only`);
	}
	{
		const part = {
			label: `${climax.label} (+${lift})`,
			from: climax.startBar,
			to: climax.endBar,
			transpose: lift,
			tempo
		};
		const why = [`up ${lift} semitones`];
		addEcho(climax, part, why);
		addArp(climax, part, why);
		addDrums(climax, part, why);
		parts.push(part);
		notes.push(`Climax: ${name(climax)} ${why.join("; ")}`);
	}
	if (last !== climax) {
		parts.push({
			label: `${last.label} (outro)`,
			from: last.startBar,
			to: last.endBar,
			transpose: lift,
			tempo,
			ritardando: true,
			fadeOut: true
		});
		notes.push(`Outro: ${name(last)} up ${lift}, slowing down and fading out`);
	} else {
		parts[parts.length - 1].ritardando = true;
		parts[parts.length - 1].fadeOut = true;
	}
	return {
		title: `${song.tags?.title ?? "Song"} (remix)`,
		parts,
		notes
	};
}
/** Sections calm enough for slow versions (no rapid bass), each label once, fitted to a length. */
function calmSections(a, tempo, maxSeconds) {
	const bpb = a.grid.beatsPerBar;
	const beats = (s) => Math.max(1, (s.endBar - s.startBar) * bpb);
	const rate = (s, ch) => s.roles[ch].notes / beats(s);
	const seconds = (s) => (s.tEnd - s.t) / tempo;
	const busy = (s, ch) => {
		const r = s.roles[ch];
		if (r.role === "counter" || r.role === "ostinato" || r.role === "arpeggio") return rate(s, ch) > 1.5;
		return false;
	};
	const busyBass = (s) => s.roles.some((r) => r.role === "bass" && rate(s, r.ch) > 3);
	const last = a.sections[a.sections.length - 1];
	let pick = a.sections.filter((s) => s === last || s.label === "Intro" || !busyBass(s));
	const seen = /* @__PURE__ */ new Set();
	pick = pick.filter((s) => {
		const key = s.label.replace(/′+$/, "");
		if (s !== last && seen.has(s.label)) return false;
		seen.add(s.label);
		return s === last || !seen.has(key) || key === s.label;
	});
	const total = () => pick.reduce((x, s) => x + seconds(s), 0);
	while (total() > maxSeconds && pick.length > 3) {
		const worst = pick.slice(1, -1).sort((x, y) => s2busy(y) - s2busy(x))[0];
		pick = pick.filter((s) => s !== worst);
	}
	function s2busy(s) {
		return s.roles.reduce((x, r) => x + (r.role === "rest" ? 0 : rate(s, r.ch)), 0);
	}
	return {
		pick,
		busy,
		rate
	};
}
/**
* Plans a slow, soft version without drums: the calm sections at about 60 % speed, busy
* counter-lines and ostinatos left out, rounder FM tones (modulators down), bass and SSG
* pulled back, the melody echoed on a freed channel, gentle eighth-note SSG arpeggios of
* the chords, and a slowing fade at the end.
*/
function planAdagio(song, a, opt = {}) {
	const ssg = scanSSG(song);
	const tempo = opt.tempo ?? .62, maxSeconds = opt.maxSeconds ?? 180, mellow = opt.mellow ?? 6;
	const inst = arpInstrument(a, ssg);
	const { pick, busy } = calmSections(a, tempo, maxSeconds);
	const parts = [];
	const notes = [`Tempo ×${tempo} (${a.grid.bpm ? Math.round(a.grid.bpm * tempo) + " BPM" : "slower"}), no drums, FM modulators −${mellow} dB for rounder tones`];
	pick.forEach((s, i) => {
		const mute = s.roles.filter((r) => r.role !== "rest" && busy(s, r.ch)).map((r) => r.ch);
		const levels = {
			6: -3,
			7: -3,
			8: -3
		};
		for (const r of s.roles) if (r.role === "bass") levels[r.ch] = -4;
		const part = {
			label: s.label,
			from: s.startBar,
			to: s.endBar,
			tempo,
			noDrums: true,
			mellow,
			levels,
			mute
		};
		const why = [];
		if (mute.length) why.push(`${mute.map((c) => CHANNEL_LABELS[c]).join(", ")} left out`);
		const mel = s.roles.find((r) => r.role === "melody")?.ch;
		if (mel !== void 0) {
			const free = mute.find((c) => mel < 6 ? c < 6 : c >= 6 && c < 9) ?? spareChannel(s, mel < 6, [mel]);
			if (free !== void 0 && free !== null) {
				part.echo = {
					src: mel,
					dst: free,
					beats: .75,
					db: 8
				};
				part.mute = mute.filter((c) => c !== free);
				why.push(`${CHANNEL_LABELS[mel]} echoed on ${CHANNEL_LABELS[free]}`);
			}
		}
		if (i % 2 === 1 && a.chords.filter((c) => c.root >= 0 && c.t < s.tEnd && c.tEnd > s.t).length >= 2) {
			const taken = part.echo ? [part.echo.dst, part.echo.src] : [];
			const free = (part.mute ?? []).find((c) => c >= 6 && c < 9 && !taken.includes(c)) ?? spareChannel(s, false, taken);
			if (free !== void 0 && free !== null) {
				part.arp = {
					ch: free - 6,
					inst,
					db: 10,
					step: .5
				};
				part.mute = (part.mute ?? []).filter((c) => c !== free);
				why.push(`eighth-note SSG arpeggio on ${CHANNEL_LABELS[free]}`);
			}
		}
		if (i === pick.length - 1) {
			part.ritardando = true;
			part.fadeOut = true;
			why.push("slowing down and fading out");
		}
		parts.push(part);
		notes.push(`${s.label} (bars ${s.startBar + 1}–${s.endBar})${why.length ? ": " + why.join("; ") : ""}`);
	});
	return {
		title: `${song.tags?.title ?? "Song"} (adagio)`,
		parts,
		notes
	};
}
/**
* Plans an ambient version: the calm sections at about 45 % speed, fading in and out; no
* drums, no bass and no busy lines; FM envelopes rewritten into slow swells with long
* tails and modulators down for soft pads; the melody echoed twice on freed channels;
* a low SSG drone on each chord's root and a sparse, high SSG arpeggio, one note a beat.
*/
function planAmbient(song, a, opt = {}) {
	const ssg = scanSSG(song);
	const tempo = opt.tempo ?? .45, maxSeconds = opt.maxSeconds ?? 210;
	const inst = arpInstrument(a, ssg);
	const { pick, busy } = calmSections(a, tempo, maxSeconds);
	const envelope = {
		attack: 12,
		release: 3,
		sustain: true
	};
	const parts = [];
	const notes = [`Tempo ×${tempo} (${a.grid.bpm ? Math.round(a.grid.bpm * tempo) + " BPM" : "slower"}), no drums, no bass`, "FM carriers rewritten to swell (attack ≤ 12) and ring (release ≤ 3, no second decay); modulators −9 dB"];
	pick.forEach((s, i) => {
		const mute = s.roles.filter((r) => r.role !== "rest" && (busy(s, r.ch) || r.role === "bass" || r.role === "drums" || r.role === "samples")).map((r) => r.ch);
		const free = new Set(mute.filter((c) => c < 9));
		const take = (fm, not = []) => {
			const c = [...free].find((x) => (fm ? x < 6 : x >= 6) && !not.includes(x)) ?? null;
			if (c !== null) free.delete(c);
			return c;
		};
		const part = {
			label: s.label,
			from: s.startBar,
			to: s.endBar,
			tempo,
			noDrums: true,
			mellow: 9,
			envelope,
			levels: {
				6: -6,
				7: -6,
				8: -6
			},
			mute
		};
		const why = [];
		const mel = s.roles.find((r) => r.role === "melody")?.ch;
		if (mel !== void 0) {
			const fm = mel < 6;
			const d1 = take(fm, [mel]) ?? spareChannel(s, fm, [mel]), d2 = take(fm, [mel, ...d1 !== null ? [d1] : []]);
			part.echoes = [];
			if (d1 !== null) part.echoes.push({
				src: mel,
				dst: d1,
				beats: 1,
				db: 8
			});
			if (d2 !== null) part.echoes.push({
				src: mel,
				dst: d2,
				beats: 2,
				db: 15
			});
			if (part.echoes.length) why.push(`${CHANNEL_LABELS[mel]} echoed on ${part.echoes.map((e) => `${CHANNEL_LABELS[e.dst]} (${e.beats} beat${e.beats > 1 ? "s" : ""})`).join(", ")}`);
		}
		const used = [mel ?? -1, ...(part.echoes ?? []).map((e) => e.dst)];
		const dr = take(false, used) ?? spareChannel(s, false, used);
		if (dr !== null) {
			part.drone = {
				ch: dr - 6,
				db: 12
			};
			used.push(dr);
			why.push(`drone on the chord roots on ${CHANNEL_LABELS[dr]}`);
		}
		if (a.chords.filter((c) => c.root >= 0 && c.t < s.tEnd && c.tEnd > s.t).length >= 2) {
			const ar = take(false, used) ?? spareChannel(s, false, used);
			if (ar !== null) {
				part.arp = {
					ch: ar - 6,
					inst,
					db: 14,
					step: 1,
					octave: 1
				};
				why.push(`high arpeggio, one note a beat, on ${CHANNEL_LABELS[ar]}`);
			}
		}
		const kept = /* @__PURE__ */ new Set([
			...(part.echoes ?? []).map((e) => e.dst),
			...part.drone ? [6 + part.drone.ch] : [],
			...part.arp ? [6 + part.arp.ch] : []
		]);
		part.mute = mute.filter((c) => !kept.has(c));
		if (part.mute.length) why.unshift(`${part.mute.map((c) => CHANNEL_LABELS[c]).join(", ")} left out`);
		if (i === 0) {
			part.fadeIn = true;
			why.push("fading in");
		}
		if (i === pick.length - 1) {
			part.ritardando = true;
			part.fadeOut = true;
			why.push("slowing down and fading out");
		}
		parts.push(part);
		notes.push(`${s.label} (bars ${s.startBar + 1}–${s.endBar})${why.length ? ": " + why.join("; ") : ""}`);
	});
	return {
		title: `${song.tags?.title ?? "Song"} (ambient)`,
		parts,
		notes
	};
}
var CODE$1 = [
	0,
	1,
	2,
	4,
	5,
	6
];
/** Chip channel → (port, register offset) for FM channels 0–5. */
var fmAddr = (ch) => [ch >= 3 ? 1 : 0, ch % 3];
/** FM channel a per-channel register write belongs to, or -1. */
function fmChannelOf(port, a) {
	if (a < 48 || a > 182) return -1;
	if (a >= 168 && a <= 174) return -1;
	const cc = a & 3;
	if (cc === 3) return -1;
	return port * 3 + cc;
}
function shiftFnum(fnum, block, semis) {
	if (!semis || !fnum) return [fnum, block];
	let f = fnum * Math.pow(2, semis / 12), b = block;
	while (f >= 2048 && b < 7) {
		f /= 2;
		b++;
	}
	while (f < 1024 && b > 0) {
		f *= 2;
		b--;
	}
	return [Math.min(2047, Math.max(1, Math.round(f))), b];
}
/** Replays the source to a time: register image and FM key state just before it. */
function stateAt(song, t) {
	const R = /* @__PURE__ */ new Uint8Array(512), W = /* @__PURE__ */ new Uint8Array(512), keys = [
		0,
		0,
		0,
		0,
		0,
		0
	];
	for (let i = 0; i < song.times.length && song.times[i] < t - 1e-9; i++) {
		const c = song.cmds[i], port = c >> 16 & 1, a = c >> 8 & 255, v = c & 255;
		R[port * 256 + a] = v;
		W[port * 256 + a] = 1;
		if (!port && a === 40 && (v & 3) !== 3) keys[(v & 3) + (v & 4 ? 3 : 0)] = v & 240;
	}
	return {
		R,
		W,
		keys
	};
}
/** Applies a part's changes to source writes and emits the result. */
var Transformer = class {
	S;
	gainDb = 0;
	/** Source time of the write being transformed. */
	srcT = 0;
	/** SSG echo inside the main layer's mixer writes: [source, destination] SSG channels. */
	mixCopy = null;
	/** Extra dB per chip channel (0–8). */
	levels = {};
	/** dB taken off the FM modulators. */
	mellow = 0;
	/** Drop drums: rhythm key-ons, drum-like ADPCM starts, SSG noise. */
	noDrums = false;
	/** Carrier envelope rewrite (see RemixPart.envelope). */
	env = null;
	isCarrier(port, a) {
		return CARRIERS[this.S[port * 256 + 176 + (a & 3)] & 7].includes(SLOT_OFFSETS.indexOf(a & 12));
	}
	envFor(port, a, v) {
		const e = this.env;
		if (!e || !this.isCarrier(port, a)) return v;
		const r = a & 240;
		if (r === 80 && e.attack !== void 0) return v & 192 | Math.min(v & 31, e.attack);
		if (r === 112 && e.sustain) return 0;
		if (r === 128 && e.release !== void 0) return v & 240 | Math.min(v & 15, e.release);
		return v;
	}
	/** Emits the envelope registers of an FM channel's four slots, rewritten. */
	refreshEnv(t, ch) {
		const [port, cc] = fmAddr(ch);
		for (const o of SLOT_OFFSETS) for (const r of [
			80,
			112,
			128
		]) {
			const a = r + o + cc;
			this.emitFM(t, port, a, this.envFor(port, a, this.S[port * 256 + a]));
		}
	}
	out;
	semis;
	mute;
	/** Channels whose own writes are replaced (echo destination, arpeggio SSG channel). */
	drop;
	/** SSG channels the remix plays itself (arpeggio, drone): tone on, noise off, source writes dropped. */
	own;
	melodicStart;
	/** Echo: write this FM / SSG channel's data to another channel. */
	retarget;
	constructor(init, out, semis, mute, drop, own, melodicStart, retarget = null) {
		this.S = init.slice();
		this.out = out;
		this.semis = semis;
		this.mute = mute;
		this.drop = drop;
		this.own = own;
		this.melodicStart = melodicStart;
		this.retarget = retarget;
	}
	emit(t, port, a, v) {
		this.out.push({
			t,
			c: port << 16 | a << 8 | v & 255
		});
	}
	tlFor(port, a, v) {
		const src = port * 3 + (a & 3), ch = this.retarget ? this.retarget.dst : src, slot = SLOT_OFFSETS.indexOf(a & 12);
		if (!CARRIERS[this.S[port * 256 + 176 + (a & 3)] & 7].includes(slot)) return Math.min(127, (v & 127) + Math.round(this.mellow / .75));
		const extra = this.retarget ? this.retarget.extraDb : 0;
		const db = -this.gainDb + extra - (this.levels[ch] ?? 0);
		if (db <= 0) return v & 127;
		return Math.min(127, (v & 127) + Math.round(db / .75));
	}
	/** SSG volume write for SSG channel `c` (0–2) as heard. */
	ssgVol(v, c) {
		if (v & 16) return this.gainDb < -30 ? 0 : v;
		const db = -this.gainDb + (this.retarget ? this.retarget.extraDb : 0) - (this.levels[6 + c] ?? 0);
		return Math.max(0, (v & 15) - Math.round(db / 3));
	}
	/** Emits the carrier levels of an FM channel with the current gain (used while fading). */
	refreshFM(t, ch) {
		if (!this.retarget && this.drop.has(ch)) return;
		const [port, cc] = fmAddr(ch);
		for (const o of SLOT_OFFSETS) {
			const a = 64 + o + cc;
			this.emitFM(t, port, a, this.tlFor(port, a, this.S[port * 256 + a]));
		}
	}
	refreshSSG(t, c) {
		if (this.own.has(c) || this.drop.has(6 + c)) return;
		this.emit(t, 0, 8 + c, this.ssgVol(this.S[8 + c], c));
	}
	refreshLevels(t) {
		this.emit(t, 0, 17, Math.max(0, (this.S[17] & 63) - Math.round(-this.gainDb / .75)));
		this.emit(t, 1, 11, Math.round(this.S[267] * Math.pow(10, this.gainDb / 20)));
	}
	/** FM write after retargeting. */
	emitFM(t, port, a, v) {
		if (this.retarget) {
			if (port * 3 + (a & 3) !== this.retarget.src) return;
			const [p2, c2] = fmAddr(this.retarget.dst);
			return this.emit(t, p2, a & -4 | c2, v);
		}
		this.emit(t, port, a, v);
	}
	write(t, port, a, v) {
		const S = this.S;
		S[port * 256 + a] = v;
		const rt = this.retarget;
		if (!port && a < 16) {
			if (rt) {
				const src = rt.src - 6, dst = rt.dst - 6;
				if (src < 0) return;
				if (a < 6 && a >> 1 === src) {
					const tp = Math.max(1, S[src * 2] | (S[src * 2 + 1] & 15) << 8);
					const n = Math.min(4095, Math.max(1, Math.round(tp / Math.pow(2, this.semis / 12))));
					this.emit(t, 0, dst * 2, n & 255);
					this.emit(t, 0, dst * 2 + 1, n >> 8);
				} else if (a === 8 + src) this.emit(t, 0, 8 + dst, this.ssgVol(v, dst));
				return;
			}
			if (a < 6) {
				const c = a >> 1;
				if (this.own.has(c) || this.drop.has(6 + c)) return;
				const tp = Math.max(1, S[c * 2] | (S[c * 2 + 1] & 15) << 8);
				const n = this.semis ? Math.min(4095, Math.max(1, Math.round(tp / Math.pow(2, this.semis / 12)))) : tp;
				this.emit(t, 0, c * 2, n & 255);
				this.emit(t, 0, c * 2 + 1, n >> 8);
				return;
			}
			if (a === 7) return this.emit(t, 0, 7, this.mixer(v));
			if (a >= 8 && a <= 10) {
				const c = a - 8;
				if (this.own.has(c) || this.drop.has(6 + c)) return;
				return this.emit(t, 0, a, this.mute.has(6 + c) ? 0 : this.ssgVol(v, c));
			}
			return this.emit(t, 0, a, v);
		}
		if (!port && a >= 16 && a <= 29) {
			if (rt) return;
			if (a === 16 && !(v & 128) && (this.noDrums || this.mute.has(10))) return;
			if (a === 17) return this.emit(t, 0, a, Math.max(0, (v & 63) - Math.round(-this.gainDb / .75)));
			return this.emit(t, 0, a, v);
		}
		if (!port && a === 40) {
			if ((v & 3) === 3) return rt ? void 0 : this.emit(t, 0, a, v);
			const ch = (v & 3) + (v & 4 ? 3 : 0);
			if (rt) {
				if (ch === rt.src) this.emit(t, 0, 40, v & 240 | CODE$1[rt.dst]);
				return;
			}
			if (this.drop.has(ch)) return;
			return this.emit(t, 0, a, this.mute.has(ch) ? v & 15 : v);
		}
		if (port && a <= 16) {
			if (rt) return;
			if (a === 0 && v & 128) {
				if (this.mute.has(9) || this.noDrums && !this.melodicStart(this.srcT)) return;
				if (this.semis && this.melodicStart(this.srcT)) {
					const dn = S[265] | S[266] << 8;
					const n = Math.min(65535, Math.round(dn * Math.pow(2, this.semis / 12)));
					this.emit(t, 1, 9, n & 255);
					this.emit(t, 1, 10, n >> 8);
				}
			}
			if (a === 11) return this.emit(t, 1, a, Math.round(v * Math.pow(10, this.gainDb / 20)));
			return this.emit(t, 1, a, v);
		}
		if (!port && a >= 168 && a <= 174) {
			if (rt) return;
			if (a >= 172) return;
			const hiA = a + 4, [f, b] = shiftFnum(v | (S[hiA] & 7) << 8, S[hiA] >> 3 & 7, this.semis);
			this.emit(t, 0, hiA, b << 3 | f >> 8);
			this.emit(t, 0, a, f & 255);
			return;
		}
		const ch = fmChannelOf(port, a);
		if (ch < 0) return rt ? void 0 : this.emit(t, port, a, v);
		if (rt ? ch !== rt.src : this.drop.has(ch)) return;
		if (a >= 64 && a < 80) return this.emitFM(t, port, a, this.tlFor(port, a, v));
		if (this.env && (a >= 80 && a < 96 || a >= 112 && a < 144)) return this.emitFM(t, port, a, this.envFor(port, a, v));
		if (a >= 164 && a <= 166) return;
		if (a >= 160 && a <= 162) {
			const hiA = port * 256 + a + 4, [f, b] = shiftFnum(v | (S[hiA] & 7) << 8, S[hiA] >> 3 & 7, this.semis);
			this.emitFM(t, port, a + 4, b << 3 | f >> 8);
			this.emitFM(t, port, a, f & 255);
			return;
		}
		if (a >= 176 && a <= 178) {
			this.emitFM(t, port, a, v);
			if (this.gainDb || rt || this.mellow) this.refreshFM(t, ch);
			if (this.env) this.refreshEnv(t, ch);
			return;
		}
		if (a >= 180 && a <= 182 && rt) {
			const lr = v & 192, swapped = lr === 128 ? 64 : lr === 64 ? 128 : lr;
			return this.emitFM(t, port, a, v & 63 | swapped);
		}
		this.emitFM(t, port, a, v);
	}
	mixer(v) {
		let m = v;
		for (let c = 0; c < 3; c++) {
			if (this.own.has(c)) m = m & ~(1 << c) | 1 << c + 3;
			else if (this.mute.has(6 + c)) m |= 1 << c | 1 << c + 3;
			if (this.noDrums && !this.own.has(c)) m |= 1 << c + 3;
		}
		if (this.mixCopy) {
			const [s, d] = this.mixCopy;
			m = m & ~(1 << d | 1 << d + 3) | (v >> s & 1) << d | (v >> s + 3 & 1) << d + 3;
		}
		return m;
	}
	/** Writes the whole register image through the transformer (at a part start). */
	/** `W` marks the registers the song has written; the others keep the chip's power-on values. */
	snapshot(t, R, W) {
		const w = (port, a) => {
			if (W[port * 256 + a]) this.write(t, port, a, R[port * 256 + a]);
		};
		if (!this.retarget) {
			this.emit(t, 0, 41, R[41] || 128);
			if (W[34]) this.emit(t, 0, 34, R[34]);
			if (W[39]) this.emit(t, 0, 39, R[39] & 192);
			for (let a = 0; a < 14; a++) if (a !== 13 || [
				8,
				9,
				10
			].some((k) => R[k] & 16)) w(0, a);
			w(0, 17);
			for (let a = 24; a <= 29; a++) w(0, a);
			for (const a of [
				1,
				2,
				3,
				4,
				5,
				9,
				10,
				11,
				12,
				13
			]) w(1, a);
			for (const a of [
				172,
				173,
				174
			]) this.S[a] = R[a];
			for (const a of [
				168,
				169,
				170
			]) w(0, a);
		} else if (this.retarget.src >= 6) {
			const s = this.retarget.src - 6;
			w(0, s * 2);
			w(0, 8 + s);
			return;
		}
		for (let port = 0; port < 2; port++) {
			for (let a = 48; a < 160; a++) if ((a & 3) !== 3) w(port, a);
			for (let c = 0; c < 3; c++) {
				w(port, 176 + c);
				w(port, 180 + c);
				this.S[port * 256 + 164 + c] = R[port * 256 + 164 + c];
				w(port, 160 + c);
			}
		}
	}
};
/** Seconds per beat around a time, from the grid. */
var beatLen = (a, t) => {
	const B = a.grid.beatTimes;
	let i = B.findIndex((x) => x > t);
	if (i <= 0) i = Math.min(B.length - 1, 1);
	return B[i] - B[i - 1];
};
/** Renders a remix plan to a register log. */
function renderRemix(song, a, plan) {
	const out = [];
	const bpb = a.grid.beatsPerBar;
	const ssg = scanSSG(song), adp = scanADPCM(song);
	const ssgClk = song.clock * 2 / (4 * song.pd);
	const melodic = /* @__PURE__ */ new Set();
	for (const n of a.notes[9]) {
		const V = adp[n.voice - 1];
		const dur = V ? V.data.length * 2 / (V.rate || 16e3) : 0;
		const ps = V ? V.notes.map((m) => m.p) : [];
		if (V && !(dur < .7 && (ps.length < 2 || Math.max(...ps) - Math.min(...ps) < 1))) melodic.add(Math.round(n.t * 1e3));
	}
	const melodicStart = (t) => melodic.has(Math.round(t * 1e3));
	const keyOff = (t) => {
		for (const c of CODE$1) out.push({
			t,
			c: 10240 | c
		});
	};
	const partStarts = [];
	let cursor = .05;
	for (const part of plan.parts) {
		const s0 = timeAtBeat(a.grid, part.from * bpb), s1 = timeAtBeat(a.grid, part.to * bpb), span = s1 - s0, speed = part.tempo ?? 1, semis = part.transpose ?? 0, t0 = cursor;
		const rit = part.ritardando ? .3 : 0;
		const map = (t) => {
			const u = Math.min(1, Math.max(0, (t - s0) / span));
			const x = rit ? -Math.log(1 - rit * u) / rit : u;
			return t0 + x * span / speed + Math.max(0, t - s1) / speed;
		};
		const outEnd = map(s1);
		const gainAt = (t) => {
			const u = (t - t0) / (outEnd - t0);
			let g = part.fadeOut ? Math.max(-48, -48 * Math.pow(u, 1.6)) : 0;
			if (part.fadeIn && u < .4) g += -36 * Math.pow(1 - u / .4, 2);
			return Math.max(-48, g);
		};
		const echoes = [...part.echo ? [part.echo] : [], ...part.echoes ?? []];
		partStarts.push(t0);
		const mute = new Set(part.mute ?? []);
		const drop = /* @__PURE__ */ new Set();
		for (const e of echoes) drop.add(e.dst);
		if (part.drone) drop.add(6 + part.drone.ch);
		if (part.arp) drop.add(6 + part.arp.ch);
		const own = /* @__PURE__ */ new Set([...part.arp ? [part.arp.ch] : [], ...part.drone ? [part.drone.ch] : []]);
		const { R, W, keys } = stateAt(song, s0);
		keyOff(t0);
		out.push({
			t: t0,
			c: 65537
		}, {
			t: t0,
			c: 65536
		});
		const main = new Transformer(R, out, semis, mute, drop, own, melodicStart);
		const ssgEcho = echoes.find((e) => e.src >= 6);
		if (ssgEcho) main.mixCopy = [ssgEcho.src - 6, ssgEcho.dst - 6];
		main.env = part.envelope ?? null;
		main.levels = part.levels ?? {};
		main.mellow = part.mellow ?? 0;
		main.noDrums = !!part.noDrums;
		main.gainDb = gainAt(t0);
		main.snapshot(t0, R, W);
		keys.forEach((k, ch) => {
			if (k && !mute.has(ch) && !drop.has(ch)) out.push({
				t: t0,
				c: 10240 | k | CODE$1[ch]
			});
		});
		let nextRefresh = t0 + .04;
		for (let i = 0; i < song.times.length; i++) {
			const t = song.times[i];
			if (t < s0 - 1e-9) continue;
			if (t >= s1 - 1e-9) break;
			const to = map(t);
			if (part.fadeOut || part.fadeIn) while (nextRefresh <= to) {
				main.gainDb = gainAt(nextRefresh);
				for (let ch = 0; ch < 6; ch++) main.refreshFM(nextRefresh, ch);
				for (let c = 0; c < 3; c++) main.refreshSSG(nextRefresh, c);
				main.refreshLevels(nextRefresh);
				nextRefresh += .04;
			}
			main.gainDb = gainAt(to);
			main.srcT = t;
			const c = song.cmds[i];
			main.write(to, c >> 16 & 1, c >> 8 & 255, c & 255);
		}
		for (const e of echoes) {
			const lag = e.beats * beatLen(a, s0);
			const st = stateAt(song, s0 - lag);
			const tr = new Transformer(st.R, out, semis, /* @__PURE__ */ new Set(), /* @__PURE__ */ new Set(), /* @__PURE__ */ new Set(), () => false, {
				src: e.src,
				dst: e.dst,
				extraDb: e.db
			});
			tr.levels = part.levels ?? {};
			tr.mellow = part.mellow ?? 0;
			tr.env = part.envelope ?? null;
			if (e.dst < 6) out.push({
				t: t0,
				c: 10240 | CODE$1[e.dst]
			});
			tr.snapshot(t0, st.R, st.W);
			if (e.src < 6 && st.keys[e.src]) out.push({
				t: t0,
				c: 10240 | st.keys[e.src] | CODE$1[e.dst]
			});
			for (let i = 0; i < song.times.length; i++) {
				const t = song.times[i];
				if (t < s0 - lag - 1e-9) continue;
				if (t >= s1 - lag - 1e-9) break;
				const to = map(t + lag);
				tr.gainDb = gainAt(to);
				const c = song.cmds[i];
				tr.write(to, c >> 16 & 1, c >> 8 & 255, c & 255);
			}
			if (e.dst < 6) out.push({
				t: outEnd - .001,
				c: 10240 | CODE$1[e.dst]
			});
		}
		if (part.arp) {
			const I = ssg[part.arp.inst - 1];
			const c = part.arp.ch;
			const frames = [];
			if (I) for (let k = 0; k < I.f.length / 5; k++) frames.push(I.f[k * 5] >= 16 ? 15 : I.f[k * 5]);
			if (!frames.length) frames.push(15, 14, 13, 12, 11, 10, 9, 8);
			const sustain = frames[frames.length - 1];
			const order = [
				0,
				1,
				2,
				3,
				2,
				1
			];
			let step = 0;
			const every = part.arp.step ?? .25;
			for (let u = part.from * bpb; u < part.to * bpb - 1e-6; u += every, step++) {
				const ts = timeAtBeat(a.grid, u), te = timeAtBeat(a.grid, u + every);
				const ch = a.chords.find((x) => x.root >= 0 && ts >= x.t - .01 && ts < x.tEnd - .01);
				const to = map(ts), toEnd = map(te);
				if (!ch) {
					out.push({
						t: to,
						c: 8 + c << 8
					});
					continue;
				}
				const iv = (CHORD_QUALITIES.find((x) => x.id === ch.quality)?.iv ?? [
					0,
					4,
					7
				]).filter((x) => x < 12).slice(0, 4);
				while (iv.length < 4) iv.push(12);
				const r = ((ch.root + semis) % 12 + 12) % 12;
				const pitch = 72 + r - (r > 5 ? 12 : 0) + 12 * (part.arp.octave ?? 0) + iv[order[step % order.length]];
				const tp = Math.max(1, Math.min(4095, Math.round(ssgClk / (7040 * Math.pow(2, (pitch - 69) / 12)))));
				out.push({
					t: to,
					c: c * 2 << 8 | tp & 255
				}, {
					t: to,
					c: c * 2 + 1 << 8 | tp >> 8
				});
				for (let k = 0, t = to; t < toEnd - .002; k++, t += .01) {
					const lv = k < frames.length ? frames[k] : sustain;
					const db = part.arp.db - gainAt(t);
					out.push({
						t,
						c: 8 + c << 8 | Math.max(0, lv - Math.round(db / 3))
					});
				}
			}
			out.push({
				t: outEnd - .001,
				c: 8 + c << 8
			});
		}
		if (part.drone) {
			const c = part.drone.ch;
			let lastRoot = -1, lastVol = -1;
			for (let t = t0, k = 0; t < outEnd - .002; t += .02, k++) {
				let lo = s0, hi = s1;
				for (let it = 0; it < 30; it++) {
					const m = (lo + hi) / 2;
					if (map(m) < t) lo = m;
					else hi = m;
				}
				const ch = a.chords.find((x) => x.root >= 0 && lo >= x.t - .01 && lo < x.tEnd - .01);
				if (ch) {
					const r = ((ch.root + semis) % 12 + 12) % 12;
					if (r !== lastRoot) {
						const pitch = 48 + r;
						const tp = Math.max(1, Math.min(4095, Math.round(ssgClk / (7040 * Math.pow(2, (pitch - 69) / 12)))));
						out.push({
							t,
							c: c * 2 << 8 | tp & 255
						}, {
							t,
							c: c * 2 + 1 << 8 | tp >> 8
						});
						lastRoot = r;
					}
				}
				const swell = Math.min(1, k * .02 / 3);
				const db = part.drone.db - gainAt(t) + (1 - swell) * 24;
				const vol = ch ? Math.max(0, 15 - Math.round(db / 3)) : 0;
				if (vol !== lastVol) out.push({
					t,
					c: 8 + c << 8 | (lastVol = vol)
				});
			}
			out.push({
				t: outEnd - .001,
				c: 8 + c << 8
			});
		}
		if (part.drums) {
			const levels = [
				28,
				24,
				16,
				14,
				22,
				18
			];
			out.push({
				t: t0,
				c: 4404
			});
			levels.forEach((l, d) => out.push({
				t: t0,
				c: 24 + d << 8 | 192 | l
			}));
			const lastBar = part.to - 1;
			for (let u = part.from * bpb; u < part.to * bpb - 1e-6; u += .5) {
				const bar = Math.floor(u / bpb + 1e-6), b = u - bar * bpb;
				let mask = 0;
				if (part.fill && bar === lastBar && b >= 2) mask |= b >= 3 ? 2 : 16;
				else if (part.drums === "hats") {
					mask |= 8;
					if (b === 0 && bar === part.from) mask |= 4;
				} else {
					mask |= 8;
					if (b === 0 || b === 2 || b === 2.5) mask |= 1;
					if (b === 1 || b === 3) mask |= 2;
					if (b === 0 && bar === part.from) mask |= 4;
				}
				out.push({
					t: map(timeAtBeat(a.grid, u)),
					c: 4096 | mask
				});
			}
		}
		cursor = outEnd;
	}
	keyOff(cursor);
	for (let c = 0; c < 3; c++) out.push({
		t: cursor + 2.5,
		c: 8 + c << 8
	});
	out.push({
		t: cursor + 2.5,
		c: 65537
	});
	const idx = out.map((_, i) => i).sort((x, y) => out[x].t - out[y].t || x - y);
	const times = new Float64Array(idx.length), cmds = new Uint32Array(idx.length);
	idx.forEach((k, i) => {
		times[i] = out[k].t;
		cmds[i] = out[k].c;
	});
	return {
		times,
		cmds,
		dur: cursor + 3,
		partStarts
	};
}
// src/arrange.ts
/**
* Note-level re-arrangement of an OPNA song in a new style, played on the song's own chip
* sounds. The core is taken from the analysis — the melody, the chord progression, the
* opening motif and the form — and new parts are composed around it for the style:
*
* - 'ambient': half time; pads that swell, a drone, sparse bells and glass arpeggios, the
*   melody with long echoes, the motif sequenced over the chords, filter-like sweeps.
* - 'adagio': slow; a singing lead, sustained bass, strings, rolling broken chords, the
*   melody harmonised in thirds at the climax.
* - 'variation': original tempo; theme and variations with a new bass line, arpeggios,
*   drums on the rhythm unit, melody in thirds, a key change and a final chorus.
*
* A small sequencer turns the score into YM2608 register writes. Instruments are the
* song's FM voices (envelopes and modulator levels retuned for their role), its SSG
* envelopes, its pitched ADPCM samples and the rhythm unit. Tracks can carry automation
* that rewrites registers while notes sound: modulator levels (brightness), feedback,
* detune drift (chorus beating) and vibrato depth, plus the global LFO.
*/
var MAJOR = [
	0,
	2,
	4,
	5,
	7,
	9,
	11
];
var MINOR = [
	0,
	2,
	3,
	5,
	7,
	8,
	10
];
var median$1 = (a) => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
var clamp$1 = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
/** Fundamental of a sample by autocorrelation, as a MIDI pitch, or null if unpitched. */
function samplePitch$1(V) {
	const pcm = decodeADPCM(V.data), rate = V.rate || 16e3;
	const s0 = Math.min(Math.floor(pcm.length / 4), Math.floor(rate * .1)), N = Math.min(2048, pcm.length - s0 - Math.ceil(rate / 50));
	if (N < 256) return null;
	let best = 0, lag = 0;
	for (let L = Math.floor(rate / 1e3); L <= Math.ceil(rate / 50); L++) {
		let xy = 0, xx = 0, yy = 0;
		for (let i = 0; i < N; i++) {
			const x = pcm[s0 + i], y = pcm[s0 + i + L];
			xy += x * y;
			xx += x * x;
			yy += y * y;
		}
		const r = xy / Math.sqrt(xx * yy || 1);
		if (r > best) {
			best = r;
			lag = L;
		}
	}
	return best > .6 ? 69 + 12 * Math.log2(rate / lag / 440) : null;
}
function extractCore(song, a) {
	const fm = scanFM(song), ssg = scanSSG(song), adp = scanADPCM(song);
	const bpb = a.grid.beatsPerBar;
	const shift = /* @__PURE__ */ new Map();
	const shiftOf = (n) => {
		let s = shift.get(n);
		if (s === void 0) {
			const V = fm.voices[n - 1];
			shift.set(n, s = V ? fmOctaveShift(V, median$1(V.notes.map((m) => m.p))) : 0);
		}
		return s;
	};
	const tonic = a.key.tonic, scale = (a.key.mode === "major" ? MAJOR : MINOR).map((x) => (x + tonic) % 12);
	const byRole = (roles, fmOnly = true) => {
		const count = /* @__PURE__ */ new Map();
		for (const s of a.sections) for (const r of s.roles) if (roles.includes(r.role) && (!fmOnly || r.ch < 6)) {
			for (const n of a.notes[r.ch]) if (n.t >= s.t && n.t < s.tEnd) count.set(n.voice, (count.get(n.voice) ?? 0) + 1);
		}
		return [...count].sort((x, y) => y[1] - x[1]).map((x) => x[0]);
	};
	const toneOf = (n) => {
		const V = fm.voices[n - 1];
		return V ? fmTone(V, "melody", 60) : -1;
	};
	const lead = byRole(["melody"])[0] ?? fm.voices[0]?.n ?? 1;
	const pad = byRole(["pad"]).find((n) => n !== lead) ?? byRole(["counter"]).find((n) => n !== lead) ?? lead;
	const bass = byRole(["bass"])[0] ?? pad;
	const percussive = fm.voices.filter((V) => [
		4,
		5,
		7,
		8,
		9,
		12,
		13,
		14
	].includes(toneOf(V.n))).sort((x, y) => y.count - x.count);
	const bell = percussive.find((V) => [
		8,
		9,
		13,
		14
	].includes(toneOf(V.n)))?.n ?? percussive[0]?.n ?? lead;
	const pluck = percussive.find((V) => V.n !== bell)?.n ?? bell;
	const arpCount = /* @__PURE__ */ new Map();
	for (const s of a.sections) for (const r of s.roles) if (r.ch >= 6 && r.ch < 9 && (r.role === "arpeggio" || r.role === "ostinato")) {
		for (const n of a.notes[r.ch]) if (n.t >= s.t && n.t < s.tEnd) arpCount.set(n.voice, (arpCount.get(n.voice) ?? 0) + 1);
	}
	const ssgArp = [...arpCount].sort((x, y) => y[1] - x[1])[0]?.[0] ?? ssg.reduce((m, I) => I.count > (ssg[m - 1]?.count ?? 0) ? I.n : m, 1);
	let choir = null;
	for (const V of [...adp].sort((x, y) => y.data.length - x.data.length)) {
		if (V.data.length * 2 / (V.rate || 16e3) < .6) break;
		const base = samplePitch$1(V);
		if (base !== null) {
			choir = {
				sample: V.n,
				base
			};
			break;
		}
	}
	const melody = (s) => {
		const counts = s.roles.filter((r) => r.role === "melody").sort((x, y) => y.notes - x.notes);
		if (!counts.length) return [];
		const ch = counts[0].ch, s0 = s.startBar * bpb;
		let notes = a.notes[ch].filter((n) => n.t >= s.t - .02 && n.t < s.tEnd - .02).map((n) => ({
			b: beatAt(a.grid, n.t) - s0,
			d: beatAt(a.grid, n.t + n.d) - beatAt(a.grid, n.t),
			p: Math.round(n.p + (ch < 6 ? shiftOf(n.voice) : 0)),
			v: 1
		}));
		const out = [];
		for (const n of notes) {
			const prev = out[out.length - 1];
			if (prev && n.p === prev.p && n.b <= prev.b + prev.d + .15) {
				prev.d = Math.max(prev.d, n.b + n.d - prev.b);
				continue;
			}
			if (prev && n.b - prev.b < .2) {
				if (n.p > prev.p) Object.assign(prev, { p: n.p });
				continue;
			}
			out.push({ ...n });
		}
		notes = out.filter((n, i) => n.d >= .2 || i === out.length - 1 || out[i + 1].b - n.b >= .4);
		for (const n of notes) n.b = Math.max(0, Math.round(n.b * 4) / 4);
		return notes.filter((n, i) => i === 0 || n.b > notes[i - 1].b);
	};
	const chords = (s) => {
		const s0 = s.startBar * bpb, s1 = s.endBar * bpb;
		return a.chords.filter((c) => c.root >= 0 && c.end > s0 + .01 && c.start < s1 - .01).map((c) => {
			const q = CHORD_QUALITIES.find((x) => x.id === c.quality);
			const pcs = [...new Set((q?.iv ?? [
				0,
				4,
				7
			]).map((x) => (c.root + x) % 12))];
			const b = Math.max(0, Math.round((c.start - s0) * 2) / 2);
			return {
				b,
				d: Math.min(s1, c.end) - s0 - b,
				root: c.root,
				pcs,
				bass: c.bass >= 0 ? c.bass : c.root
			};
		});
	};
	const body = a.sections.filter((s) => s.label !== "Intro");
	const mel = (s) => s.roles.filter((r) => r.role === "melody").reduce((x, r) => x + r.notes, 0);
	const theme = body.find((s) => mel(s) >= 4) ?? body[0] ?? a.sections[0];
	const ti = body.indexOf(theme);
	const theme2 = body.slice(ti + 1).find((s) => mel(s) >= 4 && s.label !== theme.label) ?? null;
	const last = a.sections[a.sections.length - 1];
	const half = body.slice(Math.floor(body.length / 2), -1);
	const climax = [...half.length ? half : [theme]].sort((x, y) => mel(y) + (y.endBar - y.startBar) * 4 - mel(x) - (x.endBar - x.startBar) * 4)[0];
	const used = /* @__PURE__ */ new Set([
		theme,
		theme2,
		climax,
		last
	]);
	const develop = [...body.filter((s) => !used.has(s))].sort((x, y) => new Set(chords(y).map((c) => c.root)).size - new Set(chords(x).map((c) => c.root)).size)[0] ?? null;
	const takenLabels = new Set([
		theme,
		theme2,
		climax,
		last,
		develop
	].filter(Boolean).map((s) => s.label.replace(/′+$/, "")));
	const extra = body.filter((s) => mel(s) >= 8 && !takenLabels.has(s.label.replace(/′+$/, ""))).sort((x, y) => y.endBar - y.startBar - (x.endBar - x.startBar))[0] ?? null;
	const tm = melody(theme);
	const motif = [];
	for (const n of tm) {
		if (motif.length && (motif.length >= 6 || n.b - (motif[motif.length - 1].b + motif[motif.length - 1].d) > 1)) break;
		motif.push(n);
	}
	const m0 = motif[0]?.b ?? 0;
	for (const n of motif) n.b -= m0;
	return {
		bpb,
		bpm: a.grid.bpm ?? 120,
		scale,
		tonic,
		melody,
		chords,
		motif,
		sections: {
			theme,
			theme2,
			develop,
			extra,
			climax,
			last
		},
		voices: {
			lead,
			pad,
			bell,
			bass,
			pluck
		},
		ssgArp,
		choir
	};
}
/** Chord tones with a colour: the 9th, when it is in the key. */
function colour(pcs, root, scale) {
	const nine = (root + 2) % 12;
	return pcs.length <= 3 && scale.includes(nine) && !pcs.includes(nine) ? [...pcs, nine] : pcs;
}
/** Voice-leads `n` voices to the chord, each moving as little as it can, within [lo, hi]. */
function voiceLead(pcs, prev, n, lo, hi, avoid) {
	const pool = [];
	for (let p = lo; p <= hi; p++) if (pcs.includes(p % 12) && p % 12 !== avoid) pool.push(p);
	if (!pool.length) {
		for (let p = lo; p <= hi; p++) if (pcs.includes(p % 12)) pool.push(p);
	}
	const start = prev.length === n ? prev : Array.from({ length: n }, (_, i) => Math.round(lo + (hi - lo) * (i + 1) / (n + 1)));
	const out = [];
	for (const q of start) {
		const cands = pool.filter((p) => !out.includes(p) && !out.some((o) => o % 12 === p % 12 && pcs.length >= n));
		const pick = (cands.length ? cands : pool).reduce((x, y) => Math.abs(y - q) < Math.abs(x - q) ? y : x);
		out.push(pick);
	}
	return out.sort((x, y) => x - y);
}
/** Melody notes held until the next one (up to `max` beats), for legato lines. */
function legato(notes, max, until) {
	return notes.map((n, i) => {
		const next = i + 1 < notes.length ? notes[i + 1].b : until;
		return {
			...n,
			d: Math.max(.25, Math.min(next - n.b, Math.max(n.d, max)))
		};
	});
}
/** The scale step `k` steps from `p` (k may be negative). */
function scaleStep(p, k, scale) {
	let q = p;
	let steps = Math.abs(k);
	while (steps > 0) {
		q += Math.sign(k);
		if (scale.includes((q % 12 + 12) % 12)) steps--;
	}
	return q;
}
/** Moves a melody by octaves so its median sits near `centre`. */
function centreOn(notes, centre) {
	if (!notes.length) return notes;
	const k = Math.round((centre - median$1(notes.map((n) => n.p))) / 12) * 12;
	return notes.map((n) => ({
		...n,
		p: n.p + k
	}));
}
var Builder = class {
	tracks = /* @__PURE__ */ new Map();
	sections = [];
	cursor = 0;
	constructor(defs) {
		for (const t of defs) this.tracks.set(t.name, t);
	}
	add(name, b, d, p, v) {
		const t = this.tracks.get(name);
		if (t && d > .01) t.notes.push({
			b: this.cursor + b,
			d,
			p,
			v
		});
	}
	/** Copies a track's notes in [b0, b1) onto another, later and quieter. */
	echo(from, to, b0, b1, lag, gain) {
		const src = this.tracks.get(from), dst = this.tracks.get(to);
		if (!src || !dst) return;
		for (const n of src.notes) if (n.b >= b0 && n.b < b1) dst.notes.push({
			...n,
			b: n.b + lag,
			v: n.v * gain
		});
	}
	section(label, beats, what) {
		this.sections.push({
			label,
			b: this.cursor,
			what
		});
		this.cursor += beats;
	}
};
/** Puts the motif's first note on the nearest tone of a chord, keeping its shape. */
function motifOn(motif, pcs, near) {
	if (!motif.length) return [];
	let best = motif[0].p, bd = 99;
	for (let p = near - 6; p <= near + 6; p++) if (pcs.includes((p % 12 + 12) % 12) && Math.abs(p - near) < bd) {
		bd = Math.abs(p - near);
		best = p;
	}
	const k = best - motif[0].p;
	return motif.map((n) => ({
		...n,
		p: n.p + k
	}));
}
var sin = (b, period) => Math.sin(2 * Math.PI * b / period);
function ambient(c, title) {
	const { voices: V, bpb } = c;
	const B = new Builder([
		{
			name: "lead",
			ch: 0,
			inst: {
				kind: "fm",
				voice: V.lead,
				attack: 18,
				release: 4,
				sustain: true,
				mellow: 6,
				pms: 2
			},
			notes: [],
			pan: "C"
		},
		{
			name: "echo",
			ch: 1,
			inst: {
				kind: "fm",
				voice: V.lead,
				attack: 16,
				release: 3,
				sustain: true,
				mellow: 9,
				pms: 2
			},
			notes: [],
			pan: "R",
			vol: -2
		},
		...[
			2,
			3,
			4
		].map((ch, i) => ({
			name: `pad${i + 1}`,
			ch,
			inst: {
				kind: "fm",
				voice: V.pad,
				attack: 9,
				release: 3,
				sustain: true,
				mellow: 9,
				ams: 0
			},
			notes: [],
			pan: [
				"L",
				"C",
				"R"
			][i],
			vol: -6,
			auto: {
				brightness: (b) => -3 + 3 * sin(b + i * 5, 24 + i * 7),
				detune: (b) => 6 * sin(b + i * 11, 37 + i * 13)
			}
		})),
		{
			name: "bell",
			ch: 5,
			inst: {
				kind: "fm",
				voice: V.bell,
				release: 3,
				mellow: 3
			},
			notes: [],
			pan: "L",
			vol: -4,
			auto: { feedback: (b) => Math.round(2 + 2 * sin(b, 40)) }
		},
		{
			name: "drone",
			ch: 6,
			inst: {
				kind: "ssg",
				env: "swell",
				attack: 3,
				release: 3
			},
			notes: [],
			vol: -14
		},
		{
			name: "glass",
			ch: 7,
			inst: {
				kind: "ssg",
				env: "pluck",
				inst: c.ssgArp,
				release: .8
			},
			notes: [],
			vol: -12
		},
		{
			name: "glassEcho",
			ch: 8,
			inst: {
				kind: "ssg",
				env: "pluck",
				inst: c.ssgArp,
				release: .8
			},
			notes: [],
			vol: -18
		},
		...c.choir ? [{
			name: "choir",
			ch: 9,
			inst: {
				kind: "adpcm",
				sample: c.choir.sample
			},
			notes: [],
			vol: -8
		}] : []
	]);
	let pads = [];
	const padChords = (chords, stretch = 1, vel = .7) => {
		for (const ch of chords) {
			pads = voiceLead(colour(ch.pcs, ch.root, c.scale), pads, 3, 55, 76, ch.root);
			pads.forEach((p, i) => B.add(`pad${i + 1}`, ch.b * stretch, ch.d * stretch, p, vel));
			B.add("drone", ch.b * stretch, ch.d * stretch, 36 + (ch.bass - 36 + 120) % 12, .9);
		}
	};
	const glass = (chords, every, stretch = 1) => {
		for (const ch of chords) {
			const tones = colour(ch.pcs, ch.root, c.scale).map((pc) => 84 + (pc - 84 + 120) % 12).sort((x, y) => x - y);
			for (let u = 0, k = 0; u < ch.d * stretch - 1e-6; u += every, k++) {
				const pick = [
					0,
					2,
					1,
					3,
					2,
					1
				][k % 6] % tones.length;
				B.add("glass", ch.b * stretch + u, every, tones[pick], .8);
				B.add("glassEcho", ch.b * stretch + u + .75, every, tones[pick] - 12, .7);
			}
		}
	};
	const choir = (chords, stretch = 1) => {
		for (const ch of chords) B.add("choir", ch.b * stretch, ch.d * stretch, 60 + (ch.root - 60 + 120) % 12, .8);
	};
	const S = c.sections;
	const theme = c.chords(S.theme);
	{
		const open = theme.slice(0, 2).map((x, i) => ({
			...x,
			b: i * 16,
			d: 16
		}));
		padChords(open, 1, .6);
		const m = centreOn(c.motif, 84);
		m.forEach((n) => B.add("bell", 6 + n.b * 2, Math.max(1, n.d * 2), n.p, .6));
		m.forEach((n) => B.add("bell", 22 + n.b * 2, Math.max(1, n.d * 2), n.p - 5 + (c.scale.includes((n.p - 5) % 12) ? 0 : 1), .5));
		glass(open.slice(1), 2);
		B.section("Opening", 32, "pads swell on the theme chords, drone, the motif on bells");
	}
	const themeBlock = (s, label, octave = 0, every = 1) => {
		const beats = (s.endBar - s.startBar) * bpb;
		const ch = c.chords(s);
		padChords(ch);
		glass(ch, every);
		const mel = legato(centreOn(c.melody(s), 72 + octave), 3, beats);
		const at = B.cursor;
		mel.forEach((n) => B.add("lead", n.b, n.d, n.p, .85));
		B.echo("lead", "echo", at, at + beats, 1.5, .5);
		B.section(label, beats, "melody at half speed with a 1½-beat echo, pads, drone, glass arpeggio");
	};
	themeBlock(S.theme, `Theme (${S.theme.label})`);
	if (S.theme2) themeBlock(S.theme2, `Theme (${S.theme2.label})`, 0, 2);
	if (S.develop) {
		const s = S.develop, beats = (s.endBar - s.startBar) * bpb, ch = c.chords(s);
		padChords(ch, 1, .8);
		glass(ch, .5);
		choir(ch);
		let near = 79;
		for (const x of ch) {
			if (x.d < 2) continue;
			const m = motifOn(c.motif, x.pcs, near);
			m.forEach((n) => B.add("bell", x.b + n.b * 1.5, Math.max(1, n.d * 1.5), n.p, .55));
			near = m[m.length - 1]?.p ?? near;
		}
		B.section(`Drift (${s.label})`, beats, "the motif sequenced over the chords on bells, choir, faster glass");
	}
	{
		const s = S.climax, beats = (s.endBar - s.startBar) * bpb, ch = c.chords(s);
		padChords(ch, 1, .85);
		glass(ch, .5);
		choir(ch);
		const mel = legato(centreOn(c.melody(s), 79), 3, beats);
		const at = B.cursor;
		mel.forEach((n) => {
			B.add("lead", n.b, n.d, n.p, .9);
			B.add("bell", n.b, n.d, n.p - 12, .35);
		});
		B.echo("lead", "echo", at, at + beats, 1.5, .5);
		B.section(`Bloom (${s.label})`, beats, "melody an octave up with a lower double, everything open");
	}
	{
		const s = S.last;
		let ch = c.chords(s);
		if (ch.length < 2) ch = theme.slice(0, 2).map((x, i) => ({
			...x,
			b: i * 4,
			d: 4
		}));
		const beats = Math.max(...ch.map((x) => (x.b + x.d) * 2)) + 8;
		const lastCh = ch[ch.length - 1];
		padChords([...ch.slice(0, -1), {
			...lastCh,
			d: lastCh.d + 4
		}], 2, .7);
		glass(ch, 2, 2);
		centreOn(c.motif.slice(0, 3), 84).forEach((n) => B.add("bell", 4 + n.b * 2, 2, n.p, .5));
		B.section(`Coda (${s.label})`, beats, "last chords at double length, the motif, a long fade");
	}
	const total = B.cursor;
	return {
		title,
		bpm: Math.round((c.bpm > 100 ? c.bpm / 2 : c.bpm * .7) * 10) / 10,
		beats: total + 6,
		tracks: [...B.tracks.values()],
		lfo: 0,
		master: (b) => b < 16 ? -30 * Math.pow(1 - b / 16, 2) : b > total - 16 ? -40 * Math.pow((b - (total - 16)) / 16, 1.5) : 0,
		rit: {
			from: total - 16,
			to: total,
			slow: .75
		},
		sections: B.sections
	};
}
function adagio(c, title) {
	const { voices: V, bpb } = c;
	const B = new Builder([
		{
			name: "lead",
			ch: 0,
			inst: {
				kind: "fm",
				voice: V.lead,
				attack: 22,
				release: 5,
				sustain: true,
				mellow: 4,
				pms: 2
			},
			notes: [],
			auto: { pms: (b) => b % 8 < 2 ? 1 : 3 }
		},
		{
			name: "harmony",
			ch: 1,
			inst: {
				kind: "fm",
				voice: V.lead,
				attack: 20,
				release: 5,
				sustain: true,
				mellow: 8,
				pms: 2
			},
			notes: [],
			pan: "R",
			vol: -5
		},
		{
			name: "str1",
			ch: 2,
			inst: {
				kind: "fm",
				voice: V.pad,
				attack: 12,
				release: 4,
				sustain: true,
				mellow: 8
			},
			notes: [],
			pan: "L",
			vol: -8,
			auto: { brightness: (b) => -4 + 4 * sin(b, 32) }
		},
		{
			name: "str2",
			ch: 3,
			inst: {
				kind: "fm",
				voice: V.pad,
				attack: 12,
				release: 4,
				sustain: true,
				mellow: 8
			},
			notes: [],
			pan: "R",
			vol: -8,
			auto: {
				brightness: (b) => -4 + 4 * sin(b + 8, 32),
				detune: (b) => 5 * sin(b, 29)
			}
		},
		{
			name: "bass",
			ch: 4,
			inst: {
				kind: "fm",
				voice: V.bass,
				attack: 20,
				release: 5,
				sustain: true,
				mellow: 4
			},
			notes: [],
			vol: -3
		},
		{
			name: "roll",
			ch: 5,
			inst: {
				kind: "fm",
				voice: V.pluck,
				release: 4,
				mellow: 4
			},
			notes: [],
			pan: "L",
			vol: -7
		},
		{
			name: "flute",
			ch: 6,
			inst: {
				kind: "ssg",
				env: "swell",
				attack: .6,
				release: 1
			},
			notes: [],
			vol: -16
		}
	]);
	let strings = [];
	const accompany = (chords, rollEvery) => {
		for (const ch of chords) {
			strings = voiceLead(colour(ch.pcs, ch.root, c.scale), strings, 2, 55, 72, ch.root);
			strings.forEach((p, i) => B.add(`str${i + 1}`, ch.b, ch.d, p, .7));
			B.add("bass", ch.b, ch.d, 36 + (ch.bass - 36 + 120) % 12, .85);
			if (rollEvery) {
				const root = 48 + (ch.root - 48 + 120) % 12, third = ch.pcs.find((pc) => pc !== ch.root && (pc - ch.root + 12) % 12 <= 4) ?? (ch.root + 4) % 12, fifth = (ch.root + 7) % 12;
				const up = (pc, from) => from + (pc - from + 120) % 12;
				const fig = [
					root,
					up(fifth, root),
					root + 12,
					up(third, root + 12),
					root + 12,
					up(fifth, root)
				];
				for (let u = 0, k = 0; u < ch.d - 1e-6; u += rollEvery, k++) B.add("roll", ch.b + u, rollEvery * 1.6, fig[k % fig.length], k % 3 === 0 ? .75 : .55);
			}
		}
	};
	const S = c.sections;
	const block = (s, label, what, opts) => {
		const beats = (s.endBar - s.startBar) * bpb, ch = c.chords(s);
		accompany(ch, opts.roll);
		const mel = legato(centreOn(c.melody(s), opts.centre ?? 72), 2, beats);
		mel.forEach((n) => B.add("lead", n.b, n.d, n.p, .9));
		if (opts.thirds) mel.forEach((n) => B.add("harmony", n.b, n.d, scaleStep(n.p, -2, c.scale), .75));
		if (opts.flute) for (const x of ch) B.add("flute", x.b, x.d, 72 + (x.pcs[x.pcs.length - 1] - 72 + 120) % 12, .8);
		B.section(label, beats, what);
	};
	{
		const ch = c.chords(S.theme).slice(0, 4);
		const span = ch.length ? ch[ch.length - 1].b + ch[ch.length - 1].d : 16;
		accompany(ch, 1);
		B.section("Prelude", span, "the theme chords on strings and slow rolling arpeggios");
	}
	block(S.theme, `Theme (${S.theme.label})`, "singing lead over strings, bass and rolling eighths", { roll: .5 });
	if (S.theme2) block(S.theme2, `Theme (${S.theme2.label})`, "the second phrase, a high flute line joins", {
		roll: .5,
		flute: true
	});
	if (S.develop) block(S.develop, `Interlude (${S.develop.label})`, "quieter: rolls in quarters, flute on the top notes", {
		roll: 1,
		flute: true,
		centre: 69
	});
	block(S.climax, `Climax (${S.climax.label})`, "melody harmonised in thirds, strings open up", {
		roll: .5,
		thirds: true,
		centre: 74
	});
	{
		const s = S.last;
		let ch = c.chords(s);
		if (ch.length < 2) ch = c.chords(S.theme).slice(0, 2);
		const last = ch[ch.length - 1];
		accompany([...ch.slice(0, -1), {
			...last,
			d: last.d + 4
		}], 1);
		centreOn(c.motif, 72).forEach((n) => B.add("lead", n.b + 2, Math.max(1, n.d * 1.5), n.p, .7));
		B.section(`Coda (${s.label})`, last.b + last.d + 4, "the motif one last time over the closing chords");
	}
	const total = B.cursor;
	return {
		title,
		bpm: Math.round(c.bpm * .6 * 10) / 10,
		beats: total + 4,
		tracks: [...B.tracks.values()],
		lfo: 0,
		master: (b) => b > total - 8 ? -30 * Math.pow((b - (total - 8)) / 8, 1.5) : 0,
		rit: {
			from: total - 8,
			to: total,
			slow: .7
		},
		sections: B.sections
	};
}
function variation(c, title) {
	const { voices: V, bpb } = c;
	const B = new Builder([
		{
			name: "lead",
			ch: 0,
			inst: {
				kind: "fm",
				voice: V.lead,
				pms: 1
			},
			notes: [],
			auto: { feedback: void 0 }
		},
		{
			name: "third",
			ch: 1,
			inst: {
				kind: "fm",
				voice: V.lead,
				mellow: 4,
				pms: 1
			},
			notes: [],
			pan: "R",
			vol: -5
		},
		{
			name: "echo",
			ch: 2,
			inst: {
				kind: "fm",
				voice: V.lead,
				mellow: 6
			},
			notes: [],
			pan: "L",
			vol: -9
		},
		{
			name: "bass",
			ch: 3,
			inst: {
				kind: "fm",
				voice: V.bass
			},
			notes: [],
			vol: -1,
			auto: { brightness: (b) => -6 + 9 * (b % 16 / 16) }
		},
		{
			name: "pad",
			ch: 4,
			inst: {
				kind: "fm",
				voice: V.pad,
				attack: 16,
				sustain: true,
				mellow: 6
			},
			notes: [],
			vol: -9,
			auto: { detune: (b) => 7 * sin(b, 16) }
		},
		{
			name: "bell",
			ch: 5,
			inst: {
				kind: "fm",
				voice: V.bell
			},
			notes: [],
			pan: "L",
			vol: -6
		},
		{
			name: "arp",
			ch: 6,
			inst: {
				kind: "ssg",
				env: "pluck",
				inst: c.ssgArp
			},
			notes: [],
			vol: -8
		},
		{
			name: "arpEcho",
			ch: 7,
			inst: {
				kind: "ssg",
				env: "pluck",
				inst: c.ssgArp
			},
			notes: [],
			vol: -15
		},
		{
			name: "pad2",
			ch: 8,
			inst: {
				kind: "ssg",
				env: "swell",
				attack: .3,
				release: .4
			},
			notes: [],
			vol: -18
		},
		{
			name: "drums",
			ch: 10,
			inst: { kind: "rhythm" },
			notes: [],
			vol: -2
		}
	]);
	let padv = [];
	const S = c.sections;
	const block = (s, label, what, o) => {
		const beats = (s.endBar - s.startBar) * bpb, k = o.semis ?? 0;
		const ch = c.chords(s).map((x) => ({
			...x,
			root: (x.root + k) % 12,
			bass: (x.bass + k) % 12,
			pcs: x.pcs.map((p) => (p + k) % 12)
		}));
		const scale = c.scale.map((p) => (p + k) % 12);
		for (const x of ch) {
			padv = voiceLead(colour(x.pcs, x.root, scale), padv, 1, 60, 72, x.root);
			B.add("pad", x.b, x.d, padv[0], .6);
			B.add("pad2", x.b, x.d, padv[0] + 7 <= 84 ? 72 + ((x.pcs[1] ?? x.root) - 72 + 120) % 12 : padv[0], .6);
			const root = 36 + (x.bass - 36 + 120) % 12;
			for (let u = 0; u < x.d - 1e-6; u += .5) {
				const pos = (x.b + u) % bpb;
				if (o.bass === "pulse") B.add("bass", x.b + u, .4, root + (u * 2 % 2 ? 12 : 0), u % 1 ? .65 : .85);
				else if (o.bass === "syncop") {
					if (pos === 0 || pos === 1.5 || pos === 3) B.add("bass", x.b + u, pos === 1.5 ? 1.2 : .9, root + (pos === 1.5 ? 7 : 0), .85);
				} else if (u % 1 === 0) B.add("bass", x.b + u, .9, root + [
					0,
					4,
					7,
					9
				][(u | 0) % 4], .8);
			}
			const tones = colour(x.pcs, x.root, scale).map((pc) => 72 + (pc - 72 + 120) % 12).sort((p, q) => p - q);
			for (let u = 0, j = 0; u < x.d - 1e-6; u += o.arp, j++) {
				const p = tones[[
					0,
					1,
					2,
					3,
					2,
					1
				][j % 6] % tones.length] + (j % 12 >= 6 ? 12 : 0);
				B.add("arp", x.b + u, o.arp, p, .8);
				B.add("arpEcho", x.b + u + .75, o.arp, p, .7);
			}
		}
		const at = B.cursor;
		if (!o.noLead) {
			const mel = centreOn(c.melody(s), 72 + (o.octave ?? 0)).map((n) => ({
				...n,
				p: n.p + k
			}));
			mel.forEach((n) => B.add("lead", n.b, Math.max(.25, n.d), n.p, .9));
			if (o.thirds) mel.forEach((n) => B.add("third", n.b, Math.max(.25, n.d), scaleStep(n.p, -2, scale), .75));
			B.echo("lead", "echo", at, at + beats, .75, .6);
		} else {
			let near = 79 + k;
			for (const x of ch) {
				const m = motifOn(c.motif, x.pcs, near);
				m.forEach((n) => B.add("bell", x.b + n.b, Math.max(.5, n.d), n.p, .7));
				m.forEach((n) => B.add("lead", x.b + n.b + 2, Math.max(.5, n.d), n.p - 12, .6));
				near = m[m.length - 1]?.p ?? near;
			}
		}
		if (o.drums !== "none") for (let u = 0; u < beats - 1e-6; u += .5) {
			const bar = Math.floor(u / bpb), pos = u - bar * bpb, lastBar = bar === Math.floor((beats - .5) / bpb);
			if (o.fill && lastBar && pos >= 2) {
				B.add("drums", u, .25, pos >= 3 ? 1 : 4, .9);
				continue;
			}
			B.add("drums", u, .25, 3, pos % 1 ? .6 : .8);
			if (o.drums === "full") {
				if (pos === 0 || pos === 2.5) B.add("drums", u, .25, 0, 1);
				if (pos === 1 || pos === 3) B.add("drums", u, .25, 1, .9);
			} else if (pos === 0) B.add("drums", u, .25, 0, .9);
			if (u === 0) B.add("drums", u, .25, 2, .8);
		}
		B.section(label, beats, what);
	};
	{
		const ch = c.chords(S.theme).slice(0, 2);
		let at = 0;
		for (const x of ch) {
			const root = 36 + (x.bass - 36 + 120) % 12;
			for (let u = 0; u < Math.min(8, x.d); u += .5) B.add("bass", at + u, .4, root + (u * 2 % 2 ? 12 : 0), .7);
			motifOn(c.motif, x.pcs, 79).forEach((n) => B.add("bell", at + n.b, Math.max(.5, n.d), n.p, .7));
			at += Math.min(8, x.d);
		}
		B.section("Intro", at, "octave bass pulse and the motif on bells");
	}
	block(S.theme, `Theme (${S.theme.label})`, "the melody, new octave bass, glassy SSG arpeggio, half-time drums", {
		bass: "pulse",
		drums: "half",
		arp: .5
	});
	if (S.theme2) block(S.theme2, `Var. 1 (${S.theme2.label})`, "melody in thirds, syncopated bass, full groove", {
		bass: "syncop",
		drums: "full",
		thirds: true,
		arp: .25
	});
	if (S.develop) block(S.develop, `Var. 2 (${S.develop.label})`, "the motif traded between bells and lead, walking bass", {
		bass: "walk",
		drums: "half",
		arp: .25,
		noLead: true
	});
	if (S.extra) block(S.extra, `Var. 3 (${S.extra.label})`, "melody an octave up, octave bass, full groove, tom fill", {
		bass: "pulse",
		drums: "full",
		octave: 12,
		arp: .25,
		fill: true
	});
	{
		const ch = c.chords(S.theme).slice(0, 2);
		let at = 0;
		for (const x of ch) {
			const d = Math.min(8, x.d);
			voiceLead(colour(x.pcs, x.root, c.scale), [], 1, 60, 72).forEach((p) => B.add("pad", at, d, p, .7));
			B.add("pad2", at, d, 72 + ((x.pcs[1] ?? x.root) - 72 + 120) % 12, .7);
			motifOn(c.motif, x.pcs, 84).forEach((n) => B.add("bell", at + n.b, Math.max(.5, n.d), n.p, .6));
			at += d;
		}
		B.section("Breakdown", at, "drums and bass drop out: pads and the motif, before the key change");
	}
	block(S.climax, `Final (${S.climax.label}, +2)`, "up a whole step: lead an octave up, thirds, full drums", {
		semis: 2,
		bass: "syncop",
		drums: "full",
		thirds: true,
		octave: 12,
		arp: .25
	});
	{
		const x = c.chords(S.last)[0] ?? c.chords(S.theme)[0];
		const pcs = x.pcs.map((p) => (p + 2) % 12);
		voiceLead(pcs, [], 1, 60, 72).forEach((p) => B.add("pad", 0, 8, p, .7));
		B.add("bass", 0, 8, 36 + ((x.bass + 2) % 12 - 36 + 120) % 12, .9);
		B.add("drums", 0, .5, 0, 1);
		B.add("drums", 0, .5, 2, 1);
		motifOn(c.motif, pcs, 84).forEach((n) => B.add("bell", 1 + n.b, Math.max(.5, n.d), n.p, .7));
		B.section("Coda", 8, "one last chord and the motif");
	}
	const total = B.cursor;
	const fin = B.sections.find((x) => x.label.startsWith("Final"));
	B.tracks.get("lead").auto = fin ? { feedback: (b) => b >= fin.b && b < total - 8 ? 5 : -1 } : void 0;
	return {
		title,
		bpm: Math.round(c.bpm * 10) / 10,
		beats: total + 4,
		tracks: [...B.tracks.values()],
		lfo: 3,
		master: (b) => b > total - 4 ? -20 * ((b - (total - 4)) / 4) : 0,
		rit: {
			from: total - 8,
			to: total,
			slow: .8
		},
		sections: B.sections
	};
}
/** Arranges a song in a style from its analysis. */
function arrangeSong(song, a, style) {
	const c = extractCore(song, a);
	const name = song.tags?.title ?? "Song";
	if (style === "ambient") return ambient(c, `${name} (ambient arrangement)`);
	if (style === "adagio") return adagio(c, `${name} (adagio arrangement)`);
	return variation(c, `${name} (variation)`);
}
var CODE = [
	0,
	1,
	2,
	4,
	5,
	6
];
var dbToTL = (db) => Math.round(-db / .75);
/** Seconds at a beat (with the ritardando) and its inverse. */
function scoreClock(score) {
	const spb = 60 / score.bpm;
	const sec = (b) => {
		const r = score.rit;
		if (!r || b <= r.from) return b * spb;
		const L = r.to - r.from, k = 1 - r.slow, x = Math.min(b, r.to) - r.from;
		let s = r.from + L / k * -Math.log(1 - k * x / L);
		if (b > r.to) s += (b - r.to) / r.slow;
		return s * spb;
	};
	const beatAtSec = (t) => {
		let lo = 0, hi = score.beats + 64;
		for (let i = 0; i < 40; i++) {
			const m = (lo + hi) / 2;
			if (sec(m) < t) lo = m;
			else hi = m;
		}
		return lo;
	};
	return {
		sec,
		beatAtSec,
		end: sec(score.beats)
	};
}
/** A song FM voice retuned for a track's instrument, with the octave its carriers add. */
function fmInstrument(fm, I) {
	const V0 = fm.voices[I.voice - 1];
	if (!V0) return null;
	const carriers = CARRIERS[V0.alg];
	const ops = V0.ops.map((o, k) => {
		const x = { ...o };
		if (carriers.includes(k)) {
			if (I.attack !== void 0) x.ar = Math.min(x.ar, I.attack);
			if (I.release !== void 0) x.rr = Math.min(x.rr, I.release);
			if (I.sustain) x.sr = 0;
		} else if (I.mellow) x.tl = Math.min(127, x.tl + dbToTL(-I.mellow));
		return x;
	});
	return {
		V: {
			...V0,
			ops,
			pms: I.pms ?? 0,
			ams: I.ams ?? 0
		},
		shift: fmOctaveShift(V0, median$1(V0.notes.map((m) => m.p))),
		carriers
	};
}
/** F-number and block for a heard pitch on a voice whose carriers add `shift` semitones. */
function fmFnum(fmRate, pitch, shift, cents = 0) {
	const f = 440 * Math.pow(2, (pitch - shift - 69) / 12 + cents / 1200);
	for (let b = 0; b < 8; b++) {
		const fn = Math.round(f * 1048576 / (fmRate * Math.pow(2, b - 1)));
		if (fn < 2048) return [Math.max(1, fn), b];
	}
	return [2047, 7];
}
/** SSG amplitude (0–1, before level) of a note at time t, its key held from t0 to t1. */
function ssgEnvelope(ssg, I) {
	const frames = [];
	const S = I.inst ? ssg[I.inst - 1] : void 0;
	if (S) for (let k = 0; k < S.f.length / 5; k++) {
		const L = Math.min(15, S.f[k * 5]);
		frames.push(L ? Math.pow(10, 3 * (L - 15) / 20) : 0);
	}
	if (!frames.length) frames.push(1, .9, .8, .7, .6);
	const rel = I.release ?? .05;
	return {
		release: rel,
		at: (t, t0, t1) => {
			let x = I.env === "swell" ? Math.min(1, (t - t0) / Math.max(.01, I.attack ?? .3)) : frames[Math.min(frames.length - 1, Math.floor((t - t0) / .01))];
			if (t > t1) x *= Math.max(0, 1 - (t - t1) / rel);
			return x;
		}
	};
}
/** Renders a score to YM2608 register writes with the song's own sounds. */
function renderScore(song, score) {
	const fm = scanFM(song), ssg = scanSSG(song), adp = scanADPCM(song);
	const fmRate = song.clock / (72 * song.pd), ssgClk = song.clock * 2 / (4 * song.pd);
	const out = [];
	const w = (t, port, a, v) => out.push({
		t,
		c: port << 16 | a << 8 | v & 255
	});
	const { sec, beatAtSec, end } = scoreClock(score);
	const master = (b) => score.master?.(b) ?? 0;
	w(0, 0, 41, 128);
	w(0, 0, 39, 0);
	w(0, 0, 34, score.lfo !== void 0 ? 8 | score.lfo & 7 : 0);
	w(0, 0, 7, 56);
	for (let c = 0; c < 3; c++) w(0, 0, 8 + c, 0);
	for (const c of CODE) w(0, 0, 40, c);
	w(0, 0, 16, 191);
	w(0, 1, 0, 1);
	w(0, 1, 0, 0);
	for (const T of score.tracks) {
		const notes = [...T.notes].sort((x, y) => x.b - y.b);
		if (!notes.length) continue;
		const vol = T.vol ?? 0;
		const panBits = T.pan === "L" ? 128 : T.pan === "R" ? 64 : 192;
		if (T.inst.kind === "fm") {
			const made = fmInstrument(fm, T.inst);
			if (!made) continue;
			const { V, shift, carriers } = made, ops = V.ops;
			const port = T.ch >= 3 ? 1 : 0, cc = T.ch % 3, code = CODE[T.ch];
			for (const [addr, val] of fmVoiceRegisters(V)) w(0, port, addr + cc, addr === 180 ? panBits | V.ams << 4 | V.pms : val);
			const fnum = (pitch, cents) => fmFnum(fmRate, pitch, shift, cents);
			const carrierTL = (vel, b) => {
				const db = 20 * Math.log10(Math.max(1e-4, vel)) + vol + master(b);
				return ops.map((o, k) => carriers.includes(k) ? clamp$1(o.tl + dbToTL(db), 0, 127) : -1);
			};
			const writeTL = (t, tls) => tls.forEach((tl, k) => tl >= 0 && w(t, port, 64 + SLOT_OFFSETS[k] + cc, tl));
			const spans = [];
			let lastOff = -1;
			for (const n of notes) {
				const t0 = sec(n.b), t1 = Math.max(t0 + .01, sec(n.b + n.d) - .004);
				if (lastOff > t0 - .002) w(t0, 0, 40, code);
				const [fn, blk] = fnum(n.p, (T.auto?.detune?.(n.b) ?? 0) + (n.c ?? 0));
				writeTL(t0, carrierTL(n.v, n.b));
				w(t0, port, 164 + cc, blk << 3 | fn >> 8);
				w(t0, port, 160 + cc, fn & 255);
				w(t0, 0, 40, 240 | code);
				w(t1, 0, 40, code);
				lastOff = t1;
				spans.push({
					t0,
					t1,
					p: n.p,
					v: n.v
				});
			}
			const A = T.auto ?? {};
			const varyMaster = !!score.master;
			if (A.brightness || A.feedback || A.detune || A.pms || varyMaster) {
				let si = 0, lastB = "", lastFb = -1, lastDet = "", lastPms = -1, lastTL = "";
				for (let t = 0; t < end; t += .03) {
					while (si + 1 < spans.length && spans[si + 1].t0 <= t) si++;
					const sp = spans[si];
					if (!sp || sp.t0 > t || t > sp.t1 + 3) continue;
					const b = beatAtSec(t);
					if (A.brightness) {
						const db = A.brightness(b);
						const tls = ops.map((o, k) => carriers.includes(k) ? -1 : clamp$1(o.tl + dbToTL(db), 0, 127));
						const key = tls.join();
						if (key !== lastB) {
							writeTL(t, tls);
							lastB = key;
						}
					}
					if (A.feedback) {
						const f = A.feedback(b);
						const fb = f < 0 ? V.fb : clamp$1(Math.round(f), 0, 7);
						if (fb !== lastFb) w(t, port, 176 + cc, fb << 3 | V.alg);
						lastFb = fb;
					}
					if (A.pms) {
						const p = clamp$1(Math.round(A.pms(b)), 0, 7);
						if (p !== lastPms) w(t, port, 180 + cc, panBits | V.ams << 4 | p);
						lastPms = p;
					}
					if (A.detune && t > sp.t0 + .001) {
						const [fn, blk] = fnum(sp.p, A.detune(b));
						const key = `${fn},${blk}`;
						if (key !== lastDet) {
							w(t, port, 164 + cc, blk << 3 | fn >> 8);
							w(t, port, 160 + cc, fn & 255);
							lastDet = key;
						}
					}
					if (varyMaster) {
						const tls = carrierTL(sp.v, b);
						const key = tls.join();
						if (key !== lastTL) writeTL(t, tls);
						lastTL = key;
					}
				}
			}
		} else if (T.inst.kind === "ssg") {
			const I = T.inst;
			const c = T.ch - 6;
			const E = ssgEnvelope(ssg, I);
			const env = (_n, t, t0, t1) => E.at(t, t0, t1);
			let ni = -1, lastV = -1, lastTp = -1;
			for (let t = 0; t < end; t += .01) {
				while (ni + 1 < notes.length && sec(notes[ni + 1].b) <= t + 1e-6) ni++;
				let v = 0;
				if (ni >= 0) {
					const n = notes[ni], t0 = sec(n.b), t1 = sec(n.b + n.d);
					const amp = env(n, t, t0, t1) * n.v * Math.pow(10, (vol + master(beatAtSec(t))) / 20);
					v = amp > 0 ? clamp$1(Math.round(15 + 20 * Math.log10(amp) / 3), 0, 15) : 0;
					const tp = clamp$1(Math.round(ssgClk / (7040 * Math.pow(2, (n.p - 69) / 12))), 1, 4095);
					if (tp !== lastTp) {
						w(t, 0, c * 2, tp & 255);
						w(t, 0, c * 2 + 1, tp >> 8);
						lastTp = tp;
					}
				}
				if (v !== lastV) w(t, 0, 8 + c, v);
				lastV = v;
			}
		} else if (T.inst.kind === "adpcm") {
			const V = adp[T.inst.sample - 1];
			if (!V) continue;
			const R = /* @__PURE__ */ new Uint8Array(256);
			let regs = null;
			for (let i = 0; i < song.times.length && !regs; i++) {
				const cmd = song.cmds[i];
				if (!(cmd >> 16 & 1)) continue;
				const a = cmd >> 8 & 255, v = cmd & 255;
				if (a > 16) continue;
				R[a] = v;
				if (a === 0 && v & 128 && Math.abs(song.times[i] - V.t) < .002) regs = R.slice();
			}
			if (!regs) continue;
			const base = samplePitch$1(V) ?? 60;
			const dn0 = regs[9] | regs[10] << 8;
			for (const n of notes) {
				const t0 = sec(n.b);
				const dn = clamp$1(Math.round(dn0 * Math.pow(2, (n.p - base) / 12)), 1, 65535);
				w(t0, 1, 0, 1);
				w(t0, 1, 0, 0);
				w(t0, 1, 1, regs[1] & 63 | panBits);
				for (const a of [
					2,
					3,
					4,
					5,
					12,
					13
				]) w(t0, 1, a, regs[a]);
				w(t0, 1, 9, dn & 255);
				w(t0, 1, 10, dn >> 8);
				w(t0, 1, 11, clamp$1(Math.round(regs[11] * n.v * Math.pow(10, (vol + master(n.b)) / 20)), 0, 255));
				w(t0, 1, 0, 160);
				w(sec(n.b + n.d), 1, 0, 1);
			}
		} else {
			w(0, 0, 17, clamp$1(Math.round(48 + vol / .75), 0, 63));
			const byTime = /* @__PURE__ */ new Map();
			for (const n of notes) {
				const k = Math.round(sec(n.b) * 1e4);
				byTime.set(k, [...byTime.get(k) ?? [], n]);
			}
			for (const [k, hits] of byTime) {
				const t = k / 1e4;
				let mask = 0;
				for (const h of hits) {
					const d = h.p & 7;
					if (d > 5) continue;
					const lvl = clamp$1(Math.round(31 + (20 * Math.log10(Math.max(.001, h.v)) + master(h.b)) / .75), 0, 31);
					w(t, 0, 24 + d, panBits | lvl);
					mask |= 1 << d;
				}
				if (mask) w(t, 0, 16, mask);
			}
		}
	}
	for (const c of CODE) w(end, 0, 40, c);
	for (let c = 0; c < 3; c++) w(end + 3, 0, 8 + c, 0);
	w(end + 3, 1, 0, 1);
	const idx = out.map((_, i) => i).sort((x, y) => out[x].t - out[y].t || x - y);
	const times = new Float64Array(idx.length), cmds = new Uint32Array(idx.length);
	idx.forEach((k, i) => {
		times[i] = out[k].t;
		cmds[i] = out[k].c;
	});
	return {
		times,
		cmds,
		dur: end + 3.5,
		sectionTimes: score.sections.map((s) => sec(s.b))
	};
}
// src/pmd.ts
/**
* PMD MML for an arranged score, in the dialect of OPNAvoid (the web PMD editor): compile it
* there, or with a PMD compiler, to a `.M` song.
*
* Parts A–F are FM, G–I SSG, J ADPCM; rhythm-unit shots ride on a free part as instant
* `\b \s \c \h \t \i` commands. Tempo is Timer B (`T`), 24 ticks per quarter. Each FM track
* gets its retuned voice as an `@n = { … }` definition. Its automation becomes PMD commands
* between tied pieces of a note: brightness switches between variants of the voice whose
* modulators sit 1.5 dB apart, `FB` sets feedback, `D` detune, and vibrato depth is PMD's
* software LFO (`M` / `*1`). SSG envelopes and fades are `v` steps, the ritardando `T` steps.
* (`O` and `H` are avoided: OPNAvoid's compiler gives them opcodes pmdwin reads otherwise.)
* Levels follow OPNAvoid's player (pmdwin), as measured for its VGM exporter: FM 19 TL steps
* down, rhythm master 4 steps down, SSG `o` one octave lower, PPC samples at 16 kHz on `o4 g`.
*/
var TPQ = 24;
var RHYTHM_MASTER_SHIFT = -4;
var SSG_VOLUME = [
	0,
	1,
	3,
	4,
	5,
	5,
	6,
	7,
	8,
	9,
	10,
	11,
	12,
	13,
	14,
	15
];
var PPC_BASE_DELTA_N = 18875;
var PPC_BASE_MIDI = 67;
var NOTE_NAMES = [
	"c",
	"c+",
	"d",
	"d+",
	"e",
	"f",
	"f+",
	"g",
	"g+",
	"a",
	"a+",
	"b"
];
var DRUMS = [
	"b",
	"s",
	"c",
	"h",
	"t",
	"i"
];
/** Vibrato depth of the chip's PMS settings, in cents. */
var PMS_CENTS = [
	0,
	3.4,
	6.7,
	10,
	14,
	20,
	40,
	80
];
var LENGTHS = [
	[96, "1"],
	[72, "2."],
	[48, "2"],
	[36, "4."],
	[24, "4"],
	[18, "8."],
	[12, "8"],
	[9, "16."],
	[8, "12"],
	[6, "16"],
	[4, "24"],
	[3, "32"],
	[2, "48"],
	[1, "96"]
];
/** How often automation and fades are sampled, in ticks. */
var AUTO_STEP = 6;
var clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
var db = (v) => 20 * Math.log10(Math.max(1e-4, v));
/** Timer B value for a tempo: PMD counts 24 ticks per quarter on a 2304 / 7987200 s step. */
var pmdTimerB = (bpm) => clamp(Math.round(256 - 479232e3 / (TPQ * 2304 * bpm)), 0, 250);
/** PMD .PPC bank: 30-byte magic, next free 32-byte unit, 256 (start, stop) pairs, data from unit 0x26. */
function buildPpc(samples) {
	const units = samples.map((s) => Math.max(1, Math.ceil(s.length / 32)));
	const next = 38 + units.reduce((a, b) => a + b, 0);
	if (next - 1 > 8191) throw new RangeError("ADPCM samples exceed the OPNA 256 KiB");
	const head = 1056;
	const bytes = new Uint8Array(head + (next - 38) * 32);
	const view = new DataView(bytes.buffer);
	[..."ADPCM DATA for  PMD ver.4.4-  "].forEach((c, i) => bytes[i] = c.charCodeAt(0));
	view.setUint16(30, next, true);
	let unit = 38, at = head;
	samples.forEach((data, i) => {
		view.setUint16(32 + i * 4, unit, true);
		view.setUint16(34 + i * 4, unit + units[i] - 1, true);
		bytes.set(data, at);
		bytes.fill(128, at + data.length, at + units[i] * 32);
		unit += units[i];
		at += units[i] * 32;
	});
	return bytes;
}
var push = (m, t, ...tokens) => m.set(t, [...m.get(t) ?? [], ...tokens]);
/** The registers the song had set when it first started this sample. */
function adpcmStartRegs(song, V) {
	const R = /* @__PURE__ */ new Uint8Array(256);
	for (let i = 0; i < song.times.length; i++) {
		const cmd = song.cmds[i];
		if (!(cmd >> 16 & 1)) continue;
		const a = cmd >> 8 & 255, v = cmd & 255;
		if (a > 16) continue;
		R[a] = v;
		if (a === 0 && v & 128 && Math.abs(song.times[i] - V.t) < .002) return R.slice();
	}
	return null;
}
/** Fundamental of a sample by autocorrelation, as a MIDI pitch. */
function samplePitch(V) {
	const pcm = decodeADPCM(V.data), rate = V.rate || 16e3;
	const s0 = Math.min(Math.floor(pcm.length / 4), Math.floor(rate * .1)), N = Math.min(2048, pcm.length - s0 - Math.ceil(rate / 50));
	if (N < 256) return 60;
	let best = 0, lag = 0;
	for (let L = Math.floor(rate / 1e3); L <= Math.ceil(rate / 50); L++) {
		let xy = 0, xx = 0, yy = 0;
		for (let i = 0; i < N; i++) {
			const x = pcm[s0 + i], y = pcm[s0 + i + L];
			xy += x * y;
			xx += x * x;
			yy += y * y;
		}
		const r = xy / Math.sqrt(xx * yy || 1);
		if (r > best) {
			best = r;
			lag = L;
		}
	}
	return best > .6 ? 69 + 12 * Math.log2(rate / lag / 440) : 60;
}
/** Writes one part's lines: notes, rests and the commands between them. */
function writePart(part, end, marks) {
	const out = [];
	let line = `${part.letter} ${part.head.join(" ")}`.trimEnd(), octave;
	const state = /* @__PURE__ */ new Map();
	const emit = (token) => {
		const k = /^(@|V|v|p|P|w|D|FB|M|\*)-?\d/.exec(token)?.[1];
		if (k) {
			if (state.get(k) === token) return;
			state.set(k, token);
			if (k === "@") state.delete("FB");
		}
		if (line.length + token.length > 96) {
			out.push(line);
			line = part.letter;
		}
		line += ` ${token}`;
	};
	const cuts = [.../* @__PURE__ */ new Set([...part.at.keys(), ...marks.keys()])].filter((t) => t > 0 && t < end).sort((a, b) => a - b);
	for (const t of part.at.get(0) ?? []) emit(t);
	const pieces = [];
	let t = 0;
	for (const s of part.spans) {
		if (s.t0 > t) pieces.push({
			t0: t,
			t1: s.t0,
			span: null
		});
		pieces.push({
			t0: s.t0,
			t1: s.t1,
			span: s
		});
		t = s.t1;
	}
	if (t < end) pieces.push({
		t0: t,
		t1: end,
		span: null
	});
	for (const piece of pieces) {
		const s = piece.span;
		const bounds = [
			piece.t0,
			...cuts.filter((c) => c > piece.t0 && c < piece.t1),
			piece.t1
		];
		for (let i = 0; i + 1 < bounds.length; i++) {
			const b0 = bounds[i];
			if (b0 > 0) {
				const mark = marks.get(b0);
				if (mark) {
					if (line !== part.letter) out.push(line);
					out.push(`; ${mark}`);
					line = part.letter;
				}
				for (const tok of part.at.get(b0) ?? []) emit(tok);
			}
			let name = "r";
			if (s) {
				if (i === 0) for (const tok of s.pre) emit(tok);
				const o = Math.floor(s.p / 12) - 1 + part.octaveShift;
				if (o !== octave) {
					emit(`o${o}`);
					octave = o;
				}
				name = NOTE_NAMES[(s.p % 12 + 12) % 12];
			}
			let left = bounds[i + 1] - b0;
			const last = i + 2 === bounds.length;
			for (const [ticks, len] of LENGTHS) while (left >= ticks) {
				left -= ticks;
				emit(`${name}${len}${s && (left || !last) ? "&" : ""}`);
			}
		}
	}
	out.push(line);
	return out;
}
/**
* Detail levels, tried in turn until the song fits: SSG envelope steps at least this many
* ticks apart, FM detunes smaller than this many cents dropped, drum levels in steps of this
* size, note edges on a grid of this many ticks.
*/
var DETAIL = [
	{
		ssgStep: 1,
		minCents: 0,
		drumStep: 1,
		grid: 1,
		what: ""
	},
	{
		ssgStep: 3,
		minCents: 10,
		drumStep: 2,
		grid: 1,
		what: "SSG envelopes in 3-tick steps, detunes under 10 cents dropped, drum levels in 1.5 dB steps"
	},
	{
		ssgStep: 6,
		minCents: 1200,
		drumStep: 2,
		grid: 1,
		what: "SSG envelopes in 1/16 steps, no detune"
	},
	{
		ssgStep: 6,
		minCents: 1200,
		drumStep: 4,
		grid: 3,
		what: "notes on a 1/32 grid, SSG envelopes in 1/16 steps, no detune"
	},
	{
		ssgStep: 12,
		minCents: 1200,
		drumStep: 4,
		grid: 6,
		what: "notes on a 1/16 grid, SSG envelopes in 1/8 steps, no detune"
	},
	{
		ssgStep: 1e400,
		minCents: 1200,
		drumStep: 4,
		grid: 6,
		what: "notes on a 1/16 grid, SSG at its peak level, no detune"
	}
];
/** Compiled size from the MML: about half a byte per character of part data and voices (measured
* 0.46–0.58 on 16 songs; the high end is used). */
var estimateBytes = (mml) => Math.round(.58 * mml.split("\n").reduce((n, l) => n + (l.startsWith(";") || l.startsWith("#") ? 0 : l.length), 0));
/** One chip channel's notes from all its tracks, one at a time: a note is cut where the next begins. */
function channelNotes(tracks, grid) {
	const all = tracks.flatMap((T) => T.notes.map((n) => ({
		n,
		T
	}))).sort((a, b) => a.n.b - b.n.b);
	const out = [];
	const snap = (b) => Math.round(b * TPQ / grid) * grid;
	for (const { n, T } of all) {
		const t0 = snap(n.b), t1 = Math.max(t0 + grid, snap(n.b + n.d));
		const prev = out[out.length - 1];
		if (prev && t0 <= prev.t0) continue;
		if (prev && prev.t1 > t0) prev.t1 = t0;
		out.push({
			n,
			t0,
			t1,
			T
		});
	}
	return out;
}
/**
* Writes a score as PMD MML for OPNAvoid, with the song's own voices and samples. A song too
* big for PMD's 64 KB is written with less detail, level by level, until it fits.
*/
function scoreToPMD(song, score, opts = {}) {
	const budget = opts.maxBytes ?? 6e4;
	let r = null;
	for (let d = 0; d < DETAIL.length; d++) {
		r = writeScore(song, score, opts, d);
		if (r.bytes <= budget) return r;
	}
	r.warnings.push(`still about ${r.bytes} bytes compiled: over PMD's 64 KB, it may not load`);
	return {
		...r,
		mml: r.mml.replace("\n\n", `\n; WARNING: about ${r.bytes} bytes compiled, over PMD's 64 KB\n\n`)
	};
}
function writeScore(song, score, opts, detail) {
	const L = DETAIL[detail];
	const fm = opts.scans?.fm ?? scanFM(song), ssg = opts.scans?.ssg ?? scanSSG(song), adp = opts.scans?.adp ?? scanADPCM(song);
	const fmRate = song.clock / (72 * song.pd);
	const { sec } = scoreClock(score);
	const master = (b) => score.master?.(b) ?? 0;
	const end = Math.round(score.beats * TPQ);
	const warnings = [];
	const ppcName = `${(opts.fileName ?? score.title).replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 8) || "song"}.ppc`;
	const T0 = pmdTimerB(score.bpm);
	const panOf = (t) => `p${t.pan === "L" ? 2 : t.pan === "R" ? 1 : 3}`;
	const defs = /* @__PURE__ */ new Map();
	const defLines = [];
	const parts = [];
	const byCh = /* @__PURE__ */ new Map();
	for (const t of score.tracks) if (t.notes.length) byCh.set(t.ch, [...byCh.get(t.ch) ?? [], t]);
	const samples = [];
	for (const [ch, tracks] of [...byCh].sort((a, b) => a[0] - b[0])) {
		if (ch === 10) continue;
		const notes = channelNotes(tracks, L.grid);
		const label = tracks.map((t) => t.name).join(", ");
		if (ch < 6) {
			const made = /* @__PURE__ */ new Map();
			for (const T of tracks) {
				const m = T.inst.kind === "fm" ? fmInstrument(fm, T.inst) : null;
				if (m) made.set(T, m);
				else warnings.push(`${T.name}: no FM voice, skipped`);
			}
			const voiceAt = (T, bright) => {
				const { V, carriers } = made.get(T);
				const off = Math.round(-bright / 1.5) * 2;
				const values = [
					V.alg,
					V.fb,
					...V.ops.flatMap((o, k) => [
						o.ar,
						o.dr,
						o.sr,
						o.rr,
						o.sl,
						carriers.includes(k) ? o.tl : clamp(o.tl + off, 0, 127),
						o.ks,
						o.ml,
						o.dt,
						o.am
					])
				];
				const key = values.join(",");
				let id = defs.get(key);
				if (id === void 0) {
					defs.set(key, id = defs.size);
					const src = T.inst.kind === "fm" ? T.inst.voice : 0;
					const what = off ? `, modulators ${off > 0 ? "" : "+"}${(-off * .75).toFixed(1)} dB` : "";
					defLines.push(`; @${id}: ${T.name} (song voice ${src}${what})`, `@${id} = { ${values.join(", ")} }`);
				}
				return `@${id}`;
			};
			const vOf = (T, v, b) => clamp(108 + Math.round((db(v) + (T.vol ?? 0) + master(b)) / .75), 0, 127);
			const lfoOf = (pms) => {
				const cents = PMS_CENTS[clamp(Math.round(pms), 0, 7)];
				return cents ? `M8,1,${Math.max(1, Math.round(cents / 3.4))},2` : "*0";
			};
			const detune = (T, n, cents) => {
				if (Math.abs(cents) < L.minCents) return "D0";
				const [fn] = fmFnum(fmRate, n.p, made.get(T).shift);
				return `D${Math.round(fn * (Math.pow(2, cents / 1200) - 1))}`;
			};
			const kept = notes.filter((x) => made.has(x.T));
			const spans = kept.map(({ n, t0, t1, T }) => {
				const A = T.auto ?? {};
				const pre = [voiceAt(T, A.brightness?.(n.b) ?? 0), panOf(T)];
				if (A.feedback) pre.push(`FB${A.feedback(n.b) < 0 ? made.get(T).V.fb : clamp(Math.round(A.feedback(n.b)), 0, 7)}`);
				const pms = A.pms?.(n.b) ?? made.get(T).V.pms;
				const lfo = lfoOf(pms);
				pre.push(...lfo === "*0" ? ["*0"] : [lfo, "*1"]);
				pre.push(detune(T, n, (A.detune?.(n.b) ?? 0) + (n.c ?? 0)), `V${vOf(T, n.v, n.b)}`);
				return {
					t0,
					t1,
					p: Math.round(n.p - made.get(T).shift),
					pre
				};
			});
			const at = /* @__PURE__ */ new Map();
			kept.forEach(({ n, t0, t1, T }, i) => {
				const A = T.auto ?? {};
				if (!A.brightness && !A.feedback && !A.pms && !A.detune && !score.master) return;
				const ring = Math.min(i + 1 < kept.length ? kept[i + 1].t0 : end, t1 + 96);
				const last = {};
				for (let t = t0 + AUTO_STEP; t < ring; t += AUTO_STEP) {
					const b = t / TPQ;
					let newVoice = false;
					const set = (k, tok, force = false) => {
						if (last[k] !== void 0 && (force || last[k] !== tok)) push(at, t, tok);
						last[k] = tok;
					};
					if (last.at === void 0) {
						last["@"] = voiceAt(T, A.brightness?.(n.b) ?? 0);
						if (A.feedback) last.FB = `FB${A.feedback(n.b) < 0 ? made.get(T).V.fb : clamp(Math.round(A.feedback(n.b)), 0, 7)}`;
						last.M = lfoOf(A.pms?.(n.b) ?? made.get(T).V.pms);
						last.D = detune(T, n, (A.detune?.(n.b) ?? 0) + (n.c ?? 0));
						last.V = `V${vOf(T, n.v, n.b)}`;
						last.at = "1";
					}
					if (A.brightness) {
						const tok = voiceAt(T, A.brightness(b));
						newVoice = tok !== last["@"];
						set("@", tok);
					}
					if (A.feedback) {
						const f = A.feedback(b);
						set("FB", `FB${f < 0 ? made.get(T).V.fb : clamp(Math.round(f), 0, 7)}`, newVoice);
					}
					if (A.pms) {
						const tok = lfoOf(A.pms(b));
						if (tok !== "*0") set("M", tok);
					}
					if (A.detune) set("D", detune(T, n, A.detune(b) + (n.c ?? 0)));
					if (score.master && t < t1) set("V", `V${vOf(T, n.v, b)}`);
				}
			});
			parts.push({
				letter: "ABCDEF"[ch],
				label: `FM${ch + 1}: ${label}`,
				head: [`T${T0}`],
				spans,
				at,
				octaveShift: 0
			});
		} else if (ch < 9) {
			const envs = /* @__PURE__ */ new Map();
			for (const T of tracks) if (T.inst.kind === "ssg") envs.set(T, ssgEnvelope(ssg, T.inst));
			const at = /* @__PURE__ */ new Map();
			const spans = [];
			const kept = notes.filter((x) => envs.has(x.T));
			kept.forEach(({ n, t0, t1, T }, i) => {
				const E = envs.get(T), I = T.inst;
				const next = i + 1 < kept.length ? kept[i + 1].t0 : end;
				const s0 = sec(t0 / TPQ), s1 = sec(t1 / TPQ);
				let stop = t1;
				while (stop < next && sec(stop / TPQ) < s1 + E.release) stop++;
				const mode = I.mode ?? 1;
				const span = {
					t0,
					t1: Math.max(t0 + 1, stop),
					p: n.p,
					pre: [`P${mode}`]
				};
				if (mode & 2) span.pre.push(`w${I.noise ?? 0}`);
				let lastV = -1, lastStep = t0;
				const vAt = (t) => {
					const amp = E.at(sec(t / TPQ), s0, s1) * n.v * Math.pow(10, ((T.vol ?? 0) + master(t / TPQ)) / 20);
					return SSG_VOLUME[amp > 0 ? clamp(Math.round(15 + db(amp) / 3), 0, 15) : 0];
				};
				if (L.ssgStep === 1e400) {
					let peak = 0;
					for (let t = t0; t < Math.min(span.t1, t0 + TPQ); t++) peak = Math.max(peak, vAt(t));
					span.pre.push(`v${peak}`);
				} else for (let t = t0; t < span.t1; t++) {
					const v = vAt(t);
					if (v !== lastV && (t === t0 || t - lastStep >= L.ssgStep || v === 0)) {
						if (t === t0) span.pre.push(`v${v}`);
						else push(at, t, `v${v}`);
						lastV = v;
						lastStep = t;
					}
				}
				spans.push(span);
			});
			parts.push({
				letter: "GHI"[ch - 6],
				label: `SSG ${"ABC"[ch - 6]}: ${label}`,
				head: [`T${T0}`],
				spans,
				at,
				octaveShift: -1
			});
		} else {
			const info = /* @__PURE__ */ new Map();
			const spans = [];
			for (const { n, t0, t1, T } of notes) {
				if (T.inst.kind !== "adpcm") continue;
				const num = T.inst.sample;
				let x = info.get(num);
				if (!x) {
					const V = adp[num - 1];
					const regs = V && adpcmStartRegs(song, V);
					if (!V || !regs) {
						warnings.push(`ADPCM sample ${num} not found`);
						info.set(num, x = {
							k: -1,
							base: 0,
							dn0: 0,
							level: 0
						});
					} else {
						samples.push(V);
						const native = T.inst.native;
						info.set(num, x = {
							k: samples.length - 1,
							base: native ? 60 : samplePitch(V),
							dn0: regs[9] | regs[10] << 8,
							level: native ? 255 : regs[11]
						});
					}
				}
				if (x.k < 0) continue;
				const dn = x.dn0 * Math.pow(2, (n.p - x.base) / 12);
				const level = clamp(Math.round(x.level * n.v * Math.pow(10, ((T.vol ?? 0) + master(n.b)) / 20)), 0, 255);
				spans.push({
					t0,
					t1,
					p: Math.round(PPC_BASE_MIDI + 12 * Math.log2(dn / PPC_BASE_DELTA_N)),
					pre: [
						`@${x.k}`,
						panOf(T),
						`V${level}`
					]
				});
			}
			parts.push({
				letter: "J",
				label: `ADPCM: ${label}`,
				head: [`T${T0}`],
				spans,
				at: /* @__PURE__ */ new Map(),
				octaveShift: 0
			});
		}
	}
	const rhythm = byCh.get(10)?.[0];
	if (rhythm) {
		const letter = [..."JIHGFEDCBA"].find((l) => !parts.some((p) => p.letter === l));
		let host = parts.find((p) => p.letter === letter);
		if (!host && letter) parts.push(host = {
			letter,
			label: `rhythm: ${rhythm.name}`,
			head: [`T${T0}`],
			spans: [],
			at: /* @__PURE__ */ new Map(),
			octaveShift: 0
		});
		if (!host) {
			host = parts.reduce((a, b) => b.spans.length < a.spans.length ? b : a);
			host.label += ` + rhythm: ${rhythm.name}`;
		}
		push(host.at, 0, `\\V${clamp(Math.round(48 + (rhythm.vol ?? 0) / .75) + RHYTHM_MASTER_SHIFT, 0, 63)}`);
		const levels = [];
		for (const n of [...rhythm.notes].sort((a, b) => a.b - b.b)) {
			const d = n.p & 7;
			if (d > 5) continue;
			const t = Math.round(n.b * TPQ / L.grid) * L.grid, lvl = clamp(Math.round((31 + (db(n.v) + master(n.b)) / .75) / L.drumStep) * L.drumStep, 0, 31);
			if (levels[d] !== lvl) push(host.at, t, `\\v${DRUMS[d]}${lvl}`);
			levels[d] = lvl;
			push(host.at, t, `\\${DRUMS[d]}`);
		}
	}
	parts.sort((a, b) => "ABCDEFGHIJ".indexOf(a.letter) - "ABCDEFGHIJ".indexOf(b.letter));
	if (!parts.length) throw new Error("nothing to write");
	const lead = parts[0];
	if (score.rit) {
		const { from, to, slow } = score.rit, k = 1 - slow;
		let lastT = T0;
		for (let b = Math.ceil(from); b <= score.beats; b++) {
			const T = pmdTimerB(score.bpm * (b >= to ? slow : 1 - k * (b - from) / (to - from)));
			if (T !== lastT) push(lead.at, b * TPQ, `T${T}`);
			lastT = T;
		}
	}
	if (score.loop !== void 0 && score.loop > 0) {
		const t = Math.round(score.loop * TPQ);
		if (t < end) for (const p of parts) p.at.set(t, ["L", ...p.at.get(t) ?? []]);
	}
	const ppc = samples.length ? buildPpc(samples.map((V) => V.data)) : null;
	const marks = new Map(score.sections.map((s) => [Math.round(s.b * TPQ), s.label]));
	const bars = (t) => `bar ${Math.floor(t / 96) + 1}`;
	const lines = [
		`#Title ${score.title}`,
		...song.tags?.artist ? [`#Composer ${song.tags.artist}`] : [],
		...song.tags?.game ? [`#Memo From ${song.tags.game}`] : [],
		`#Arranger ${opts.arranger ?? "opna-3d arrangeSong"}`,
		...ppc ? [`#PPCFile ${ppcName}`] : [],
		"",
		`; ${score.title}: ${score.bpm.toFixed(2)} BPM (T${T0}), 24 ticks per quarter, ${Math.round(sec(score.beats))} s.`,
		"; Written for OPNAvoid (PMD-style dialect); FM levels, rhythm and SSG octave follow its player.",
		"; Brightness = voice variants (@) with the modulators 1.5 dB apart, FB = feedback, D = detune,",
		";   M/*1 = vibrato on the software LFO (OPNAvoid compiles O and H to other opcodes: not used).",
		...(opts.notes ?? []).map((x) => `; ${x}`),
		...L.what ? [`; Written with less detail to fit PMD's 64 KB: ${L.what}.`] : [],
		"; Form:",
		...score.sections.map((s) => `;   ${bars(Math.round(s.b * TPQ)).padEnd(8)} ${s.label}${s.what ? `: ${s.what}` : ""}`),
		...ppc ? [`; ADPCM: ${samples.length} sample${samples.length > 1 ? "s" : ""} in ${ppcName} (J @k = sample k).`] : [],
		...warnings.map((w) => `; WARNING: ${w}`),
		"",
		...defLines
	];
	for (const p of parts) lines.push("", `; ${p.label}`, ...writePart(p, end, marks));
	const mml = lines.join("\n") + "\n";
	return {
		mml,
		ppc,
		ppcName,
		ticks: end,
		warnings,
		bytes: estimateBytes(mml),
		detail
	};
}
// src/transcribe.ts
var median = (a) => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
var PAN = [
	"",
	"R",
	"L",
	"C"
];
/** The song's notes as a score on the analysis' beat grid. */
function songToScore(song, a, opts = {}) {
	const fm = opts.scans?.fm ?? scanFM(song);
	const regs = readRegisters(song);
	const g = a.grid, bpb = g.beatsPerBar;
	const b0 = beatAt(g, 0), lead = b0 < 0 ? Math.ceil(-b0 / bpb) * bpb : 0;
	const beat = (t) => beatAt(g, t) + lead;
	const tracks = /* @__PURE__ */ new Map();
	const track = (key, make) => {
		let T = tracks.get(key);
		if (!T) tracks.set(key, T = make());
		return T;
	};
	const note = (t, d, p, v, c) => {
		const b = beat(t);
		return {
			b,
			d: Math.max(1 / 24, beat(t + d) - b),
			p,
			v,
			...c ? { c } : {}
		};
	};
	const panAt = (ch, t) => historyAt(regs.pan[ch], t + .002, [0, 3])[1];
	const levelAt = (ch, t) => historyAt(regs.level[ch], t + .002, [0, 0])[1];
	const shiftOf = /* @__PURE__ */ new Map();
	for (let ch = 0; ch < 6; ch++) for (const n of a.notes[ch]) {
		const V = fm.voices[n.voice - 1];
		const side = panAt(ch, n.t);
		if (!V || !side) continue;
		let shift = shiftOf.get(V.n);
		if (shift === void 0) shiftOf.set(V.n, shift = fmOctaveShift(V, median(V.notes.map((m) => m.p))));
		const own = -.75 * Math.min(...CARRIERS[V.alg].map((k) => V.ops[k].tl));
		const v = Math.pow(10, (levelAt(ch, n.t) - own) / 20);
		const heard = n.p + shift, p = Math.round(heard);
		track(`${ch}:${V.n}:${side}`, () => ({
			name: `FM${ch + 1} voice ${V.n}${side === 3 ? "" : " " + PAN[side]}`,
			ch,
			inst: {
				kind: "fm",
				voice: V.n,
				pms: V.pms
			},
			notes: [],
			pan: PAN[side]
		})).notes.push(note(n.t, n.d, p, v, Math.round((heard - p) * 100)));
	}
	for (let ch = 6; ch < 9; ch++) for (const n of a.notes[ch]) {
		const [, tone, noise, period] = historyAt(regs.mix[ch - 6], n.t + .002, [
			0,
			true,
			false,
			0
		]);
		const mode = (tone ? 1 : 0) | (noise ? 2 : 0);
		if (!mode) continue;
		track(`${ch}:${n.voice}:${mode}:${noise ? period : 0}`, () => ({
			name: `SSG ${"ABC"[ch - 6]} instrument ${n.voice}${mode === 1 ? "" : mode === 2 ? " noise" : " tone+noise"}`,
			ch,
			inst: {
				kind: "ssg",
				env: "pluck",
				inst: n.voice,
				release: .02,
				mode,
				noise: noise ? period : void 0
			},
			notes: []
		})).notes.push(note(n.t, n.d, Math.round(n.p), 1));
	}
	for (const n of a.notes[9] ?? []) {
		const side = panAt(9, n.t);
		if (!side) continue;
		track(`9:${n.voice}:${side}`, () => ({
			name: `ADPCM sample ${n.voice}`,
			ch: 9,
			inst: {
				kind: "adpcm",
				sample: n.voice,
				native: true
			},
			notes: [],
			pan: PAN[side]
		})).notes.push(note(n.t, n.d, n.p, Math.pow(10, levelAt(9, n.t) / 20)));
	}
	if (regs.hits.length) track("rhythm", () => ({
		name: "rhythm",
		ch: 10,
		inst: { kind: "rhythm" },
		notes: [],
		vol: 11.25
	})).notes.push(...regs.hits.map((h) => note(h.t, .05, h.drum, Math.pow(10, h.db / 20))));
	const dur = song.dur ?? (song.times.length ? song.times[song.times.length - 1] : 0);
	return {
		title: song.tags?.title ?? "Song",
		bpm: g.bpm ?? 120,
		beats: Math.ceil(beat(dur)),
		tracks: [...tracks.values()].sort((x, y) => x.ch - y.ch),
		sections: a.sections.map((s) => ({
			label: s.label,
			b: s.startBar * bpb + lead,
			what: ""
		})),
		...song.loopT && song.loopT > 0 ? { loop: beat(song.loopT) } : {}
	};
}
export { ADPCM_FORMATS, CARRIERS, CHANNEL_COUNT, CHANNEL_LABELS, CHORD_QUALITIES, DRUM_NAMES, FEEDBACK_NAMES, FM_FORMATS, MIDI_PPQ, MODE_NAMES, ROLE_NAMES, SLOT_OFFSETS, SSG_FORMATS, SSG_FRAME, TEXT_FORMATS, WK1800_TONES, adpcmSampleFiles, analyseSong, analyseTempo, arrangeSong, barAt, beatAt, bpmAt, buildGrid, buildPpc, channelKind, chordName, chordsInBar, crc32, decodeADPCM, detectChords, estimateKeys, exportMidiWK1800, findCopies, fitPentatonic, fitScale, chList as fmChannelList, fmFnum, fmInstrument, fmOctaveShift, fmTone, fmVoiceRegisters, fmtDuration, fmtTime, formatSongAnalysis, furnaceADPCM, furnaceFM, furnaceFiles, furnaceSSG, furnaceSong, hex2, historyAt, hx, leadSheet, matchChord, noteName, noteStats, pcName, pcOf, planAdagio, planAmbient, planRemix, pmdTimerB, prefersFlats, readRegisters, renderRemix, renderScore, romanNumeral, samplePCM, scanADPCM, scanFM, scanSSG, scoreClock, scoreToPMD, signedDetune, soloSpans, songToScore, sChan as ssgChannelList, ssgEnvelope, ssgKind, timeAtBeat, wavBytes, zipBytes };

//# sourceMappingURL=index.js.map