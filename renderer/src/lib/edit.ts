import type { Clip, MediaAsset, TextStyle } from '../../../shared/types'
import { clipDuration, clipSpeed } from '../../../shared/exportPlan.ts'
import { clipCrop, clipRotation, croppedAspect, isFullFrame, normalizeDegrees, pictureBox } from '../../../shared/transform.ts'

export const MIN_CLIP_SECONDS = 0.1
// Text has no source file, so it can be stretched up to this long.
export const TEXT_SOURCE_SECONDS = 3600
export const DEFAULT_TEXT_SECONDS = 3
// A still picture has no length of its own; it lands on the timeline this long.
export const DEFAULT_IMAGE_SECONDS = 5
export const DEFAULT_TEXT: TextStyle = { content: 'Your text', font: 'sans', size: 0.08, color: '#ffffff', bold: true, italic: false, align: 'center', effect: 'shadow' }
export const FULL_FRAME = { x: 0, y: 0, scale: 1, opacity: 1 }
// "Fill" on an existing clip also gives a stretched picture back its own shape.
export const FILL_FRAME = { ...FULL_FRAME, stretch: 1 }
export const PIP_FRAME = { x: 0.58, y: 0.05, scale: 0.4, opacity: 1 }

// Timeline length, after the clip's own speed. Source ranges stay in startSeconds/endSeconds.
export const clipLength = clipDuration
export const clipEnd = (clip: Clip): number => clip.timelineStart + clipLength(clip)

// How far a clip's out point can be dragged: the source length, or for text, pictures and GIFs
// (which replay when stretched) the text limit.
export function sourceDuration(clip: Clip, media: MediaAsset[]): number {
  if (clip.kind === 'text') return TEXT_SOURCE_SECONDS
  const metadata = media.find(asset => asset.id === clip.mediaId)?.metadata
  return metadata?.still || metadata?.loops ? TEXT_SOURCE_SECONDS : metadata?.durationSeconds ?? clip.endSeconds
}

export function timelineEnd(clips: Clip[]): number {
  return clips.reduce((end, clip) => Math.max(end, clipEnd(clip)), 0)
}

export function clipsAt(clips: Clip[], time: number, kind?: Clip['kind']): Clip[] {
  return clips.filter(clip => (!kind || clip.kind === kind) && time >= clip.timelineStart - 1e-6 && time < clipEnd(clip) - 1e-6)
}

// Tracks in use plus one empty track to drop onto.
export function trackCount(clips: Clip[], kind: Clip['kind']): number {
  return clips.reduce((max, clip) => clip.kind === kind ? Math.max(max, clip.track + 1) : max, 0) + 1
}

// Topmost clip under the playhead on the lowest video track, used by I/O when nothing is selected.
export function primaryClipAt(clips: Clip[], time: number): Clip | null {
  const under = clipsAt(clips, time, 'video').sort((a, b) => a.track - b.track || b.timelineStart - a.timelineStart)
  return under[0] ?? null
}

// Source time under the playhead for a clip, or null when the playhead is outside it.
export function sourceTimeAt(clip: Clip, time: number): number | null {
  if (time < clip.timelineStart - 1e-6 || time > clipEnd(clip) + 1e-6) return null
  return clip.startSeconds + Math.max(0, Math.min(clipLength(clip), time - clip.timelineStart)) * clipSpeed(clip)
}

// Where the preview should be in the source file at timeline `time`. A GIF stretched past its end
// replays, so its position wraps back to the start each time it runs out.
export function playbackTime(clip: Clip, asset: MediaAsset | undefined, time: number): number {
  const source = clip.startSeconds + Math.max(0, Math.min(clipLength(clip), time - clip.timelineStart)) * clipSpeed(clip)
  const length = asset?.metadata.loops ? asset.metadata.durationSeconds : 0
  // Rounded first so 0.3 + 0.7 lands on the wrap rather than a hair before it.
  return length > 0 ? Math.round(source * 1e6) / 1e6 % length : source
}

