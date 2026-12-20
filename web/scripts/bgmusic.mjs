// Background music for the tutorial video: the finished song, looped very quietly under the whole
// video, and silent whenever the app itself makes a sound (a note being tried, the song playing).
//
// By default the song is taken from the video's own last playthrough, so nothing else is needed.
//
//   node scripts/bgmusic.mjs <video.mp4> [--out file.mp4] [--music file.wav] [--song-after seconds] [--level -20]
//
//   --music       an audio file to loop instead of the tutorial's song (scripts/render.mjs makes one from songs)
//   --song-after  the last playthrough starts after this time (default: the last caption but one of the .srt next to the video)
//   --level       loudness of the music, in dB under the song as it plays in the app
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'

const RATE = 48000
/** the song: 4 orders of 64 rows, 6 ticks a row, 60 ticks a second */
const SONG_SECONDS = (4 * 64 * 6) / 60
const WINDOW = 0.02
/** quieter than this, the app is silent */
const SILENCE = 10 ** (-52 / 20)
/** the music is gone this long before a sound, stays away this long after it, then comes back this slowly */
const LEAD = 0.35
const HOLD = 1.3
const BACK = 1.6

const ffmpeg = (args) =>
  new Promise((resolve, reject) =>
    spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'inherit'] }).on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`)))),
  )

/**
 * `input`'s sound with the song under it, written to `output` (the picture is copied as it is).
 * `songAfter`: seconds; the first sound after it is the start of a clean playthrough of the song.
 * `music`: an audio file to loop instead of the song.
 */
export async function addMusic(input, output, { songAfter = 0, music, level = -20 }) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nin8tracker-music-'))
  try {
    const raw = path.join(temp, 'in.pcm')
    await ffmpeg(['-i', input, '-vn', '-f', 's16le', '-ac', '2', '-ar', String(RATE), raw])
    const bytes = fs.readFileSync(raw)
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length >> 1)
    const frames = pcm.length >> 1

    // how loud the app is, window by window
    const size = Math.round(RATE * WINDOW)
    const windows = Math.ceil(frames / size)
    const active = new Uint8Array(windows)
    for (let w = 0; w < windows; w++) {
      let sum = 0
      const end = Math.min(frames, (w + 1) * size)
      for (let i = w * size; i < end; i++) {
        const l = pcm[i * 2] / 32768
        const r = pcm[i * 2 + 1] / 32768
        sum += l * l + r * r
      }
      active[w] = Math.sqrt(sum / (2 * (end - w * size))) > SILENCE ? 1 : 0
    }

    let song
    let songLen
    let songFrom = 0
    if (music) {
      // music of its own: brought to the loudness of the app's sound, so `level` means the same either way
      const file = path.join(temp, 'music.pcm')
      await ffmpeg(['-i', music, '-vn', '-f', 's16le', '-ac', '2', '-ar', String(RATE), file])
      const data = fs.readFileSync(file)
      const samples = new Int16Array(data.buffer, data.byteOffset, data.length >> 1)
      let peak = 1
      for (const v of samples) peak = Math.max(peak, Math.abs(v))
      let appPeak = 1
      for (const v of pcm) appPeak = Math.max(appPeak, Math.abs(v))
      const scale = appPeak / peak / 32768
      song = Float32Array.from(samples, (v) => v * scale)
      songLen = samples.length >> 1
    } else {
      // the song: from the first sound after `songAfter`
      let start = Math.floor(songAfter / WINDOW)
      while (start < windows && !active[start]) start++
      songFrom = start * size
      songLen = Math.round(SONG_SECONDS * RATE)
      if (songFrom + songLen > frames) throw new Error(`no full playthrough of the song after ${songAfter} s`)
      song = Float32Array.from(pcm.subarray(songFrom * 2, (songFrom + songLen) * 2), (v) => v / 32768)
    }
    // the two ends meet without a click
    const seam = Math.round(RATE * 0.03)
    for (let i = 0; i < seam; i++) {
      const k = i / seam
      for (const at of [i, songLen - 1 - i]) {
        song[at * 2] *= k
        song[at * 2 + 1] *= k
      }
    }

    // how much of the music is let through, window by window
    const since = new Float32Array(windows)
    const until = new Float32Array(windows)
    let last = -Infinity
    for (let w = 0; w < windows; w++) {
      if (active[w]) last = w
      since[w] = (w - last) * WINDOW
    }
    let next = Infinity
    for (let w = windows - 1; w >= 0; w--) {
      if (active[w]) next = w
      until[w] = (next - w) * WINDOW
    }
    const clamp = (v) => Math.max(0, Math.min(1, v))
    const total = frames / RATE
    const open = Float32Array.from({ length: windows + 1 }, (_, w) => {
      if (w >= windows) return 0
      const t = w * WINDOW
      const edges = Math.min(clamp(t / 1.5), clamp((total - 2 - t) / 1.5))
      return active[w] ? 0 : Math.min(clamp((until[w] - 0.05) / LEAD), clamp((since[w] - HOLD) / BACK), edges)
    })

    const gain = 10 ** (level / 20)
    const out = new Int16Array(pcm.length)
    for (let i = 0; i < frames; i++) {
      const w = Math.floor(i / size)
      const k = (i - w * size) / size
      const g = gain * (open[w] + (open[w + 1] - open[w]) * k)
      const at = (i % songLen) * 2
      for (let c = 0; c < 2; c++) {
        const v = pcm[i * 2 + c] + song[at + c] * g * 32767
        out[i * 2 + c] = Math.max(-32768, Math.min(32767, Math.round(v)))
      }
    }
    const mixed = path.join(temp, 'out.pcm')
    fs.writeFileSync(mixed, Buffer.from(out.buffer))
    const sameFile = path.resolve(input) === path.resolve(output)
    const target = sameFile ? path.join(temp, `out${path.extname(output)}`) : output
    await ffmpeg(['-i', input, '-f', 's16le', '-ac', '2', '-ar', String(RATE), '-i', mixed, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', target])
    if (sameFile) fs.copyFileSync(target, output)
    const share = open.reduce((sum, v) => sum + v, 0) / open.length
    return { songFrom: songFrom / RATE, share }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: opt, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: 'string' }, music: { type: 'string' }, 'song-after': { type: 'string' }, level: { type: 'string', default: '-20' } },
  })
  const cwd = process.env.INIT_CWD ?? '.'
  const input = positionals[0] && path.resolve(cwd, positionals[0])
  if (!input || !fs.existsSync(input)) {
    console.error('usage: node scripts/bgmusic.mjs <video.mp4> [--out file.mp4] [--song-after seconds] [--level -20]')
    process.exit(1)
  }
  let songAfter = Number(opt['song-after'])
  const music = opt.music ? path.resolve(cwd, opt.music) : undefined
  if (music && !fs.existsSync(music)) {
    console.error(`missing ${music}`)
    process.exit(1)
  }
  if (music) songAfter = 0
  else if (!Number.isFinite(songAfter)) {
    const srt = input.replace(/\.[^.]+$/, '.srt')
    const times = fs.existsSync(srt) ? [...fs.readFileSync(srt, 'utf8').matchAll(/^(\d+):(\d+):(\d+),(\d+) -->/gm)] : []
    const at = times[times.length - 2]
    if (!at) {
      console.error('no --song-after, and no .srt next to the video to find the last playthrough with')
      process.exit(1)
    }
    songAfter = Number(at[1]) * 3600 + Number(at[2]) * 60 + Number(at[3]) + Number(at[4]) / 1000
  }
  const output = path.resolve(cwd, opt.out ?? input.replace(/(\.[^.]+)$/, '-music$1'))
  const res = await addMusic(input, output, { songAfter, music, level: Number(opt.level) })
  console.log(`saved ${output}  (${music ? path.basename(music) : `song taken from ${res.songFrom.toFixed(2)} s`}, music heard ${Math.round(res.share * 100)}% of the time)`)
}
