// Records the app with ffmpeg, outside the browser, so the capture cannot slow the page down:
// the screen is grabbed from X11 and the sound from PulseAudio into a fast intermediate file,
// which is then encoded to WebM once the recording has stopped.
//
// Opens the app in Chrome (starting the dev server when it is not running) with a link back to
// this script. In that window F2 goes full screen, plays the song twice and stops.
//
//   REC_AUDIO  PulseAudio source to record (default: the monitor of the default sink)
//   REC_FPS    frames per second (default 60)
//   REC_DIR    where the videos go (default: the downloads folder)
//   CHROME     browser binary (default google-chrome); "none" opens nothing
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createServer } from 'vite'

const APP_PORT = 5173
const FPS = Number(process.env.REC_FPS) || 60
const token = randomBytes(12).toString('hex')

const run = (cmd, args) => {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

function audioSource() {
  if (process.env.REC_AUDIO) return process.env.REC_AUDIO
  const sink = /^Default Sink: (.+)$/m.exec(run('pactl', ['info']))?.[1]
  return sink ? `${sink}.monitor` : 'default'
}

function outDir() {
  const dir = process.env.REC_DIR || run('xdg-user-dir', ['DOWNLOAD']) || path.join(os.homedir(), 'Downloads')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function freeName(dir, base) {
  const clean = base.replace(/[/\\\0]/g, '_').trim() || 'song'
  for (let n = 1; ; n++) {
    const file = path.join(dir, `${clean}${n > 1 ? ` (${n})` : ''}.webm`)
    if (!fs.existsSync(file)) return file
  }
}

/** the capture in progress */
let take = null

function startCapture({ x, y, w, h, name }) {
  if (take) throw new Error('already recording')
  const temp = path.join(os.tmpdir(), `nin8tracker-${process.pid}-${Date.now()}.mkv`)
  const display = `${process.env.DISPLAY || ':0'}+${Math.max(0, Math.round(x))},${Math.max(0, Math.round(y))}`
  const size = `${Math.floor(w / 2) * 2}x${Math.floor(h / 2) * 2}`
  // ultrafast x264, near lossless: cheap enough to keep up with the screen at full size
  const args = [
    '-hide_banner', '-y',
    '-f', 'x11grab', '-draw_mouse', '0', '-framerate', String(FPS), '-video_size', size, '-thread_queue_size', '1024', '-i', display,
    '-f', 'pulse', '-thread_queue_size', '1024', '-i', audioSource(),
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10', '-pix_fmt', 'yuv420p', '-g', String(FPS * 2),
    '-c:a', 'pcm_s16le',
    temp,
  ]
  const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] })
  let log = ''
  const current = { proc, temp, name, size, exited: new Promise((resolve) => proc.on('exit', resolve)) }
  take = current
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail('ffmpeg did not start capturing'), 8000)
    const fail = (why) => {
      clearTimeout(timer)
      if (take === current) take = null
      proc.kill('SIGKILL')
      reject(new Error(`${why}: ${log.trim().split('\n').slice(-3).join(' | ')}`))
    }
    proc.stderr.on('data', (chunk) => {
      log = (log + chunk).slice(-4000)
      // the first progress line: frames are being written
      if (/frame=\s*\d+/.test(log)) {
        clearTimeout(timer)
        resolve({ size })
      }
    })
    proc.on('error', (err) => fail(err.message))
    proc.on('exit', (code) => {
      if (take === current && code !== 0 && code !== null) fail(`ffmpeg exited (${code})`)
    })
  })
}

async function stopCapture() {
  const current = take
  if (!current) throw new Error('not recording')
  take = null
  current.proc.stdin.end('q')
  await current.exited
  const out = freeName(outDir(), current.name)
  console.log(`captured ${current.size}; encoding ${path.basename(out)}…`)
  const code = await new Promise((resolve) => {
    const enc = spawn(
      'ffmpeg',
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', current.temp,
        '-c:v', 'libvpx-vp9', '-crf', '28', '-b:v', '0', '-row-mt', '1', '-cpu-used', '4', '-deadline', 'good',
        '-c:a', 'libopus', '-b:a', '192k', out],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    )
    enc.on('exit', resolve)
    enc.on('error', () => resolve(1))
  })
  if (code !== 0) throw new Error(`encoding failed; the capture is kept at ${current.temp}`)
  fs.rmSync(current.temp, { force: true })
  console.log(`saved ${out}`)
  return { file: out }
}

// ---- the page talks to this ----

const control = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (req.method !== 'POST' || url.searchParams.get('token') !== token) {
    res.writeHead(403).end()
    return
  }
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => {
    Promise.resolve()
      .then(() => {
        if (url.pathname === '/start') return startCapture(JSON.parse(body))
        if (url.pathname === '/stop') return stopCapture()
        throw new Error('unknown request')
      })
      .then(
        (result) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result)),
        (err) => res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: err.message })),
      )
  })
})
await new Promise((resolve) => control.listen(0, '127.0.0.1', resolve))
const controlPort = control.address().port

// ---- the app ----

const up = (url) => fetch(url).then(() => true, () => false)
let appUrl = `http://localhost:${APP_PORT}/`
let server = null
if (!(await up(appUrl))) {
  server = await createServer({ root: path.resolve(import.meta.dirname, '..') })
  await server.listen()
  appUrl = server.resolvedUrls?.local[0] ?? appUrl
  console.log(`dev server started at ${appUrl}`)
}
const link = `${appUrl}?rec=${controlPort}.${token}`
const chrome = process.env.CHROME ?? 'google-chrome'
if (chrome !== 'none') spawn(chrome, [`--app=${link}`], { stdio: 'ignore', detached: true }).on('error', (err) => console.error(`could not start ${chrome}: ${err.message}`)).unref()
console.log(`recorder ready: ${link}\nF2 in that window records; Ctrl+C here when done.`)

const quit = () => {
  take?.proc.kill('SIGKILL')
  control.close()
  void (server ? server.close() : Promise.resolve()).then(() => process.exit(0))
}
process.on('SIGINT', quit)
process.on('SIGTERM', quit)
