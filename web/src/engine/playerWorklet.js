// Furnace Web audio worklet: plays PCM chunks rendered by the engine worker.
// Plain JS on purpose: it is loaded as-is by audioWorklet.addModule().
class FurnacePlayerProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.queue = []
    this.offset = 0
    this.gen = 0
    this.enginePort = null
    // offline: nothing is played; the page asks for the audio a video frame at a time (`step`)
    this.offline = false
    this.port.onmessage = (ev) => {
      if (ev.data.type === 'port') {
        this.enginePort = ev.data.port
        this.enginePort.onmessage = (e) => this.onEngine(e.data)
      } else if (ev.data.type === 'offline') {
        this.offline = ev.data.on
      } else if (ev.data.type === 'step') {
        const frames = ev.data.frames
        // all of it or none: a frame is never built from half of its audio
        const ready = this.queue.reduce((sum, chunk) => sum + chunk.l.length, 0) - this.offset >= frames
        const l = new Float32Array(ready ? frames : 0)
        const r = new Float32Array(ready ? frames : 0)
        if (ready) this.consume(l, r)
        this.port.postMessage({ type: 'stepped', id: ev.data.id, ready, l, r }, [l.buffer, r.buffer])
      }
    }
  }

  onEngine(msg) {
    if (msg.type === 'flush') {
      this.queue.length = 0
      this.offset = 0
      this.gen = msg.gen
    } else if (msg.type === 'chunk' && msg.gen === this.gen) {
      this.queue.push(msg)
    }
  }

  process(_inputs, outputs) {
    const out = outputs[0]
    if (!this.offline) this.consume(out[0], out[1] ?? out[0])
    return true
  }

  consume(outL, outR) {
    let pos = 0
    while (pos < outL.length && this.queue.length > 0) {
      const chunk = this.queue[0]
      if (this.offset === 0) {
        this.port.postMessage({ type: 'pos', order: chunk.order, row: chunk.row, peaks: chunk.peaks, regs: chunk.regs, preview: chunk.preview })
      }
      const n = Math.min(outL.length - pos, chunk.l.length - this.offset)
      outL.set(chunk.l.subarray(this.offset, this.offset + n), pos)
      if (outR !== outL) outR.set(chunk.r.subarray(this.offset, this.offset + n), pos)
      pos += n
      this.offset += n
      if (this.offset >= chunk.l.length) {
        this.queue.shift()
        this.offset = 0
        this.enginePort?.postMessage({ type: 'consumed', gen: chunk.gen, frames: chunk.l.length })
      }
    }
  }
}

registerProcessor('furnace-player', FurnacePlayerProcessor)
