// Renders songs to one WAV with the app's own engine: each file is opened in the app (a VGM / S98 log
// is transcribed to a Furnace module on the way in, as File > Import does) and exported as audio.
// The songs follow one another, each fading out, with a short breath in between.
//
//   node scripts/render.mjs <song> [song...] --out merged.wav [--fade 2.5] [--gap 0.6]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, fade: { type: 'string', default: '2.5' }, gap: { type: 'string', default: '0.6' } },
})
const cwd = process.env.INIT_CWD ?? '.'
const songs = positionals.map((file) => path.resolve(cwd, file))
if (songs.length === 0 || !opt.out || songs.some((file) => !fs.existsSync(file))) {
  console.error('usage: node scripts/render.mjs <song> [song...] --out merged.wav')
  process.exit(1)
}
const out = path.resolve(cwd, opt.out)
const FADE = Number(opt.fade)
const GAP = Number(opt.gap)

const run = (cmd, args) =>
  new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (chunk) => (text += chunk))
    proc.on('exit', (code) => (code === 0 ? resolve(text.trim()) : reject(new Error(`${cmd} exited with ${code}`))))
  })

const up = (url) => fetch(url).then(() => true, () => false)
let appUrl = 'http://localhost:5173/'
let server = null
if (!(await up(appUrl))) {
  server = await createServer({ root: path.resolve(import.meta.dirname, '..'), logLevel: 'warn' })
  await server.listen()
  appUrl = server.resolvedUrls?.local[0] ?? appUrl
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nin8tracker-render-'))
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', (err) => console.error('page error:', err.message))
  await page.goto(appUrl)
  await page.waitForFunction(() => window.kiln?.getState().status === 'ready')
  const parts = []
  for (const [i, file] of songs.entries()) {
    await page.setInputFiles('input[type=file]', file)
    await page.waitForFunction((name) => window.kiln.getState().song !== null && !window.kiln.getState().loading && window.kiln.getState().fileName.startsWith(name), path.basename(file).replace(/\.[^.]+$/, ''), { timeout: 120_000 })
    const error = await page.evaluate(() => window.kiln.getState().loadError)
    if (error) throw new Error(`${path.basename(file)}: ${error}`)
    // the audio comes back in pieces: one string of the whole file would be too long
    const size = await page.evaluate(async () => {
      const res = await window.kiln.export('wav', 0)
      if (!res.data) throw new Error(res.error || 'export failed')
      window.__wav = res.data
      return res.data.length
    })
    const wav = path.join(temp, `${i}.wav`)
    const fd = fs.openSync(wav, 'w')
    const STEP = 3 << 20
    for (let at = 0; at < size; at += STEP) {
      const b64 = await page.evaluate(
        ([from, to]) => {
          const bytes = window.__wav.subarray(from, to)
          let text = ''
          for (let k = 0; k < bytes.length; k += 0x8000) text += String.fromCharCode(...bytes.subarray(k, k + 0x8000))
          return btoa(text)
        },
        [at, Math.min(size, at + STEP)],
      )
      fs.writeSync(fd, Buffer.from(b64, 'base64'))
    }
    fs.closeSync(fd)
    const seconds = Number(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav]))
    console.log(`${path.basename(file)}: ${seconds.toFixed(1)} s`)
    parts.push({ wav, seconds })
  }
  const inputs = parts.flatMap((part) => ['-i', part.wav])
  const chains = parts.map((part, i) => `[${i}:a]aresample=48000,afade=t=out:st=${Math.max(0, part.seconds - FADE).toFixed(2)}:d=${FADE},apad=pad_dur=${GAP}[a${i}]`)
  const graph = `${chains.join(';')};${parts.map((_, i) => `[a${i}]`).join('')}concat=n=${parts.length}:v=0:a=1[out]`
  fs.mkdirSync(path.dirname(out), { recursive: true })
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_s16le', out])
  console.log(`saved ${out}  (${(parts.reduce((sum, part) => sum + part.seconds + GAP, 0) / 60).toFixed(1)} min)`)
} finally {
  await browser.close()
  await server?.close()
  fs.rmSync(temp, { recursive: true, force: true })
}
process.exit(0)
