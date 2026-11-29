import type { Clip } from './types'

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

export const isFullFrame = (clip: Pick<Clip, 'x' | 'y' | 'scale'>): boolean => clip.scale >= 0.999 && Math.abs(clip.x) < 0.001 && Math.abs(clip.y) < 0.001

// Where a video clip's picture sits, as fractions of the frame (x and width of its width, y and
// height of its height). A full-frame clip is fitted inside the frame and centred, like the export;
// any other clip is its own top-left corner and width. aspect and frameAspect are height / width.
export function pictureBox(clip: Pick<Clip, 'x' | 'y' | 'scale'>, aspect: number, frameAspect: number): { x: number; y: number; width: number; height: number } {
  if (isFullFrame(clip)) {
    const width = aspect > frameAspect ? frameAspect / aspect : 1
    const height = width * aspect / frameAspect
    return { x: (1 - width) / 2, y: (1 - height) / 2, width, height }
  }
  return { x: clip.x, y: clip.y, width: clip.scale, height: clip.scale * aspect / frameAspect }
}
