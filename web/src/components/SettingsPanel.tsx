import { useState, type CSSProperties, type ReactNode } from 'react'
import { clearCover, setCoverFile, useCover } from '../engine/cover'
import { DEFAULT_SETTINGS, updateSettings, useSettings, type Settings } from '../engine/settings'
import { PALETTES, STOCK_TONE } from '../engine/theme'

function Range(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        disabled={props.disabled}
        onChange={(ev) => props.onChange(Number(ev.target.value))}
      />
      <output>{props.display}</output>
    </label>
  )
}

function Check(props: { checked: boolean; onChange: (checked: boolean) => void; title?: string; children: ReactNode }) {
  return (
    <label className="check" title={props.title}>
      <input type="checkbox" checked={props.checked} onChange={(ev) => props.onChange(ev.target.checked)} />
      {props.children}
    </label>
  )
}

export function SettingsPanel() {
  const settings = useSettings()
  const cover = useCover()
  const [coverError, setCoverError] = useState('')
  const set = (patch: Partial<Settings>) => updateSettings(patch)

  return (
    <form className="settings" onSubmit={(ev) => ev.preventDefault()}>
      <div className="settings-groups">
        <section>
          <h3>Audio</h3>
          <Range
            label="Volume"
            min={0}
            max={1}
            step={0.01}
            value={settings.volume}
            display={`${Math.round(settings.volume * 100)}%`}
            onChange={(volume) => set({ volume })}
          />
          <Range
            label="Render ahead"
            min={80}
            max={600}
            step={20}
            value={settings.aheadMs}
            display={`${settings.aheadMs}ms`}
            onChange={(aheadMs) => set({ aheadMs })}
          />
          <p className="hint">Crackles: raise it. Laggy mute / seek: lower it.</p>
        </section>

        <section>
          <h3>Pattern</h3>
          <Range
            label="Font size"
            min={12}
            max={32}
            step={2}
            value={settings.fontSize}
            display={`${settings.fontSize}px`}
            onChange={(fontSize) => set({ fontSize })}
          />
          <Check checked={settings.hexRows} onChange={(hexRows) => set({ hexRows })}>
            Hex row numbers
          </Check>
          <Check checked={settings.neighbors} onChange={(neighbors) => set({ neighbors })}>
            Prev / next pattern
          </Check>
          <Check checked={settings.meters} onChange={(meters) => set({ meters })}>
            Level meters
          </Check>

          <h3>Tone</h3>
          <div className="tones" role="radiogroup" aria-label="Palette">
            {PALETTES.map((p) => (
              <button
                key={p.name}
                type="button"
                role="radio"
                aria-checked={settings.tone === p.tone}
                aria-label={p.name}
                title={p.name}
                className="tone"
                style={{ '--swatch': p.tone || STOCK_TONE } as CSSProperties}
                onClick={() => set({ tone: p.tone })}
              />
            ))}
          </div>
          <label className="field is-tone">
            <span>Custom</span>
            <input type="color" value={settings.tone || STOCK_TONE} onChange={(ev) => set({ tone: ev.target.value })} />
          </label>
        </section>

        <section>
          <h3>Cover image</h3>
          <div className="cover-row">
            {cover && (
              <img src={cover.url} alt="Current cover" className={`cover-thumb${settings.coverPixel ? ' is-pixel' : ''}`} />
            )}
            <label className="ghost cover-pick">
              {cover ? 'Change' : 'Choose image'}
              <input
                type="file"
                accept="image/*"
                hidden
                onChange={(ev) => {
                  const file = ev.target.files?.[0]
                  ev.target.value = ''
                  if (file) void setCoverFile(file).then(setCoverError)
                }}
              />
            </label>
            {cover && (
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  clearCover()
                  setCoverError('')
                }}
              >
                Remove
              </button>
            )}
          </div>
          {coverError && (
            <p className="menu-error" role="alert">
              {coverError}
            </p>
          )}
          <Range
            label="Darken"
            min={0}
            max={0.95}
            step={0.05}
            value={settings.coverDim}
            display={`${Math.round(settings.coverDim * 100)}%`}
            disabled={!cover}
            onChange={(coverDim) => set({ coverDim })}
          />
          <Check checked={settings.coverPixel} onChange={(coverPixel) => set({ coverPixel })} title="Nearest-neighbour, whole-number scale">
            Crisp pixels
          </Check>
          <Check checked={settings.coverFit === 'contain'} onChange={(whole) => set({ coverFit: whole ? 'contain' : 'cover' })}>
            Whole image, no crop
          </Check>
          <p className="hint">{cover ? `${cover.width}×${cover.height}px · ` : ''}Behind the pattern, this browser only.</p>
        </section>
      </div>

      <button
        type="button"
        className="ghost"
        onClick={() =>
          updateSettings({
            ...DEFAULT_SETTINGS,
            showOrders: settings.showOrders,
            showInstruments: settings.showInstruments,
            showChip: settings.showChip,
            panelWidths: settings.panelWidths,
          })
        }
      >
        Reset to defaults
      </button>
    </form>
  )
}