// Trim one edge to a source time. The start edge keeps the out point fixed on the timeline.
export function trimEdge(clip: Clip, edge: 'start' | 'end', sourceTime: number, sourceDuration: number, fps = 30): Clip {
  if (!Number.isFinite(sourceTime) || !Number.isFinite(sourceDuration) || sourceDuration <= 0) return clip
  const frameRate = Number.isFinite(fps) && fps > 0 ? fps : 30
  const snapped = Math.round(sourceTime * frameRate) / frameRate
  const minimum = Math.min(MIN_CLIP_SECONDS, clip.endSeconds - clip.startSeconds)
  if (edge === 'start') {
    const start = Math.max(0, Math.min(snapped, clip.endSeconds - minimum))
    const shift = (start - clip.startSeconds) / clipSpeed(clip)
    return { ...clip, startSeconds: start, timelineStart: Math.max(0, clip.timelineStart + shift) }
  }
  return { ...clip, endSeconds: Math.max(clip.startSeconds + minimum, Math.min(snapped, sourceDuration)) }
}

export function updateClipRange(clips: Clip[], id: string, start: number, end: number, sourceDuration: number): Clip[] {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > sourceDuration + 1e-6 || end - start < MIN_CLIP_SECONDS - 1e-8) return clips
  const clip = clips.find(item => item.id === id)
  if (!clip || (Math.abs(clip.startSeconds - start) < 1e-8 && Math.abs(clip.endSeconds - end) < 1e-8)) return clips
  const timelineStart = Math.max(0, clip.timelineStart + (start - clip.startSeconds) / clipSpeed(clip))
  return clips.map(item => item.id === id ? { ...item, startSeconds: start, endSeconds: end, timelineStart } : item)
}

// Split the given clips (or everything under the playhead) at a timeline time.
export function splitAt(clips: Clip[], time: number, ids: string[] | null, newId: () => string): Clip[] {
  const targets = clipsAt(clips, time).filter(clip => !ids || ids.includes(clip.id))
  const splittable = targets.filter(clip => time - clip.timelineStart >= MIN_CLIP_SECONDS && clipEnd(clip) - time >= MIN_CLIP_SECONDS)
  if (!splittable.length) return clips
  const result: Clip[] = []
  for (const clip of clips) {
    if (!splittable.includes(clip)) { result.push(clip); continue }
    const cut = clip.startSeconds + (time - clip.timelineStart) * clipSpeed(clip)
    result.push({ ...clip, endSeconds: cut })
    result.push({ ...clip, id: newId(), startSeconds: cut, timelineStart: time })
  }
  return result
}

// Move a group in time and across tracks of the same kind, keeping relative offsets.
// Close up empty tracks so each kind's tracks run 0, 1, 2… with no gaps (order is kept). Returns the
// same array when nothing moved, plus old→new track numbers so per-track settings can follow.
export function compactTracks(clips: Clip[]): { clips: Clip[]; remap: (kind: Clip['kind'], track: number) => number } {
  const maps = new Map<Clip['kind'], Map<number, number>>()
  for (const kind of new Set(clips.map(clip => clip.kind))) {
    const used = [...new Set(clips.filter(clip => clip.kind === kind).map(clip => clip.track))].sort((a, b) => a - b)
    maps.set(kind, new Map(used.map((track, index) => [track, index])))
  }
  const remap = (kind: Clip['kind'], track: number) => {
    const map = maps.get(kind)
    if (!map) return track
    if (map.has(track)) return map.get(track)!
    // An empty track keeps its place relative to the used ones (below → same index as the next used).
    return [...map.keys()].filter(used => used < track).length
  }
  const changed = clips.some(clip => maps.get(clip.kind)!.get(clip.track) !== clip.track)
  return { clips: changed ? clips.map(clip => ({ ...clip, track: maps.get(clip.kind)!.get(clip.track)! })) : clips, remap }
}

// How far up a group may move: its lowest clip can land at most one track above the highest track
// the other clips of that kind use, so dragging up never opens more than one new track.
export function maxTrackShift(clips: Clip[], ids: string[], kind: Clip['kind']): number {
  const moving = clips.filter(clip => clip.kind === kind && ids.includes(clip.id))
  if (!moving.length) return 0
  const othersTop = clips.reduce((top, clip) => clip.kind === kind && !ids.includes(clip.id) ? Math.max(top, clip.track) : top, -1)
  const lowest = Math.min(...moving.map(clip => clip.track))
  return Math.max(0, othersTop + 1 - lowest)
}

