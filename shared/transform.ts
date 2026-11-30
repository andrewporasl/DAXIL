import type { Clip, ClipCrop, ClipZoom } from './types'

// Rotation is in degrees, clockwise, about the centre of the clip's picture; kept in (-180, 180].
export function normalizeDegrees(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0
  const wrapped = ((degrees % 360) + 540) % 360 - 180
  const rounded = Math.round(wrapped * 1e6) / 1e6
  return rounded === -180 ? 180 : rounded === 0 ? 0 : rounded
}

export const clipRotation = (clip: Pick<Clip, 'rotation'>): number => normalizeDegrees(clip.rotation ?? 0)

// The upright rectangle a w×h box covers once turned.
export function rotatedSize(width: number, height: number, degrees: number): { width: number; height: number } {
  const radians = degrees * Math.PI / 180
  // Rounded so a quarter turn's cos (6e-17, not 0) can't add a pixel when the result is rounded up.
  const tidy = (value: number) => Math.round(value * 1e6) / 1e6
  const cos = Math.abs(Math.cos(radians)), sin = Math.abs(Math.sin(radians))
  return { width: tidy(width * cos + height * sin), height: tidy(width * sin + height * cos) }
}

// How much taller (or flatter) a picture is drawn than its own shape: 1 keeps its shape.
export function clipStretch(clip: Pick<Clip, 'stretch'>): number {
  const stretch = clip.stretch ?? 1
  return Number.isFinite(stretch) && stretch > 0 ? Math.min(100, Math.max(0.01, stretch)) : 1
}

// The part of its source a clip shows, or null for all of it (or a crop that makes no sense).
export function clipCrop(clip: Pick<Clip, 'crop'>): ClipCrop | null {
  const crop = clip.crop
  if (!crop) return null
  const { x, y, width, height } = crop
  if (![x, y, width, height].every(Number.isFinite) || width <= 0.001 || height <= 0.001 || x < -1e-6 || y < -1e-6 || x + width > 1 + 1e-6 || y + height > 1 + 1e-6) return null
  if (width > 0.9999 && height > 0.9999) return null
  return crop
}

// A cropped picture's shape (height / width), from its source's.
export function croppedAspect(clip: Pick<Clip, 'crop'>, aspect: number): number {
  const crop = clipCrop(clip)
  return crop ? aspect * crop.height / crop.width : aspect
}

export const isFullFrame = (clip: Pick<Clip, 'x' | 'y' | 'scale' | 'stretch'>): boolean =>
  clip.scale >= 0.999 && Math.abs(clip.x) < 0.001 && Math.abs(clip.y) < 0.001 && Math.abs(clipStretch(clip) - 1) < 0.001

// Where a video clip's picture sits, as fractions of the frame (x and width of its width, y and
// height of its height). A full-frame clip is fitted inside the frame and centred, like the export;
// any other clip is its own top-left corner and width, and its height follows its shape and stretch.
// aspect and frameAspect are height / width.
export function pictureBox(clip: Pick<Clip, 'x' | 'y' | 'scale' | 'stretch'>, aspect: number, frameAspect: number): { x: number; y: number; width: number; height: number } {
  if (isFullFrame(clip)) {
    const width = aspect > frameAspect ? frameAspect / aspect : 1
    const height = width * aspect / frameAspect
    return { x: (1 - width) / 2, y: (1 - height) / 2, width, height }
  }
  return { x: clip.x, y: clip.y, width: clip.scale, height: clip.scale * aspect * clipStretch(clip) / frameAspect }
}

// ---------- zoom ----------
// A clip's zoom animates the part of its picture in view from all of it to the zoom box (and back).
// The preview evaluates zoomView each frame; the export hands FFmpeg the same curve as an expression.
export const ZOOM_RAMP = 0.6
export const MIN_ZOOM_SIZE = 0.1

export function clipZoom(clip: Pick<Clip, 'zoom'>): ClipZoom | null {
  const zoom = clip.zoom
  if (!zoom || !['punch', 'in', 'out'].includes(zoom.style)) return null
  const { x, y, size } = zoom
  if (![x, y, size].every(Number.isFinite) || size < MIN_ZOOM_SIZE - 1e-6 || size > 0.999 || x < -1e-6 || y < -1e-6 || x + size > 1 + 1e-6 || y + size > 1 + 1e-6) return null
  return zoom
}

const ease = (u: number) => u * u * (3 - 2 * u)
const unit = (value: number) => Math.min(1, Math.max(0, value))
const rampFor = (length: number) => Math.min(ZOOM_RAMP, length / 3)

// How far in the zoom is (0 all of the picture, 1 the box) `time` seconds into a clip `length` long.
export function zoomAmount(zoom: ClipZoom, time: number, length: number): number {
  if (!(length > 0)) return zoom.style === 'out' ? 0 : 1
  if (zoom.style === 'in') return ease(unit(time / length))
  if (zoom.style === 'out') return 1 - ease(unit(time / length))
  const ramp = rampFor(length)
  return Math.min(ease(unit(time / ramp)), ease(unit((length - time) / ramp)))
}

// The part of the picture in view, as fractions of it.
export function zoomView(zoom: ClipZoom, time: number, length: number): { x: number; y: number; size: number } {
  const k = zoomAmount(zoom, time, length)
  return { x: zoom.x * k, y: zoom.y * k, size: 1 + (zoom.size - 1) * k }
}

// The same curve for FFmpeg's zoompan, whose output frame `on` comes at `fps` frames a second of
// source time; a clip's own speed turns that into timeline time. Returns zoompan's z, x and y.
export function zoomExpressions(zoom: ClipZoom, length: number, speed: number, fps: number): { z: string; x: string; y: string } {
  const n = (value: number) => String(Number(value.toFixed(6)))
  const t = `(on/${n(fps * speed)})`
  const easeOf = (u: string) => `(${u})*(${u})*(3-2*(${u}))`
  const progress = (expr: string) => easeOf(`clip(${expr},0,1)`)
  const k = zoom.style === 'in' ? progress(`${t}/${n(length)}`)
    : zoom.style === 'out' ? `(1-${progress(`${t}/${n(length)}`)})`
      : `min(${progress(`${t}/${n(rampFor(length))}`)},${progress(`(${n(length)}-${t})/${n(rampFor(length))}`)})`
  return { z: `1/(1+(${n(zoom.size - 1)})*${k})`, x: `iw*${n(zoom.x)}*${k}`, y: `ih*${n(zoom.y)}*${k}` }
}
