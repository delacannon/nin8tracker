// src/util.ts
/** Reads `n` bytes at `o` as Latin-1 text. */
var ascii = (u, o, n) => String.fromCharCode(...u.subarray(o, o + n));
/** Decodes text, falling back to UTF-8 when the encoding is unsupported. */
var decodeText = (b, enc) => {
	try {
		return new TextDecoder(enc).decode(b);
	} catch {
		return new TextDecoder().decode(b);
	}
};
/** True if the bytes start with the gzip magic number. */
var isGzip = (u) => u[0] === 31 && u[1] === 139;
/** Gunzips with the platform's DecompressionStream (browsers, Node 18+). */
var gunzip = async (u) => {
	if (typeof DecompressionStream === "undefined") throw new Error("this browser cannot unpack .vgz files");
	const stream = new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
};
var finish = (o, T, Cm, t) => {
	const song = {
		...o,
		times: Float64Array.from(T),
		cmds: Uint32Array.from(Cm)
	};
	if (song.loopIdx >= T.length) song.loopIdx = -1;
	song.dur = Math.max(song.dur || 0, t);
	return song;
};
// src/s98.ts
/**
* Parses an S98 log (v1–v3). Keeps the first YM2608, else YM2203, else PSG device.
* @throws if the file has none of those devices.
*/
function parseS98(u) {
	const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), len = u.length, r32 = (o) => o + 4 <= len ? dv.getUint32(o, true) : 0;
	const ver = u[3] - 48, sync = (r32(4) || 10) / (r32(8) || 1e3), tagOff = r32(16), dataOff = r32(20), loopOff = r32(24);
	let devs = [];
	const rd = (n, b) => {
		if (n > 0 && n < 16) for (let i = 0; i < n; i++) devs.push({
			type: r32(b + i * 16),
			clock: r32(b + i * 16 + 4)
		});
	};
	if (ver >= 3) rd(r32(28), 32);
	else if (ver === 2) rd(r32(32), 36);
	if (!devs.length) devs = [{
		type: 4,
		clock: 7987200
	}];
	let di = devs.findIndex((d) => d.type === 4), kind = "opna", chip = "YM2608", pd = 2;
	if (di < 0) {
		di = devs.findIndex((d) => d.type === 2);
		kind = "opn";
		chip = "YM2203";
		pd = 1;
	}
	if (di < 0) {
		di = devs.findIndex((d) => d.type === 1 || d.type === 15);
		kind = "psg";
		chip = "PSG";
		pd = 1;
	}
	if (di < 0) throw new Error("it has no YM2608, YM2203 or PSG device");
	const real = devs[di].clock || (kind === "opna" ? 7987200 : 3993600);
	const o = {
		kind,
		chip,
		pd,
		real,
		clock: kind === "psg" ? real * 2 : real,
		loopIdx: -1,
		loopT: 0,
		dur: 0,
		blocks: [],
		tags: {},
		format: `S98 v${ver}`,
		q: sync
	};
	const T = [], Cm = [];
	let t = 0, p = dataOff;
	while (p < len) {
		if (loopOff && p === loopOff && o.loopIdx < 0) {
			o.loopIdx = T.length;
			o.loopT = t * sync;
		}
		const c = u[p++];
		if (c === 255) {
			t++;
			continue;
		}
		if (c === 254) {
			let n = 0, sh = 0, b;
			do {
				b = u[p++];
				n += (b & 127) * 2 ** sh;
				sh += 7;
			} while (b & 128 && p < len && sh < 35);
			t += n + 2;
			continue;
		}
		if (c === 253) break;
		const a = u[p], v = u[p + 1];
		p += 2;
		if (c >> 1 === di) {
			const port = c & 1;
			if ((kind === "opna" || !port) && (kind !== "psg" || a < 16)) {
				T.push(t * sync);
				Cm.push(port << 16 | a << 8 | v);
			}
		}
	}
	if (tagOff && tagOff < len) {
		let b = u.subarray(tagOff);
		const z = b.indexOf(0);
		if (z >= 0) b = b.subarray(0, z);
		if (ver >= 3 && ascii(b, 0, 5) === "[S98]") {
			b = b.subarray(5);
			let enc = "shift_jis";
			if (b[0] === 239 && b[1] === 187 && b[2] === 191) {
				enc = "utf-8";
				b = b.subarray(3);
			}
			for (const line of decodeText(b, enc).split(/\r?\n/)) {
				const i = line.indexOf("=");
				if (i > 0) o.tags[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
			}
		} else o.tags.title = decodeText(b, "shift_jis").trim();
	}
	return finish(o, T, Cm, t * sync);
}
// src/vgm.ts
var VGM_RATE$1 = 44100;
/**
* Parses a VGM log (uncompressed). Keeps the first YM2608, else YM2203, else AY-3-8910.
* @throws if the file has none of those chips.
*/
function parseVGM(u) {
	const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), len = u.length, r32 = (o) => o + 4 <= len ? dv.getUint32(o, true) : 0;
	const ver = r32(8);
	let data = 64;
	if (ver >= 336 && r32(52)) data = 52 + r32(52);
	const H = (o) => o + 4 <= data ? r32(o) : 0, c2608 = H(72) & 0x3fffffff, c2203 = H(68) & 0x3fffffff, cAY = H(116) & 0x3fffffff;
	const loopAbs = H(28) ? 28 + H(28) : 0, gd3 = H(20) ? 20 + H(20) : 0;
	const base = {
		dur: H(24) / VGM_RATE$1,
		loopIdx: -1,
		loopT: 0,
		blocks: [],
		tags: {},
		format: `VGM ${(ver >> 8).toString(16)}.${(ver & 255).toString(16).padStart(2, "0")}`,
		q: 1 / VGM_RATE$1
	};
	let o;
	if (c2608) o = {
		kind: "opna",
		chip: "YM2608",
		clock: c2608,
		pd: 2,
		real: c2608,
		...base
	};
	else if (c2203) o = {
		kind: "opn",
		chip: "YM2203",
		clock: c2203,
		pd: 1,
		real: c2203,
		...base
	};
	else if (cAY) o = {
		kind: "psg",
		chip: "AY-3-8910",
		clock: cAY * 2,
		pd: 1,
		real: cAY,
		...base
	};
	else throw new Error("it has no YM2608, YM2203 or AY chip");
	const T = [], Cm = [];
	let t = 0, p = data;
	const ev = (port, a, v) => {
		T.push(t / VGM_RATE$1);
		Cm.push(port << 16 | a << 8 | v);
	};
	while (p < len) {
		if (p === loopAbs && o.loopIdx < 0) {
			o.loopIdx = T.length;
			o.loopT = t / VGM_RATE$1;
		}
		const c = u[p];
		if (c === 102) break;
		if (c === 97) {
			t += u[p + 1] | u[p + 2] << 8;
			p += 3;
			continue;
		}
		if (c === 98) {
			t += 735;
			p++;
			continue;
		}
		if (c === 99) {
			t += 882;
			p++;
			continue;
		}
		if ((c & 240) === 112) {
			t += (c & 15) + 1;
			p++;
			continue;
		}
		if ((c & 240) === 128) {
			t += c & 15;
			p++;
			continue;
		}
		if (c === 103) {
			const type = u[p + 2], size = r32(p + 3) & 0x7fffffff;
			if (type === 129 && o.kind === "opna" && size > 8) o.blocks.push({
				addr: r32(p + 11),
				data: u.slice(p + 15, Math.min(len, p + 7 + size))
			});
			p += 7 + size;
			continue;
		}
		if (c === 104) {
			p += 12;
			continue;
		}
		if (o.kind === "opna" && (c === 86 || c === 87)) {
			ev(c - 86, u[p + 1], u[p + 2]);
			p += 3;
			continue;
		}
		if (o.kind === "opn" && c === 85) {
			ev(0, u[p + 1], u[p + 2]);
			p += 3;
			continue;
		}
		if (o.kind === "psg" && c === 160) {
			const a = u[p + 1];
			if (a < 16) ev(0, a, u[p + 2]);
			p += 3;
			continue;
		}
		if (c >= 48 && c <= 63 || c === 79 || c === 80 || c === 148) {
			p += 2;
			continue;
		}
		if (c >= 64 && c <= 78 || c >= 81 && c <= 95 || c >= 160 && c <= 191) {
			p += 3;
			continue;
		}
		if (c >= 192 && c <= 223) {
			p += 4;
			continue;
		}
		if (c >= 224) {
			p += 5;
			continue;
		}
		if (c === 144 || c === 145 || c === 149) {
			p += 5;
			continue;
		}
		if (c === 146) {
			p += 6;
			continue;
		}
		if (c === 147) {
			p += 11;
			continue;
		}
		if (c === 100) {
			p += 4;
			continue;
		}
		p++;
	}
	if (gd3 && gd3 + 12 <= len && ascii(u, gd3, 4) === "Gd3 ") o.tags = readGd3(u, gd3, r32);
	return finish(o, T, Cm, t / VGM_RATE$1);
}
function readGd3(u, gd3, r32) {
	let q = gd3 + 12;
	const end = Math.min(u.length, q + r32(gd3 + 8)), S = [];
	while (q < end && S.length < 11) {
		let x = "";
		while (q + 1 < end) {
			const ch = u[q] | u[q + 1] << 8;
			q += 2;
			if (!ch) break;
			x += String.fromCharCode(ch);
		}
		S.push(x);
	}
	return {
		title: S[0] || S[1],
		game: S[2] || S[3],
		system: S[4] || S[5],
		artist: S[6] || S[7],
		year: S[8]
	};
}
// src/write-vgm.ts
var VGM_RATE = 44100;
/**
* Writes a YM2608 register log as an uncompressed VGM 1.51 file, with the ADPCM memory
* as data blocks (type 0x81) and GD3 tags. The inverse of `parseVGM` for OPNA logs.
*/
function writeVGM(o) {
	const out = new Array(256).fill(0);
	const u32 = (n) => [
		n & 255,
		n >>> 8 & 255,
		n >>> 16 & 255,
		n >>> 24 & 255
	];
	for (const b of o.blocks ?? []) {
		out.push(103, 102, 129, ...u32(8 + b.data.length), ...u32(262144), ...u32(b.addr));
		for (let i = 0; i < b.data.length; i++) out.push(b.data[i]);
	}
	let at = 0;
	const wait = (n) => {
		while (n > 0) if (n <= 16) {
			out.push(112 + n - 1);
			n = 0;
		} else {
			const k = Math.min(65535, n);
			out.push(97, k & 255, k >> 8);
			n -= k;
		}
	};
	for (let i = 0; i < o.cmds.length; i++) {
		const target = Math.round(o.times[i] * VGM_RATE);
		if (target > at) {
			wait(target - at);
			at = target;
		}
		const c = o.cmds[i];
		out.push(c >> 16 & 1 ? 87 : 86, c >> 8 & 255, c & 255);
	}
	const tail = Math.round((o.tail ?? 1) * VGM_RATE);
	wait(tail);
	at += tail;
	out.push(102);
	const t = o.tags ?? {};
	const strings = [
		t.title,
		"",
		t.game,
		"",
		t.system,
		"",
		t.artist,
		"",
		t.year,
		t.ripper,
		t.notes
	];
	const gd = [];
	for (const s of strings) {
		for (const ch of s ?? "") {
			const c = ch.charCodeAt(0);
			gd.push(c & 255, c >> 8);
		}
		gd.push(0, 0);
	}
	const gd3At = out.length;
	out.push(71, 100, 51, 32, ...u32(256), ...u32(gd.length), ...gd);
	const head = (pos, v) => out.splice(pos, 4, ...u32(v));
	out.splice(0, 4, 86, 103, 109, 32);
	head(4, out.length - 4);
	head(8, 337);
	head(20, gd3At - 20);
	head(24, at);
	head(52, 204);
	head(72, o.clock);
	return Uint8Array.from(out);
}
// src/index.ts
/**
* @opna/formats — parsers for VGM, VGZ and S98 register logs of the YM2608 (OPNA),
* YM2203 (OPN) and AY/PSG.
*/
/** File extensions this package reads. */
var SONG_EXTENSIONS = [
	".vgm",
	".vgz",
	".s98"
];
/**
* Detects and parses a VGM, VGZ (gzipped VGM) or S98 file.
* @throws with a readable message if the file is not a song or has no writes for its chip.
*/
async function parseSong(bytes) {
	let u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	if (isGzip(u)) u = await gunzip(u);
	const head = ascii(u, 0, 4), song = head === "Vgm " ? parseVGM(u) : head.startsWith("S98") ? parseS98(u) : null;
	if (!song) throw new Error("it is not a VGM, VGZ or S98 file");
	if (!song.times.length) throw new Error(`it has no ${song.chip} writes`);
	return song;
}
export { SONG_EXTENSIONS, gunzip, isGzip, parseS98, parseSong, parseVGM, writeVGM };

//# sourceMappingURL=index.js.map