export function moveClips(clips: Clip[], ids: string[], dt: number, dTrack = 0): Clip[] {
  const moving = clips.filter(clip => ids.includes(clip.id))
  if (!moving.length || (!dt && !dTrack)) return clips
  const earliest = Math.min(...moving.map(clip => clip.timelineStart))
  const shift = Math.max(-earliest, dt)
  const lowest = Math.min(...moving.map(clip => clip.track))
  const trackShift = Math.max(-lowest, Math.round(dTrack))
  if (!shift && !trackShift) return clips
  return clips.map(clip => ids.includes(clip.id) ? { ...clip, timelineStart: Math.max(0, clip.timelineStart + shift), track: clip.track + trackShift } : clip)
}

// Snap a candidate time to the nearest target within tolerance; returns the time and what it snapped to.
export function snapTime(time: number, targets: number[], tolerance: number): { time: number; snapped: number | null } {
  let best: number | null = null
  let distance = tolerance
  for (const target of targets) {
    const gap = Math.abs(target - time)
    if (gap <= distance) { distance = gap; best = target }
  }
  return best === null ? { time, snapped: null } : { time: best, snapped: best }
}

export function snapTargets(clips: Clip[], excludeIds: string[], playhead: number): number[] {
  const targets = [0, playhead]
  for (const clip of clips) if (!excludeIds.includes(clip.id)) targets.push(clip.timelineStart, clipEnd(clip))
  return targets
}

export function selectClips(clips: Clip[], selected: string[], id: string, mode: 'replace' | 'toggle' | 'range' | 'preserve' | 'add', anchor: string | null): string[] {
  if (mode === 'preserve' && selected.includes(id)) return selected
  if (mode === 'add') return selected.includes(id) ? selected : [...selected, id]
  if (mode === 'toggle') return selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id]
  if (mode === 'range' && anchor) {
    const a = clips.find(clip => clip.id === anchor)
    const b = clips.find(clip => clip.id === id)
    if (a && b && a.kind === b.kind && a.track === b.track) {
      const low = Math.min(a.timelineStart, b.timelineStart)
      const high = Math.max(a.timelineStart, b.timelineStart)
      return clips.filter(clip => clip.kind === a.kind && clip.track === a.track && clip.timelineStart >= low && clip.timelineStart <= high).map(clip => clip.id)
    }
  }
  return [id]
}

export interface Placement { kind: Clip['kind']; track: number; time: number }

export function clipFromAsset(asset: MediaAsset, track: number, time: number, id: string, frame = FULL_FRAME): Clip {
  return { id, mediaId: asset.id, kind: asset.kind, track, timelineStart: Math.max(0, time), startSeconds: 0, endSeconds: asset.metadata.still ? DEFAULT_IMAGE_SECONDS : asset.metadata.durationSeconds, ...frame, volume: 1, muted: false }
}

// Lay assets back to back from the drop time. Video goes to the video track, audio to the
// audio track; an asset dropped on the wrong kind of track lands on track 0 of its own kind.
export function insertAssets(clips: Clip[], assets: MediaAsset[], placement: Placement, newId: () => string): { clips: Clip[]; ids: string[] } {
  const ids: string[] = []
  const added: Clip[] = []
  const cursors: Record<Clip['kind'], number> = { video: placement.time, audio: placement.time, text: placement.time }
  for (const asset of assets) {
    const track = asset.kind === placement.kind ? placement.track : 0
    const frame = asset.kind === 'video' && placement.kind === 'video' && placement.track > 0 && clips.some(clip => clip.kind === 'video' && clip.track < placement.track) ? PIP_FRAME : FULL_FRAME
    const clip = clipFromAsset(asset, track, cursors[asset.kind], newId(), frame)
    cursors[asset.kind] += clipLength(clip)
    added.push(clip)
    ids.push(clip.id)
  }
  return { clips: added.length ? [...clips, ...added] : clips, ids }
}

export function removeMedia(clips: Clip[], mediaIds: string[]): Clip[] {
  const next = clips.filter(clip => !mediaIds.includes(clip.mediaId))
  return next.length === clips.length ? clips : next
}

// Hidden video tracks and muted audio tracks are stored as sorted number lists.
export function toggleTrack(list: number[], track: number): number[] {
  return list.includes(track) ? list.filter(item => item !== track) : [...list, track].sort((a, b) => a - b)
}

// Track levels are kept only where they differ from 1 (0 dB).
export function setTrackVolume(levels: Record<string, number>, key: string, gain: number): Record<string, number> {
  const next = { ...levels }
  if (!Number.isFinite(gain) || Math.abs(gain - 1) < 1e-6) delete next[key]
  else next[key] = Math.max(0, gain)
  return next
}

