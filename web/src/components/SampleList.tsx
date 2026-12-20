import { useRef, useState } from 'react'
import { getPlayer } from '../engine/player'
import { usePlayerState } from '../engine/hooks'
import { hex2 } from '../engine/format'

/** rates a sample is imported at: lower = longer samples fit in the chip's memory */
const RATES = [8000, 11025, 16000, 22050, 32000, 44100]

/**
 * samples of the song (the ADPCM-B channel of a YM2608 plays them): import audio files, listen,
 * rename, loop, delete. shown when the chip has sample memory or the song already has samples.
 */
export function SampleList() {
  const player = getPlayer()
  const { song } = usePlayerState()
  const fileInput = useRef<HTMLInputElement>(null)
  const [rate, setRate] = useState(16000)
  if (!song || (song.sampleMemCap <= 0 && song.sampleList.length === 0)) return null
  const kb = (bytes: number) => Math.round(bytes / 1024)
  const full = song.sampleMemCap > 0 && song.sampleMemUsed >= song.sampleMemCap
  return (
    <section className="samples" aria-label="Samples">
      <h2>
        Samples <span>{song.sampleList.length}</span>
        <span className="ins-add">
          <select aria-label="Import rate" title="Rate samples are imported at. Lower = more seconds fit in memory." value={rate} onChange={(ev) => setRate(Number(ev.target.value))}>
            {RATES.map((r) => (
              <option key={r} value={r}>
                {r / 1000} k
              </option>
            ))}
          </select>
          <button type="button" title="Add an audio file as a sample, with an ADPCM instrument that plays it" onClick={() => fileInput.current?.click()}>
            + Audio
          </button>
          <input
            ref={fileInput}
            type="file"
            hidden
            multiple
            accept="audio/*,.wav,.mp3,.ogg,.flac,.aif,.aiff"
            onChange={(ev) => {
              const files = [...(ev.target.files ?? [])]
              ev.target.value = ''
              void (async () => {
                for (const file of files) await player.importSample(file, rate)
              })()
            }}
          />
        </span>
      </h2>
      {song.sampleMemCap > 0 && (
        <p className={`samples-mem${full ? ' is-full' : ''}`}>
          ADPCM memory {kb(song.sampleMemUsed)} / {kb(song.sampleMemCap)} KB
          <meter min={0} max={song.sampleMemCap} value={song.sampleMemUsed} />
        </p>
      )}
      {song.sampleList.length === 0 ? (
        <p className="hint">No samples. Add a drum hit or a voice clip: it plays on the ADPCM channel.</p>
      ) : (
        <ul>
          {song.sampleList.map((sample, i) => (
            <li key={i}>
              <button type="button" aria-label={`Play sample ${sample.name}`} title="Listen" onClick={() => player.previewSample(i)}>
                ▶
              </button>
              <code>{hex2(i)}</code>
              <input
                aria-label={`Name of sample ${hex2(i)}`}
                value={sample.name}
                onChange={(ev) => player.setSample(i, { name: ev.target.value })}
              />
              <small title={`${sample.len} samples at ${sample.rate} Hz`}>{(sample.len / Math.max(1, sample.rate)).toFixed(2)} s</small>
              <button
                type="button"
                className={sample.loop ? 'is-on' : undefined}
                aria-pressed={sample.loop !== 0}
                aria-label="Loop"
                title="Loop the whole sample"
                onClick={() => player.setSample(i, { loop: sample.loop === 0 })}
              >
                ∞
              </button>
              <button
                type="button"
                className="is-danger"
                aria-label={`Delete sample ${sample.name}`}
                title="Delete"
                onClick={() => {
                  if (window.confirm(`Delete sample ${hex2(i)} "${sample.name}"? Instruments that play it go silent.`)) player.deleteSample(i)
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
