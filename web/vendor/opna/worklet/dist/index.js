import { a as MUTE_ALL, c as RHYTHM_VOICES, d as BASE_RATE, f as DEFAULT_CLOCK, i as METER_COUNT, l as decodeRhythmROM, n as ADPCM_MEMORY_SIZE, o as RHYTHM_NAMES, r as Chip, s as RHYTHM_ROM_SIZE, t as Player, u as synthDrums } from "./core-CgzQIgcm.js";
// src/processor.ts?worker&url
var processor_default = new URL("opna-processor.js", import.meta.url).href;
// src/constants.ts
/** Name the processor registers under, for `new AudioWorkletNode(ctx, PROCESSOR_NAME)`. */
var PROCESSOR_NAME = "opna-player";
/** Frames between status messages. */
var STATUS_INTERVAL = 2048;
// src/client.ts
/**
* Main-thread client for the OPNA AudioWorklet: loads the processor, creates the node
* and wraps the message protocol in typed methods.
*/
/** URL of the bundled processor module, for `audioWorklet.addModule()`. */
var processorUrl = processor_default;
var loadedModules = /* @__PURE__ */ new WeakMap();
function addModuleOnce(ctx, url) {
	let perCtx = loadedModules.get(ctx);
	if (!perCtx) loadedModules.set(ctx, perCtx = /* @__PURE__ */ new Map());
	let p = perCtx.get(url);
	if (!p) {
		p = ctx.audioWorklet.addModule(url);
		p.catch(() => perCtx.delete(url));
		perCtx.set(url, p);
	}
	return p;
}
async function workletTransport(ctx, url, emit) {
	if (!ctx.audioWorklet) throw new Error("AudioWorklet is not available");
	await addModuleOnce(ctx, url);
	const node = new AudioWorkletNode(ctx, PROCESSOR_NAME, {
		numberOfInputs: 0,
		numberOfOutputs: 1,
		outputChannelCount: [2]
	});
	node.port.onmessage = (e) => emit(e.data);
	return {
		node,
		mode: "worklet",
		post: (m, transfer) => node.port.postMessage(m, transfer),
		dispose: () => {
			node.port.onmessage = null;
			node.port.close();
		}
	};
}
function scriptProcessorTransport(ctx, emit) {
	const player = new Player(ctx.sampleRate), node = ctx.createScriptProcessor(STATUS_INTERVAL, 0, 2);
	node.onaudioprocess = (ev) => {
		const b = ev.outputBuffer;
		player.render(b.getChannelData(0), b.getChannelData(1), b.length);
		emit(player.status());
	};
	return {
		node,
		mode: "script-processor",
		post: (m) => {
			player.msg(m);
			emit(player.status());
		},
		dispose: () => {
			node.onaudioprocess = null;
		}
	};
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
async function createOPNA(context, options = {}) {
	const listeners = /* @__PURE__ */ new Set();
	let last = null;
	const emit = (s) => {
		if (!s || s.type !== "st") return;
		last = s;
		for (const l of listeners) l(s);
	};
	let t;
	try {
		t = await workletTransport(context, String(options.processorUrl ?? processorUrl), emit);
	} catch (err) {
		if (options.fallback === false || typeof context.createScriptProcessor !== "function") throw err;
		console.warn("@opna/worklet: AudioWorklet unavailable, running on the main thread instead.", err);
		t = scriptProcessorTransport(context, emit);
	}
	const destination = options.destination === void 0 ? context.destination : options.destination;
	if (destination) t.node.connect(destination);
	const send = (m, transfer = []) => t.post(m, transfer);
	const aud = (m) => send({
		type: "aud",
		...m
	});
	return {
		context,
		node: t.node,
		mode: t.mode,
		get status() {
			return last;
		},
		send,
		onStatus(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		load(song, { autoplay = false, transfer = false } = {}) {
			const m = {
				type: "load",
				clock: song.clock,
				pd: song.pd,
				times: song.times,
				cmds: song.cmds,
				loopIdx: song.loopIdx,
				loopT: song.loopT,
				dur: song.dur,
				blocks: song.blocks,
				autoplay
			};
			send(m, transfer ? [
				song.times.buffer,
				song.cmds.buffer,
				...song.blocks.map((b) => b.data.buffer)
			] : []);
		},
		play: () => send({ type: "play" }),
		pause: () => send({ type: "pause" }),
		stop: () => send({ type: "stop" }),
		seek: (seconds) => send({
			type: "seek",
			t: seconds
		}),
		setMix: (g, master) => send({
			type: "mix",
			g,
			master
		}),
		setMute: (mask) => send({
			type: "mute",
			mask
		}),
		setSolo: (spans) => send(spans ? {
			type: "solo",
			on: true,
			spans
		} : {
			type: "solo",
			on: false
		}),
		setLoop: (forever) => send({
			type: "loop",
			forever
		}),
		loadRhythmROM: (data) => send({
			type: "rom",
			data
		}),
		setRhythmSample: (i, data, rate, transfer = false) => send({
			type: "rwav",
			i,
			data,
			rate
		}, transfer ? [data.buffer] : []),
		useSynthRhythm: () => send({ type: "rsynth" }),
		audition: {
			fmVoice: (regs, lfo = 0) => aud({
				op: "voice",
				regs,
				lfo
			}),
			ssgVoice: (v) => aud({
				op: "ssgvoice",
				v
			}),
			adpcmVoice: (data, dn, lvl = 255, rep = false) => aud({
				op: "adpvoice",
				data,
				dn,
				lvl,
				rep
			}),
			noteOn: (kind, note) => aud({
				op: "on",
				kind,
				note
			}),
			noteOff: (kind, note) => aud({
				op: "off",
				kind,
				note
			}),
			allOff: (kind) => aud({
				op: "alloff",
				kind
			})
		},
		dispose() {
			listeners.clear();
			t.node.disconnect();
			t.dispose();
		}
	};
}
export { ADPCM_MEMORY_SIZE, BASE_RATE, Chip, DEFAULT_CLOCK, METER_COUNT, MUTE_ALL, PROCESSOR_NAME, Player, RHYTHM_NAMES, RHYTHM_ROM_SIZE, RHYTHM_VOICES, STATUS_INTERVAL, createOPNA, decodeRhythmROM, processorUrl, synthDrums };

//# sourceMappingURL=index.js.map