// Track levels follow their tracks when compactTracks renumbers them; a track left empty (and so
// folded away) drops its level rather than pass it to a neighbour. Keys are trackKey()s: 'v0', 'a1'.
export function remapTrackVolumes(levels: Record<string, number>, clips: Clip[], remap: (kind: Clip['kind'], track: number) => number): Record<string, number> {
  const next: Record<string, number> = {}
  let changed = false
  for (const [key, gain] of Object.entries(levels)) {
    const kind = key[0] === 'v' ? 'video' : key[0] === 'a' ? 'audio' : null
    const track = Number(key.slice(1))
    if (!kind || !Number.isInteger(track) || !clips.some(clip => clip.kind === kind && clip.track === track)) { changed = true; continue }
    const moved = `${key[0]}${remap(kind, track)}`
    if (moved !== key) changed = true
    next[moved] = gain
  }
  return changed ? next : levels
}

const overlaps = (a: Clip, b: Clip) => a.kind === b.kind && a.track === b.track && a.timelineStart < clipEnd(b) - 1e-6 && b.timelineStart < clipEnd(a) - 1e-6

// Crops one clip to the part of the frame inside `region` (fractions of the frame), so a single cut
// can have its own crop. A full-frame clip then shows that part filling the frame, as a crop of the
// whole export would; a picture-in-picture keeps that part where it was on screen. Crops compose, so
// cropping again narrows the last one. Null when the region misses the picture or it is turned.
// aspect is the source picture's height / width; frameAspect the frame's.
export function cropClipTo(clip: Clip, region: { x: number; y: number; width: number; height: number }, aspect: number, frameAspect: number): Clip | null {
  if (clip.kind !== 'video' || clipRotation(clip)) return null
  const old = clipCrop(clip) ?? { x: 0, y: 0, width: 1, height: 1 }
  const box = pictureBox(clip, croppedAspect(clip, aspect), frameAspect)
  const left = Math.max(region.x, box.x), right = Math.min(region.x + region.width, box.x + box.width)
  const top = Math.max(region.y, box.y), bottom = Math.min(region.y + region.height, box.y + box.height)
  if (right - left < 0.005 || bottom - top < 0.005) return null
  const u0 = (left - box.x) / box.width, u1 = (right - box.x) / box.width
  const v0 = (top - box.y) / box.height, v1 = (bottom - box.y) / box.height
  const round = (value: number) => Math.round(value * 1e6) / 1e6
  const crop = { x: round(old.x + u0 * old.width), y: round(old.y + v0 * old.height), width: round((u1 - u0) * old.width), height: round((v1 - v0) * old.height) }
  if (isFullFrame(clip)) return { ...clip, crop }
  return { ...clip, crop, x: round(left), y: round(top), scale: round(right - left) }
}

export type Restack = 'front' | 'forward' | 'backward' | 'back'
const sharesTime = (a: Clip, b: Clip) => a.timelineStart < clipEnd(b) - 1e-6 && b.timelineStart < clipEnd(a) - 1e-6

// Moves a picture (or text) above or below the others of its kind on screen with it. Layer order is
// track order, so this changes its track: it lands just past the layer it passes, and when that row is
// taken a new row is opened there. With `time`, only the layers showing at that moment count, so the
// order seen in the preview always changes; otherwise every layer the clip ever overlaps counts.
export function restackClip(clips: Clip[], id: string, move: Restack, time?: number): Clip[] {
  const clip = clips.find(item => item.id === id)
  if (!clip || clip.kind === 'audio') return clips
  const others = clips.filter(item => item.id !== id && item.kind === clip.kind)
  const onScreen = (item: Clip) => time === undefined ? sharesTime(item, clip) : clipsAt([item], time).length > 0
  const up = move === 'front' || move === 'forward'
  const passing = others.filter(item => onScreen(item) && (up ? item.track > clip.track : item.track < clip.track)).map(item => item.track)
  if (!passing.length) return clips
  const target = move === 'front' || move === 'backward' ? Math.max(...passing) : Math.min(...passing)
  const landing = up ? target + 1 : target - 1
  if (landing >= 0 && !others.some(item => item.track === landing && sharesTime(item, clip))) return clips.map(item => item.id === id ? { ...item, track: landing } : item)
  // Open a row: everything of this kind from the new row up moves up one.
  const opened = up ? target + 1 : target
  return clips.map(item => item.id === id ? { ...item, track: opened } : item.kind === clip.kind && item.track >= opened ? { ...item, track: item.track + 1 } : item)
}

