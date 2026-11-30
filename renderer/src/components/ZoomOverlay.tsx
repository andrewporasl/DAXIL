import React, { useRef, useState } from 'react'
import type { ClipZoom } from '@shared/types'
import { MIN_ZOOM_SIZE } from '@shared/transform'

type Box = { x: number; y: number; size: number }
type Corner = 'nw' | 'ne' | 'sw' | 'se'
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se']
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

// The zoom box over a clip's picture, in the picture's own fractions (so it keeps the picture's shape).
// Drag anywhere to draw a new box, inside it to move it, or a corner to resize it about the opposite
// corner. Each finished drag is one edit; a click without a drag changes nothing.
export default function ZoomOverlay({ rect, zoom, onChange }: {
  rect: { left: number; top: number; width: number; height: number }
  zoom: ClipZoom | null
  onChange: (box: Box) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointerId: number; mode: 'draw' | 'move' | Corner; anchor: { x: number; y: number }; origin: Box | null; start: { x: number; y: number } } | null>(null)
  const [draft, setDraft] = useState<Box | null>(null)
  const shown = draft ?? (zoom ? { x: zoom.x, y: zoom.y, size: zoom.size } : null)

  const point = (event: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: clamp((event.clientX - r.left) / r.width, 0, 1), y: clamp((event.clientY - r.top) / r.height, 0, 1) }
  }
  // A square (in picture fractions) from a fixed corner to the pointer, kept inside the picture.
  const fromAnchor = (anchor: { x: number; y: number }, to: { x: number; y: number }): Box => {
    const right = to.x >= anchor.x, down = to.y >= anchor.y
    const room = Math.min(right ? 1 - anchor.x : anchor.x, down ? 1 - anchor.y : anchor.y)
    const size = Math.min(Math.max(Math.abs(to.x - anchor.x), Math.abs(to.y - anchor.y)), room, 0.999)
    return { x: right ? anchor.x : anchor.x - size, y: down ? anchor.y : anchor.y - size, size }
  }
  const start = (event: React.PointerEvent, mode: 'draw' | 'move' | Corner) => {
    if (event.button !== 0) return
    event.preventDefault(); event.stopPropagation()
    ref.current!.setPointerCapture(event.pointerId)
    const p = point(event)
    const box = shown
    const anchor = mode === 'draw' || !box ? p
      : mode === 'move' ? p
        : { x: mode.includes('w') ? box.x + box.size : box.x, y: mode.includes('n') ? box.y + box.size : box.y }
    drag.current = { pointerId: event.pointerId, mode: box || mode === 'draw' ? mode : 'draw', anchor, origin: box, start: p }
  }
  const move = (event: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.pointerId !== event.pointerId) return
    const p = point(event)
    if (d.mode === 'move' && d.origin) {
      const { size } = d.origin
      setDraft({ size, x: clamp(d.origin.x + p.x - d.start.x, 0, 1 - size), y: clamp(d.origin.y + p.y - d.start.y, 0, 1 - size) })
    } else setDraft(fromAnchor(d.anchor, p))
  }
  const end = (event: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.pointerId !== event.pointerId) return
    drag.current = null
    const box = draft
    setDraft(null)
    if (box && box.size >= MIN_ZOOM_SIZE) onChange({ x: round(box.x), y: round(box.y), size: round(box.size) })
  }

  return <div ref={ref} className="zoom-overlay" style={rect} onPointerDown={event => start(event, 'draw')} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onClick={event => event.stopPropagation()}>
    {shown && <>
      <div className="zoom-shade" style={{ clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${shown.x * 100}% ${shown.y * 100}%, ${shown.x * 100}% ${(shown.y + shown.size) * 100}%, ${(shown.x + shown.size) * 100}% ${(shown.y + shown.size) * 100}%, ${(shown.x + shown.size) * 100}% ${shown.y * 100}%, ${shown.x * 100}% ${shown.y * 100}%)` }} />
      <div className={`zoom-box${draft && draft.size < MIN_ZOOM_SIZE ? ' is-too-small' : ''}`} style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.size * 100}%`, height: `${shown.size * 100}%` }}
        onPointerDown={event => start(event, 'move')}>
        <span className="zoom-label">{(1 / shown.size).toFixed(1)}×</span>
        {CORNERS.map(corner => <span key={corner} className={`zoom-handle is-${corner}`} data-corner={corner} onPointerDown={event => start(event, corner)} />)}
      </div>
    </>}
  </div>
}

const round = (value: number) => Math.round(value * 1e5) / 1e5
