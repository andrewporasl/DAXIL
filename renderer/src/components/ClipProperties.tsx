import React from 'react'
import type { Clip } from '@shared/types'
import type { MediaAsset } from '@shared/types'
import { clipSpeed, dbToGain, gainToDb, MAX_CLIP_SPEED, MAX_VOLUME_DB, MIN_CLIP_SPEED, MIN_VOLUME_DB } from '@shared/exportPlan'
import { FILL_FRAME, PIP_FRAME, turnClip } from '../lib/edit'
import { clipRotation, clipStretch, normalizeDegrees } from '@shared/transform'
import { Field, ZOOM_STYLES } from './ToolStrip'
import Icon from './Icon'

const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4]

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="prop-row"><span className="prop-label">{label}</span><div className="prop-value">{children}</div></div>
}

// Controls for the one selected clip: its picture, speed and sound. Text is edited in the strip
// under the preview, so it has nothing here.
export default function ClipProperties({ clip, asset, onChange }: { clip: Clip; asset?: MediaAsset; onChange: (clip: Clip) => void }) {
  const update = (patch: Partial<Clip>) => onChange({ ...clip, ...patch })
  const speed = clipSpeed(clip)
  const setSpeed = (value: number) => {
    const next = Math.max(MIN_CLIP_SPEED, Math.min(MAX_CLIP_SPEED, value))
    update({ speed: Math.abs(next - 1) < 1e-6 ? undefined : next })
  }
  const hasSound = clip.kind === 'audio' || (asset?.metadata.audioCodec ?? 'none') !== 'none'
  const db = Math.max(MIN_VOLUME_DB, gainToDb(clip.volume))
  const setDb = (value: number) => {
    const next = Math.round(Math.max(MIN_VOLUME_DB, Math.min(MAX_VOLUME_DB, value)) * 10) / 10
    update({ volume: Math.abs(next) < 0.05 ? 1 : dbToGain(next) })
  }
  const still = Boolean(asset?.metadata.still)

  return <div className="clip-properties">
    {clip.kind === 'video' && <>
      <div className="clip-properties-fields">
        <Field label="Size" value={clip.scale * 100} min={5} max={100} step={1} suffix="%" onChange={value => update({ scale: value / 100 })} />
        <Field label="Stretch" value={clipStretch(clip) * 100} min={5} max={1000} step={1} suffix="%" title="Height compared with the picture's own shape" onChange={value => update({ stretch: value / 100 })} />
        <Field label="X" value={clip.x * 100} min={-50} max={100} step={1} suffix="%" title="Left edge" onChange={value => update({ x: value / 100 })} />
        <Field label="Y" value={clip.y * 100} min={-50} max={100} step={1} suffix="%" title="Top edge" onChange={value => update({ y: value / 100 })} />
        <Field label="Rotate" value={clipRotation(clip)} min={-180} max={180} step={1} suffix="°" title="Degrees clockwise" onChange={value => update({ rotation: normalizeDegrees(value) })} />
        <Field label="Opacity" value={clip.opacity * 100} min={0} max={100} step={1} suffix="%" onChange={value => update({ opacity: value / 100 })} />
      </div>
      <div className="clip-properties-actions">
        <div className="tool-segment" role="group" aria-label="Rotate">
          <button onClick={() => onChange(turnClip(clip, -90))} title="Rotate left 90°" aria-label="Rotate left 90°">↺</button>
          <button onClick={() => onChange(turnClip(clip, 90))} title="Rotate right 90°" aria-label="Rotate right 90°">↻</button>
        </div>
        <button className="tool-chip" onClick={() => update(FILL_FRAME)} title="Fill the frame">Fill</button>
        <button className="tool-chip" onClick={() => update(PIP_FRAME)} title="Picture-in-picture">Corner</button>
        {clip.crop && <button className="tool-chip" onClick={() => update({ crop: undefined })} title="Show the whole picture again">Uncrop</button>}
      </div>
    </>}

    {clip.kind === 'video' && clip.zoom && <Row label="Zoom">
      <div className="prop-segment" role="radiogroup" aria-label="Zoom style">
        {ZOOM_STYLES.map(item => <button key={item.id} role="radio" aria-checked={clip.zoom?.style === item.id} className={clip.zoom?.style === item.id ? 'is-on' : ''} title={item.title}
          onClick={() => update({ zoom: { ...clip.zoom!, style: item.id } })}>{item.label}</button>)}
      </div>
      <button className="clip-mute" onClick={() => update({ zoom: undefined })} aria-label="Remove zoom" title="Remove zoom"><Icon name="x" size={12} /></button>
    </Row>}

    {!still && <Row label="Speed">
      <div className="prop-segment" role="radiogroup" aria-label="Clip speed">
        {SPEEDS.map(value => <button key={value} role="radio" aria-checked={Math.abs(speed - value) < 1e-6} className={Math.abs(speed - value) < 1e-6 ? 'is-on' : ''} onClick={() => setSpeed(value)}>{value}×</button>)}
      </div>
    </Row>}

    {hasSound && <Row label="Volume">
      <button className={`clip-mute${clip.muted ? ' is-on' : ''}`} onClick={() => update({ muted: !clip.muted })} aria-pressed={clip.muted} aria-label={clip.muted ? 'Unmute clip' : 'Mute clip'} title={clip.muted ? 'Unmute' : 'Mute'}>
        <Icon name={clip.muted ? 'volume-off' : 'volume'} size={14} />
      </button>
      <input className="clip-volume" type="range" min={MIN_VOLUME_DB} max={MAX_VOLUME_DB} step={0.5} value={db} aria-label="Clip gain in decibels" disabled={clip.muted}
        onChange={event => setDb(Number(event.target.value))} onDoubleClick={() => setDb(0)} />
      <button className="clip-volume-value" onClick={() => setDb(0)} disabled={clip.muted} title="Reset to 0 dB">{db <= MIN_VOLUME_DB ? '−∞' : `${db > 0.05 ? '+' : ''}${db.toFixed(1)}`}</button>
    </Row>}
  </div>
}