// The pictures and text showing at `time`, top of the stack first. Text always draws above pictures.
export function layersAt(clips: Clip[], time: number): Clip[] {
  const order = (kind: Clip['kind']) => clipsAt(clips, time, kind).sort((a, b) => b.track - a.track)
  return [...order('text'), ...order('video')]
}

// The lowest track at or above `track` where a clip of `length` fits at `time`.
export function freeTrack(clips: Clip[], kind: Clip['kind'], time: number, length: number, track = 0): number {
  const probe = { kind, timelineStart: time, startSeconds: 0, endSeconds: length } as Clip
  while (clips.some(clip => overlaps(clip, { ...probe, track }))) track++
  return track
}

export function textClip(track: number, time: number, id: string, text: TextStyle = DEFAULT_TEXT): Clip {
  return { id, mediaId: '', kind: 'text', track, timelineStart: Math.max(0, time), startSeconds: 0, endSeconds: DEFAULT_TEXT_SECONDS, x: 0.5, y: 0.82, scale: 1, opacity: 1, volume: 1, muted: false, text: { ...text } }
}

// Paste copied clips so the earliest starts at `time`, keeping their spacing and track layout.
// Each kind is lifted to higher tracks together until none of the pasted clips overlap anything.
export function pasteClips(clips: Clip[], copied: Clip[], time: number, newId: () => string): { clips: Clip[]; ids: string[] } {
  if (!copied.length) return { clips, ids: [] }
  const earliest = Math.min(...copied.map(clip => clip.timelineStart))
  const placed: Clip[] = []
  for (const kind of ['video', 'audio', 'text'] as const) {
    const group = copied.filter(clip => clip.kind === kind).map(clip => ({ ...clip, id: newId(), timelineStart: Math.max(0, time + clip.timelineStart - earliest) }))
    if (!group.length) continue
    let lift = 0
    while (group.some(clip => clips.some(other => overlaps(other, { ...clip, track: clip.track + lift })))) lift++
    placed.push(...group.map(clip => ({ ...clip, track: clip.track + lift })))
  }
  return { clips: [...clips, ...placed], ids: placed.map(clip => clip.id) }
}

export const CANVAS_GUIDES = [0, 0.5, 1]

// Turn a clip by a number of degrees (a quarter turn is 90), wrapping round.
export const turnClip = (clip: Clip, degrees: number): Clip => ({ ...clip, rotation: normalizeDegrees(clipRotation(clip) + degrees) })

// Where the rotate handle lands: upright and quarter turns pull it in from 4 degrees away; Shift
// turns in 15 degree steps; Alt turns freely. Kept to a tenth of a degree.
export function snapRotation(degrees: number, { free = false, steps = false }: { free?: boolean; steps?: boolean }): number {
  const angle = normalizeDegrees(degrees)
  if (steps) return normalizeDegrees(Math.round(angle / 15) * 15)
  if (!free) {
    const quarter = Math.round(angle / 90) * 90
    if (Math.abs(angle - quarter) <= 4) return normalizeDegrees(quarter)
  }
  return normalizeDegrees(Math.round(angle * 10) / 10)
}

// Snap a box along one axis (frame fractions) so its nearest edge or centre lands on a canvas
// edge or the centre line. Returns how far to shift it and which guide it hit.
export function snapToCanvas(start: number, size: number, tolerance: number): { offset: number; guide: number | null } {
  let best = { offset: 0, guide: null as number | null, distance: tolerance }
  for (const guide of CANVAS_GUIDES) {
    for (const point of [start, start + size / 2, start + size]) {
      const distance = Math.abs(guide - point)
      if (distance <= best.distance) best = { offset: guide - point, guide, distance }
    }
  }
  return { offset: best.offset, guide: best.guide }
}

// ---------- resizing a picture by its handles ----------
// A handle is where it sits on the box: x and y are -1 (left/top), 0 (middle) or 1 (right/bottom).
export type ResizeHandle = { x: -1 | 0 | 1; y: -1 | 0 | 1 }
export const RESIZE_HANDLES: Array<ResizeHandle & { name: string }> = [
  { name: 'nw', x: -1, y: -1 }, { name: 'n', x: 0, y: -1 }, { name: 'ne', x: 1, y: -1 }, { name: 'e', x: 1, y: 0 },
  { name: 'se', x: 1, y: 1 }, { name: 's', x: 0, y: 1 }, { name: 'sw', x: -1, y: 1 }, { name: 'w', x: -1, y: 0 }
]
// A box by its centre and size, in pixels of the frame (origin at its top-left), turned about its centre.
export type PixelBox = { cx: number; cy: number; width: number; height: number }

// The resize cursor for a handle on a box turned by some degrees.
export function handleCursor(handle: ResizeHandle, degrees: number): string {
  const angle = Math.atan2(handle.y, handle.x) * 180 / Math.PI + degrees
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][((Math.round(angle / 45) % 4) + 4) % 4]
}

// Drag a handle to the pointer, as in Photoshop: the opposite corner or edge stays put. Corners keep
// the picture's shape and edges stretch one side; `proportional` says which (Shift flips it). An
// upright box's moving edges snap to the canvas edges and centre lines within `snap` pixels.
export function resizeBox(box: PixelBox, degrees: number, handle: ResizeHandle, pointer: { x: number; y: number },
  options: { proportional: boolean; frame: { width: number; height: number }; snap: number; min: number; maxWidth: number; maxHeight: number }
): { box: PixelBox; guides: { x: number | null; y: number | null } } {
  const radians = degrees * Math.PI / 180, cos = Math.cos(radians), sin = Math.sin(radians)
  const toFrame = (x: number, y: number) => ({ x: x * cos - y * sin, y: x * sin + y * cos })
  const offset = toFrame(-handle.x * box.width / 2, -handle.y * box.height / 2)
  const anchor = { x: box.cx + offset.x, y: box.cy + offset.y }
  // The pointer as seen from the anchor, in the box's own (unturned) directions.
  const dx = pointer.x - anchor.x, dy = pointer.y - anchor.y
  const local = { x: dx * cos + dy * sin, y: -dx * sin + dy * cos }
  const corner = handle.x !== 0 && handle.y !== 0
  let width = handle.x ? handle.x * local.x : box.width
  let height = handle.y ? handle.y * local.y : box.height
  // Scaling both sides alike: by how far the pointer pulls along the corner's diagonal, or along the edge.
  const factor = () => corner
    ? (width * box.width + height * box.height) / (box.width ** 2 + box.height ** 2)
    : handle.x ? width / box.width : height / box.height
  let k = options.proportional ? factor() : 1
  const guides: { x: number | null; y: number | null } = { x: null, y: null }
  if (!degrees && options.snap > 0) {
    const near = (edge: number, size: number) => {
      let best: { to: number; guide: number } | null = null, distance = options.snap
      for (const guide of CANVAS_GUIDES) if (Math.abs(edge - guide * size) <= distance) { distance = Math.abs(edge - guide * size); best = { to: guide * size, guide } }
      return best ? { ...best, distance } : null
    }
    const w = options.proportional ? k * box.width : width, h = options.proportional ? k * box.height : height
    const sx = handle.x ? near(anchor.x + handle.x * w, options.frame.width) : null
    const sy = handle.y ? near(anchor.y + handle.y * h, options.frame.height) : null
    if (options.proportional) {
      // One snapped side sets the size; the closer one wins.
      if (sx && (!sy || sx.distance <= sy.distance)) { k = handle.x * (sx.to - anchor.x) / box.width; guides.x = sx.guide }
      else if (sy) { k = handle.y * (sy.to - anchor.y) / box.height; guides.y = sy.guide }
    } else {
      if (sx) { width = handle.x * (sx.to - anchor.x); guides.x = sx.guide }
      if (sy) { height = handle.y * (sy.to - anchor.y); guides.y = sy.guide }
    }
  }
  if (options.proportional) {
    const low = Math.max(options.min / box.width, options.min / box.height), high = Math.min(options.maxWidth / box.width, options.maxHeight / box.height)
    k = Math.min(high, Math.max(low, k))
    width = k * box.width; height = k * box.height
  } else {
    width = Math.min(options.maxWidth, Math.max(options.min, width))
    height = Math.min(options.maxHeight, Math.max(options.min, height))
  }
  // The anchor stays; the centre is half the new size away from it.
  const half = toFrame(handle.x * width / 2, handle.y * height / 2)
  return { box: { cx: anchor.x + half.x, cy: anchor.y + half.y, width, height }, guides }
}
