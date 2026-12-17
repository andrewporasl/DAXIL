import React, { useRef, useState, useEffect, useLayoutEffect, useCallback } from 'react'
import type { Clip, CropSelection, MediaAsset, Project } from '@shared/types'
import { formatDuration } from '../lib/sizeEstimator'
import Icon from './Icon'
import { CropStrip, TextStrip, ZoomStrip } from './ToolStrip'
import ZoomOverlay from './ZoomOverlay'
import CanvasMenu from './CanvasMenu'
import Tracks, { rowHeight, ROW_GAP } from './Tracks'
import { clipEnd, clipLength, clipsAt, FILL_FRAME, handleCursor, maxTrackShift, PIP_FRAME, primaryClipAt, RESIZE_HANDLES, resizeBox, snapRotation, snapTargets, snapTime, snapToCanvas, playbackTime, sourceDuration, sourceTimeAt, timelineEnd, trackCount, trimEdge, turnClip, type Placement, type ResizeHandle, type Restack } from '../lib/edit'
import { clipCrop, clipRotation, clipStretch, clipZoom, croppedAspect, isFullFrame, pictureBox, rotatedSize, zoomView } from '@shared/transform'
import { drawText, layoutText } from '../lib/text'
import { resumePreviewAudio, setPreviewGain } from '../lib/audioGain'
import { clipGain, clipSpeed, dbToGain, gainToDb, MAX_VOLUME_DB, MIN_VOLUME_DB, trackGain } from '@shared/exportPlan'
import { assetName } from '../lib/media'
import { anchoredScrollLeft, clampZoom, formatRulerTime, maxZoom, MEDIA_MIME, MIN_ZOOM, parseMediaIds, rectsIntersect, rulerStep, timelineHeadroom, visibleSpan, wheelZoomFactor } from '../lib/timeline'
import { isOutsideDrag, readDrop, type DropData } from '../lib/drop'

export type SelectMode = 'replace' | 'toggle' | 'range' | 'preserve' | 'add'

interface Props {
  project: Project | null
  media: MediaAsset[]
  clips: Clip[]
  selectedIds: string[]
  hiddenVideoTracks: number[]
  mutedVideoTracks: number[]
  mutedAudioTracks: number[]
  trackVolumes: Record<string, number>
  muteAudio: boolean
  crop: CropSelection
  currentTime: number
  playbackRate: number
  canUndo: boolean
  canRedo: boolean
  onClipsChange: (clips: Clip[]) => void
  onSelect: (id: string, mode?: SelectMode) => void
  onMarqueeSelect: (ids: string[], additive: boolean) => void
  onClearSelection: () => void
  onTimeUpdate: (time: number) => void
  onSplit: () => void
  onRemoveSelected: () => void
  onDuplicate: () => void
  onAddText: () => void
  onRestack: (move: Restack) => void
  /** Makes the frame crop the clip's own crop; false when it couldn't. */
  onCropClip: (id: string) => boolean
  onUndo: () => void
  onRedo: () => void
  onInsertMedia: (ids: string[], placement: Placement) => void
  onDropData: (drop: { files: File[]; data: DropData }, placement: Placement) => void
  onToggleVideoTrack: (track: number) => void
  onToggleAudioTrack: (track: number) => void
  /** Mutes or unmutes the sound of every clip on a video track. */
  onToggleVideoSound: (track: number) => void
  onTrackVolumeChange: (kind: 'video' | 'audio', track: number, gain: number) => void
  onCropChange: (crop: CropSelection) => void
  onProjectChange: (project: Project) => void
  onPlaybackRateChange: (rate: number) => void
  onImport: () => void
  mediaPanel: React.ReactNode
  /** Playable stand-ins for sources Chromium can't decode, keyed by the original file path. */
  previewPaths?: Record<string, string>
  inspector: React.ReactNode
  timelineHeight: number
  onTimelineHeightChange: (height: number) => void
}

interface DisplayBounds { left: number; top: number; width: number; height: number }
type CropCorner = 'nw' | 'ne' | 'sw' | 'se'
type CropDragTarget = 'move' | CropCorner
interface CropDragState { target: CropDragTarget; startClientX: number; startClientY: number; crop: CropSelection }
const CROP_CORNERS: CropCorner[] = ['nw', 'ne', 'sw', 'se']
const MIN_CROP = 32
interface Marquee { pointerId: number; x: number; y: number; currentX: number; currentY: number; additive: boolean; active: boolean }
interface ClipGesture {
  pointerId: number
  clip: Clip
  edge: 'start' | 'end' | null
  ids: string[]
  startX: number
  startY: number
  pixelsPerSecond: number
  scrollLeft: number
  moved: boolean
  draft: Record<string, Clip>
  snapped: number | null
}

const SNAP_PIXELS = 8
const END_PAD = 48
const ZOOM_STEP = 1.25
const RULER_HEIGHT = 18
const SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2]

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))
// A gain in decibels for a label: −∞ at the bottom of the range, a sign on boosts.
const formatDb = (db: number, digits: number) => {
  if (db <= MIN_VOLUME_DB) return '−∞'
  const text = Math.abs(db).toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : `${db > 0 ? '+' : '−'}${text}`
}

// A video clip's picture height over its width; the frame's own when the source size is unknown.
const sourceAspect = (asset: MediaAsset | undefined, frameAspect: number) => asset && asset.metadata.width > 0 && asset.metadata.height > 0 ? asset.metadata.height / asset.metadata.width : frameAspect
// The shape the clip is drawn in: its source's, or its crop's.
const pictureAspect = (clip: Clip, asset: MediaAsset | undefined, frameAspect: number) => croppedAspect(clip, sourceAspect(asset, frameAspect))
const FRAME_MARGIN = 8
const isActive = (clip: Clip, time: number) => time >= clip.timelineStart - 1e-6 && time < clipEnd(clip) - 1e-6

// One video clip in the preview, kept in step with the timeline clock. Video clips carry
// their own sound unless muted. Elements mount a second early so the next cut has buffered.
// Layers stack in track order whatever is selected, like the export, and sit inside the frame
// box, which crops them as the export does. Their borders and handles are drawn by LayerFrames.
function VideoLayer({ clip, asset, previewPath, bounds, frameAspect, time, playing, rate, muted, gain, unzoomed, onPointerDown, onContextMenu }: {
  clip: Clip; asset?: MediaAsset; previewPath?: string; bounds: DisplayBounds; frameAspect: number; time: number; playing: boolean; rate: number; muted: boolean
  /** The clip's gain times its track's. */
  gain: number
  /** Show the whole picture, ignoring its zoom, while the zoom box is being edited. */
  unzoomed?: boolean
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void; onContextMenu: (event: React.MouseEvent<HTMLElement>) => void
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const active = isActive(clip, time)
  useEffect(() => {
    const video = ref.current
    if (!video) return
    // A GIF stretched past its end replays: its preview copy loops, and the clock wraps with it.
    const length = asset?.metadata.loops ? asset.metadata.durationSeconds : 0
    const target = playbackTime(clip, asset, time)
    video.loop = length > 0
    video.playbackRate = clamp(rate * clipSpeed(clip), 0.0625, 16)
    setPreviewGain(video, gain)
    video.muted = muted || clip.muted
    // Measured around the loop, so a GIF that just wrapped isn't seen as a second out.
    const gap = Math.abs(video.currentTime - target)
    const drift = length > 0 ? Math.min(gap, length - gap) : gap
    if (!playing || !active) { video.pause(); if (drift > 0.05) video.currentTime = target; return }
    if (drift > 0.2) video.currentTime = target
    if (video.paused) void video.play().catch(() => {})
  }, [clip, asset, time, playing, rate, muted, gain, active])
  const aspect = pictureAspect(clip, asset, frameAspect)
  const full = isFullFrame(clip)
  const degrees = clipRotation(clip)
  // Full-frame clips letterbox inside the project frame like the export does. Turning is about the
  // box's centre, which for a full-frame clip is the frame's centre and so the picture's too.
  const style: React.CSSProperties = {
    ...(full ? { left: 0, top: 0, width: bounds.width, height: bounds.height } : { left: clip.x * bounds.width, top: clip.y * bounds.height, width: clip.scale * bounds.width, height: clip.scale * bounds.width * aspect * clipStretch(clip) }),
    opacity: clip.opacity, visibility: active ? 'visible' : 'hidden', transform: degrees ? `rotate(${degrees}deg)` : undefined
  }
  const fitted = full ? pictureBox(clip, aspect, frameAspect) : null
  const picture: React.CSSProperties = fitted ? { left: `${fitted.x * 100}%`, top: `${fitted.y * 100}%`, width: `${fitted.width * 100}%`, height: `${fitted.height * 100}%` } : { inset: 0 }
  const crop = clipCrop(clip)
  // The zoom scales the picture up about its top-left corner and slides the box into view.
  const zoom = unzoomed ? null : clipZoom(clip)
  const view = zoom ? zoomView(zoom, time - clip.timelineStart, clipLength(clip)) : null
  const zoomStyle: React.CSSProperties | undefined = view && view.size < 0.9999 ? { transform: `scale(${1 / view.size}) translate(${-view.x * 100}%, ${-view.y * 100}%)` } : undefined
  const media: React.CSSProperties | undefined = crop ? { position: 'absolute', width: `${100 / crop.width}%`, height: `${100 / crop.height}%`, left: `${-crop.x / crop.width * 100}%`, top: `${-crop.y / crop.height * 100}%` } : undefined
  return <div className={`layer${full ? ' is-full' : ''}`} data-id={clip.id} style={style} onPointerDown={onPointerDown} onContextMenu={onContextMenu}>
    {/* The picture's own rectangle (fitted inside a full-frame clip), showing just the cropped part of the source. */}
    <div className="layer-picture" style={picture}><div className="layer-zoom" style={zoomStyle}>
      {asset?.metadata.still
        ? <img className="layer-video" style={media} src={`safe-file://video?path=${encodeURIComponent(asset.metadata.filePath)}`} alt="" draggable={false} />
        : <video ref={ref} playsInline preload="auto" crossOrigin="anonymous" className="layer-video" style={media} src={asset ? `safe-file://video?path=${encodeURIComponent(previewPath ?? asset.metadata.filePath)}` : undefined} />}
    </div></div>
  </div>
}

// The outline of every picture on screen, drawn above all of them so a covered one still shows
// where it is. They let clicks through to the pictures; only the selected one's handles take them.
// Corners keep the picture's shape and edges stretch one side, as in Photoshop; Shift swaps that.
function LayerFrames({ clips, media, bounds, frameAspect, selectedIds, onResizeDown, onRotateDown }: {
  clips: Clip[]; media: MediaAsset[]; bounds: DisplayBounds; frameAspect: number; selectedIds: string[]
  onResizeDown: (event: React.PointerEvent<HTMLElement>, clip: Clip, handle: ResizeHandle) => void; onRotateDown: (event: React.PointerEvent<HTMLElement>, clip: Clip) => void
}) {
  return <>{clips.map(clip => {
    const box = pictureBox(clip, pictureAspect(clip, media.find(asset => asset.id === clip.mediaId), frameAspect), frameAspect)
    const selected = selectedIds.includes(clip.id)
    const degrees = clipRotation(clip)
    return <div key={clip.id} className={`layer-frame${selected ? ' is-selected' : ''}${isFullFrame(clip) ? ' is-full' : ''}`} data-id={clip.id}
      style={{ left: bounds.left + box.x * bounds.width, top: bounds.top + box.y * bounds.height, width: box.width * bounds.width, height: box.height * bounds.height, transform: degrees ? `rotate(${degrees}deg)` : undefined }}>
      {selected && <>
        {RESIZE_HANDLES.map(handle => <div key={handle.name} className={`layer-resize-handle is-${handle.name}`} data-handle={handle.name}
          style={{ cursor: handleCursor(handle, degrees) }} onPointerDown={event => onResizeDown(event, clip, { x: handle.x, y: handle.y })}
          title={handle.x && handle.y ? 'Drag to resize · Shift: change width and height separately · Alt: no snapping' : `Drag to stretch the ${handle.x ? 'width' : 'height'} · Shift: keep the shape · Alt: no snapping`} />)}
        <div className="layer-rotate-handle" onPointerDown={event => onRotateDown(event, clip)} title={`Drag to rotate (${Math.round(degrees * 10) / 10}°) · Shift: 15° steps · Alt: no snapping`} />
      </>}
    </div>
  })}</>
}

// Text measuring doesn't need a visible canvas.
let measureContext: CanvasRenderingContext2D | null = null
const measurer = () => measureContext ??= document.createElement('canvas').getContext('2d')

// Text clips under the playhead, drawn with the same code that renders them for export,
// plus an invisible box over each one to grab it.
function TextOverlay({ clips, bounds, selectedIds, onPointerDown, onDoubleClick, onContextMenu }: {
  clips: Clip[]; bounds: DisplayBounds; selectedIds: string[]
  onPointerDown: (event: React.PointerEvent<HTMLElement>, clip: Clip) => void; onDoubleClick: (clip: Clip) => void; onContextMenu: (event: React.MouseEvent<HTMLElement>, clip: Clip) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const ratio = window.devicePixelRatio || 1
    const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio)
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height }
    ctx.clearRect(0, 0, width, height)
    ctx.save()
    ctx.translate(bounds.left * ratio, bounds.top * ratio)
    for (const clip of clips) drawText(ctx, clip, bounds.width * ratio, bounds.height * ratio)
    ctx.restore()
  })
  const ctx = measurer()
  return <>
    <canvas ref={ref} className="text-canvas" aria-hidden="true" />
    {ctx && clips.map(clip => {
      const box = layoutText(ctx, clip, bounds.width, bounds.height)
      if (!box) return null
      return <div key={clip.id} className={`layer-text${selectedIds.includes(clip.id) ? ' is-selected' : ''}`} data-id={clip.id}
        style={{ left: bounds.left + box.left, top: bounds.top + box.top, width: box.width, height: box.height }}
        onPointerDown={event => onPointerDown(event, clip)} onClick={event => event.stopPropagation()} onDoubleClick={event => { event.stopPropagation(); onDoubleClick(clip) }}
        onContextMenu={event => onContextMenu(event, clip)} />
    })}
  </>
}

export default function Editor({
  project, media, clips, selectedIds, hiddenVideoTracks, mutedVideoTracks, mutedAudioTracks, trackVolumes, muteAudio, crop, currentTime, playbackRate, canUndo, canRedo,
  onClipsChange, onSelect, onMarqueeSelect, onClearSelection, onTimeUpdate, onSplit, onRemoveSelected, onDuplicate, onAddText, onRestack, onCropClip, onUndo, onRedo,
  onInsertMedia, onDropData, onToggleVideoTrack, onToggleAudioTrack, onToggleVideoSound, onTrackVolumeChange, onCropChange, onProjectChange, onPlaybackRateChange, onImport,
  mediaPanel, inspector, timelineHeight, onTimelineHeightChange, previewPaths = {}
}: Props) {
  const previewRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const headersRef = useRef<HTMLDivElement>(null)
  const [openMenu, setOpenMenu] = useState<{ x: number; y: number; up: boolean; clip: Clip | null } | null>(null)
  // The track volume popover, opened from a track header's level button.
  const [levelMenu, setLevelMenu] = useState<{ kind: 'video' | 'audio'; track: number; x: number; y: number } | null>(null)
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const pendingAnchor = useRef<{ time: number; clientX: number } | null>(null)
  const [view, setView] = useState({ scrollLeft: 0, width: 0, stripWidth: 0 })
  const [marquee, setMarquee] = useState<Marquee | null>(null)
  const marqueeRef = useRef<Marquee | null>(null)
  const scrubbing = useRef<number | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const timeRef = useRef(currentTime)
  timeRef.current = currentTime
  const [displayBounds, setDisplayBounds] = useState<DisplayBounds | null>(null)
  const displayBoundsRef = useRef<DisplayBounds | null>(null)
  const cropDragRef = useRef<CropDragState | null>(null)
  const [cropDragging, setCropDragging] = useState<CropDragTarget | null>(null)
  const [tool, setTool] = useState<'crop' | 'zoom' | null>(null)
  const [layerDraft, setLayerDraft] = useState<Clip | null>(null)
  // A drag in the preview ends with a click on the frame; that click must not toggle playback.
  const draggedLayer = useRef(false)
  const [canvasGuides, setCanvasGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null })
  // centre: the picture's centre on screen, which turning and centred resizing pivot around.
  const layerDragRef = useRef<{ clip: Clip; mode: 'move' | 'resize' | 'rotate'; handle?: ResizeHandle; startX: number; startY: number; centre: { x: number; y: number }; next: Clip } | null>(null)
  const gestureRef = useRef<ClipGesture | null>(null)
  const [gestureDraft, setGestureDraft] = useState<{ clips: Record<string, Clip>; snapped: number | null; trimming: Clip | null } | null>(null)
  const [dropHint, setDropHint] = useState<{ kind: Clip['kind']; track: number; time: number; length: number } | null>(null)
  const dragPointer = useRef<{ x: number; y: number } | null>(null)

  const frameWidth = project?.width || 1280
  const frameHeight = project?.height || 720
  const frameAspect = frameHeight / frameWidth
  const fps = project?.fps || 30
  const duration = timelineEnd(clips)
  // The timeline's scale only grows on its own. Shortening or deleting clips never re-zooms it;
  // Fit (\ or the zoom label) re-fits to the clips plus headroom. Export still ends at the last clip.
  const [spanFloor, setSpanFloor] = useState(0)
  const axisSpan = clips.length ? Math.max(timelineHeadroom(duration), spanFloor) : timelineHeadroom(0)
  useEffect(() => { setSpanFloor(floor => clips.length ? Math.max(floor, axisSpan) : 0) }, [axisSpan, clips.length])
  const displayClips = gestureDraft ? clips.map(clip => gestureDraft.clips[clip.id] ?? clip) : layerDraft ? clips.map(clip => clip.id === layerDraft.id ? layerDraft : clip) : clips
  const renderSpan = visibleSpan(axisSpan, zoom, timelineEnd(displayClips))
  // Rows are laid out from the committed clips so a drag can't grow the track list under the pointer.
  // Text rows only appear once there is text, plus one spare row to drag onto.
  const textTracks = clips.some(clip => clip.kind === 'text') ? Array.from({ length: trackCount(clips, 'text') }, (_, i) => i).reverse() : []
  const videoTracks = Array.from({ length: trackCount(clips, 'video') }, (_, i) => i).reverse()
  const audioTracks = Array.from({ length: trackCount(clips, 'audio') }, (_, i) => i)
  const selectedClips = clips.filter(clip => selectedIds.includes(clip.id))
  const hasProject = Boolean(project)
  const selectedText = selectedClips.length === 1 && selectedClips[0].kind === 'text' ? selectedClips[0] : null
  const focusText = () => setTimeout(() => { const box = document.querySelector<HTMLTextAreaElement>('.text-strip-content'); box?.focus(); box?.select() }, 0)
  const toggleTool = (next: 'crop' | 'zoom') => {
    if (next === 'crop' && tool !== 'crop' && !crop.enabled) startCrop()
    setTool(tool === next ? null : next)
  }
  // A fresh crop box starts a little inside the frame so the corners are easy to grab.
  const startCrop = () => {
    const width = Math.round(frameWidth * 0.8 / 2) * 2, height = Math.round(frameHeight * 0.8 / 2) * 2
    onCropChange({ enabled: true, width, height, x: Math.round((frameWidth - width) / 2), y: Math.round((frameHeight - height) / 2) })
  }
  const assetFor = (clip: Clip) => media.find(asset => asset.id === clip.mediaId)
  const sourceLength = (clip: Clip) => sourceDuration(clip, media)

  // ---------- playback clock ----------
  const setTime = useCallback((time: number) => onTimeUpdate(clamp(time, 0, Math.max(0, timelineEnd(clips)))), [clips, onTimeUpdate])
  useEffect(() => {
    if (!isPlaying) return
    const end = timelineEnd(clips)
    const origin = timeRef.current >= end - 1e-3 ? 0 : timeRef.current
    const startedAt = performance.now()
    let frame = 0
    const tick = () => {
      const next = origin + (performance.now() - startedAt) / 1000 * playbackRate
      if (next >= end) { onTimeUpdate(end); setIsPlaying(false); return }
      onTimeUpdate(next)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [isPlaying, playbackRate, clips, onTimeUpdate])
  const togglePlayback = useCallback(() => { if (duration > 0) { resumePreviewAudio(); setIsPlaying(playing => !playing) } }, [duration])
  useEffect(() => { if (duration <= 0) setIsPlaying(false) }, [duration])
  const seekBy = (delta: number) => setTime(currentTime + delta)

  // ---------- zoom ----------
  const changeZoom = (next: number, anchorClientX?: number) => {
    const viewport = viewportRef.current
    const strip = contentRef.current
    if (!viewport || !strip) return
    const normalized = clampZoom(next, axisSpan)
    if (Math.abs(normalized - zoomRef.current) < 1e-6) return
    const stripRect = strip.getBoundingClientRect()
    const viewRect = viewport.getBoundingClientRect()
    let clientX = anchorClientX
    if (clientX === undefined) {
      const playX = stripRect.left + currentTime / renderSpan * stripRect.width
      clientX = playX >= viewRect.left && playX <= viewRect.right ? playX : viewRect.left + viewRect.width / 2
    }
    if (!pendingAnchor.current) pendingAnchor.current = { time: clamp((clientX - stripRect.left) / stripRect.width * renderSpan, 0, renderSpan), clientX }
    zoomRef.current = normalized
    setZoom(normalized)
  }
  const changeZoomRef = useRef(changeZoom)
  changeZoomRef.current = changeZoom
  const fitTimeline = () => { setSpanFloor(0); changeZoom(1) }
  const fitTimelineRef = useRef(fitTimeline)
  fitTimelineRef.current = fitTimeline
  useLayoutEffect(() => {
    const anchor = pendingAnchor.current
    const viewport = viewportRef.current
    const strip = contentRef.current
    pendingAnchor.current = null
    if (!anchor || !viewport || !strip) return
    const rect = strip.getBoundingClientRect()
    viewport.scrollLeft = anchoredScrollLeft(viewport.scrollLeft, rect.left, rect.width, renderSpan, anchor.time, anchor.clientX)
  }, [zoom])
  useEffect(() => {
    const viewport = viewportRef.current
    const strip = contentRef.current
    if (!viewport || !strip) return
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setView({ scrollLeft: viewport.scrollLeft, width: viewport.clientWidth, stripWidth: strip.getBoundingClientRect().width }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(viewport); observer.observe(strip)
    viewport.addEventListener('scroll', measure, { passive: true })
    return () => { cancelAnimationFrame(frame); observer.disconnect(); viewport.removeEventListener('scroll', measure) }
  }, [])
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const wheel = (event: WheelEvent) => {
      if (gestureRef.current) return
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        changeZoomRef.current(zoomRef.current * wheelZoomFactor(event.deltaY, event.deltaMode), event.clientX)
      } else if (!event.shiftKey && Math.abs(event.deltaX) < Math.abs(event.deltaY) && viewport.scrollHeight > viewport.clientHeight) {
        return // vertical wheel scrolls the tracks natively
      } else if (viewport.scrollWidth > viewport.clientWidth) {
        event.preventDefault()
        const unit = event.deltaMode === 1 ? 16 : 1
        viewport.scrollLeft += (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * unit
      }
    }
    viewport.addEventListener('wheel', wheel, { passive: false })
    return () => viewport.removeEventListener('wheel', wheel)
  }, [])
  useEffect(() => {
    const viewport = viewportRef.current
    const headers = headersRef.current
    if (!viewport || !headers) return
    const sync = () => { headers.style.transform = `translateY(${-viewport.scrollTop}px)` }
    sync()
    viewport.addEventListener('scroll', sync, { passive: true })
    return () => viewport.removeEventListener('scroll', sync)
  }, [])
  // Page the view forward during playback so the playhead never runs off screen.
  useEffect(() => {
    const viewport = viewportRef.current
    if (!isPlaying || scrubbing.current !== null || !viewport || view.stripWidth <= 0) return
    const x = currentTime / renderSpan * view.stripWidth
    if (x > viewport.scrollLeft + viewport.clientWidth - 24 || x < viewport.scrollLeft) viewport.scrollLeft = x - viewport.clientWidth * 0.1
  }, [currentTime, isPlaying, renderSpan, view.stripWidth])

  const pixelsPerSecond = view.stripWidth > 0 ? view.stripWidth / renderSpan : 0
  const timeAtClientX = (clientX: number) => {
    const strip = contentRef.current
    if (!strip) return 0
    const rect = strip.getBoundingClientRect()
    return rect.width > 0 ? clamp((clientX - rect.left) / rect.width * renderSpan, 0, renderSpan) : 0
  }

  // ---------- preview frame bounds, crop drag ----------
  useEffect(() => {
    const preview = previewRef.current
    if (!preview || !project) { displayBoundsRef.current = null; setDisplayBounds(null); return }
    const update = () => {
      const rect = preview.getBoundingClientRect()
      // A margin round the frame, so the resize handles on a picture at its edge aren't cut off.
      const room = { width: rect.width - FRAME_MARGIN * 2, height: rect.height - FRAME_MARGIN * 2 }
      if (room.width <= 0 || room.height <= 0) return
      let width = room.width, height = room.height, left = FRAME_MARGIN, top = FRAME_MARGIN
      if (room.width / room.height > frameWidth / frameHeight) { width = height * frameWidth / frameHeight; left += (room.width - width) / 2 }
      else { height = width * frameHeight / frameWidth; top += (room.height - height) / 2 }
      const next = { left, top, width, height }
      displayBoundsRef.current = next
      setDisplayBounds(next)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(preview)
    return () => observer.disconnect()
  }, [project, frameWidth, frameHeight])
  const startCropDrag = (event: React.MouseEvent<HTMLDivElement>, target: CropDragTarget) => {
    event.preventDefault(); event.stopPropagation()
    cropDragRef.current = { target, startClientX: event.clientX, startClientY: event.clientY, crop }
    setCropDragging(target)
  }
  useEffect(() => {
    if (!cropDragging) return
    const onMove = (event: MouseEvent) => {
      const drag = cropDragRef.current
      const bounds = displayBoundsRef.current
      if (!drag || !bounds || bounds.width <= 0) return
      const dx = (event.clientX - drag.startClientX) * frameWidth / bounds.width
      const dy = (event.clientY - drag.startClientY) * frameHeight / bounds.height
      if (drag.target === 'move') {
        const x = clamp(Math.round(drag.crop.x + dx), 0, frameWidth - drag.crop.width)
        const y = clamp(Math.round(drag.crop.y + dy), 0, frameHeight - drag.crop.height)
        onCropChange({ ...drag.crop, enabled: true, x, y })
      } else {
        // Drag the grabbed corner; the opposite corner stays pinned.
        const { x: x0, y: y0, width: w0, height: h0 } = drag.crop
        let left = x0, top = y0, right = x0 + w0, bottom = y0 + h0
        if (drag.target.includes('w')) left = clamp(Math.round(x0 + dx), 0, right - MIN_CROP)
        else right = clamp(Math.round(x0 + w0 + dx), left + MIN_CROP, frameWidth)
        if (drag.target.includes('n')) top = clamp(Math.round(y0 + dy), 0, bottom - MIN_CROP)
        else bottom = clamp(Math.round(y0 + h0 + dy), top + MIN_CROP, frameHeight)
        onCropChange({ enabled: true, x: left, y: top, width: right - left, height: bottom - top })
      }
    }
    const onUp = () => { cropDragRef.current = null; setCropDragging(null) }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp) }
  }, [cropDragging, frameWidth, frameHeight, onCropChange])

  // ---------- video layer drag/resize in the preview ----------
  const startLayerDrag = (event: React.PointerEvent<HTMLElement>, clip: Clip, mode: 'move' | 'resize' | 'rotate', handle?: ResizeHandle) => {
    if (event.button !== 0) return
    event.preventDefault(); event.stopPropagation()
    if (!selectedIds.includes(clip.id)) onSelect(clip.id, 'replace')
    // A turned box keeps its centre, so the centre of its on-screen bounds is the picture's centre.
    const frame = event.currentTarget.closest('.layer-frame') ?? event.currentTarget
    const r = frame.getBoundingClientRect()
    layerDragRef.current = { clip, mode, handle, startX: event.clientX, startY: event.clientY, centre: { x: r.left + r.width / 2, y: r.top + r.height / 2 }, next: clip }
    setLayerDraft(clip)
  }
  useEffect(() => {
    if (!layerDraft) return
    const move = (event: PointerEvent) => {
      const drag = layerDragRef.current
      const bounds = displayBoundsRef.current
      if (!drag || !bounds || bounds.width <= 0) return
      const dx = (event.clientX - drag.startX) / bounds.width
      const dy = (event.clientY - drag.startY) / bounds.height
      const asset = assetFor(drag.clip)?.metadata
      const aspect = croppedAspect(drag.clip, asset && asset.width > 0 ? asset.height / asset.width : frameAspect)
      // Edges and centres snap to the canvas edges and centre lines; hold Alt to place freely.
      const tolX = event.altKey ? 0 : SNAP_PIXELS / bounds.width, tolY = event.altKey ? 0 : SNAP_PIXELS / bounds.height
      let guides: { x: number | null; y: number | null } = { x: null, y: null }
      let next: Clip
      if (drag.clip.kind === 'text') {
        // Text is placed by its centre; snapping uses its drawn box.
        const box = measurer() && layoutText(measurer()!, drag.clip, bounds.width, bounds.height)
        const w = box ? box.width / bounds.width : 0, h = box ? box.height / bounds.height : 0
        const x = drag.clip.x + dx, y = drag.clip.y + dy
        const sx = snapToCanvas(x - w / 2, w, tolX), sy = snapToCanvas(y - h / 2, h, tolY)
        guides = { x: sx.guide, y: sy.guide }
        next = { ...drag.clip, x: clamp(x + sx.offset, 0, 1), y: clamp(y + sy.offset, 0, 1) }
      } else if (drag.mode === 'rotate') {
        // The handle's angle around the centre, measured from where the drag began.
        const angle = (x: number, y: number) => Math.atan2(y - drag.centre.y, x - drag.centre.x) * 180 / Math.PI
        const turned = clipRotation(drag.clip) + angle(event.clientX, event.clientY) - angle(drag.startX, drag.startY)
        next = { ...drag.clip, rotation: snapRotation(turned, { free: event.altKey, steps: event.shiftKey }) }
      } else if (drag.mode === 'move') {
        const h = drag.clip.scale * aspect * clipStretch(drag.clip) / frameAspect
        // Snapping uses the space the picture covers, which for a turned one is wider than its box.
        const covers = rotatedSize(drag.clip.scale * bounds.width, h * bounds.height, clipRotation(drag.clip))
        const w = covers.width / bounds.width, hh = covers.height / bounds.height
        const sx = snapToCanvas(drag.clip.x + dx + (drag.clip.scale - w) / 2, w, tolX), sy = snapToCanvas(drag.clip.y + dy + (h - hh) / 2, hh, tolY)
        guides = { x: sx.guide, y: sy.guide }
        next = { ...drag.clip, x: clamp(drag.clip.x + dx + sx.offset, -drag.clip.scale * 0.9, 1 - drag.clip.scale * 0.1), y: clamp(drag.clip.y + dy + sy.offset, -h * 0.9, 1 - h * 0.1) }
      } else {
        // A handle: the opposite corner or edge stays put, also on a turned picture (see resizeBox).
        // The box is worked in frame pixels; the pointer moves the handle from where it was grabbed.
        const start = pictureBox(drag.clip, aspect, frameAspect)
        const W = bounds.width, H = bounds.height
        const box = { cx: (start.x + start.width / 2) * W, cy: (start.y + start.height / 2) * H, width: start.width * W, height: start.height * H }
        const handle = drag.handle ?? { x: 1, y: 1 }
        const degrees = clipRotation(drag.clip), radians = degrees * Math.PI / 180
        const hx = handle.x * box.width / 2, hy = handle.y * box.height / 2
        const grabbed = { x: box.cx + hx * Math.cos(radians) - hy * Math.sin(radians), y: box.cy + hx * Math.sin(radians) + hy * Math.cos(radians) }
        const corner = handle.x !== 0 && handle.y !== 0
        const result = resizeBox(box, degrees, handle, { x: grabbed.x + event.clientX - drag.startX, y: grabbed.y + event.clientY - drag.startY },
          { proportional: corner !== event.shiftKey, frame: { width: W, height: H }, snap: event.altKey ? 0 : SNAP_PIXELS, min: 0.05 * W, maxWidth: W, maxHeight: 10 * H })
        guides = result.guides
        const { cx, cy, width, height } = result.box
        const stretch = Math.round(height / (width * aspect) * 1e4) / 1e4
        next = { ...drag.clip, scale: clamp(width / W, 0.05, 1), x: (cx - width / 2) / W, y: (cy - height / 2) / H, ...(stretch === 1 && drag.clip.stretch === undefined ? {} : { stretch }) }
      }
      setCanvasGuides(current => current.x === guides.x && current.y === guides.y ? current : guides)
      drag.next = next
      setLayerDraft(next)
    }
    const end = () => {
      const drag = layerDragRef.current
      layerDragRef.current = null
      setLayerDraft(null)
      setCanvasGuides({ x: null, y: null })
      if (!drag) return
      const { next, clip } = drag
      const changed = next.x !== clip.x || next.y !== clip.y || next.scale !== clip.scale || clipStretch(next) !== clipStretch(clip) || clipRotation(next) !== clipRotation(clip)
      draggedLayer.current = changed
      if (changed) onClipsChange(clips.map(item => item.id === clip.id ? next : item))
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
    return () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', end); document.removeEventListener('pointercancel', end) }
  }, [Boolean(layerDraft), clips, media, frameAspect, onClipsChange])

  // ---------- timeline clip drag: move across time and tracks, or trim an edge ----------
  const rowAt = (clientX: number, clientY: number): { kind: Clip['kind']; track: number } | null => {
    const element = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('.track')
    if (!element?.dataset.kind) return null
    return { kind: element.dataset.kind as Clip['kind'], track: Number(element.dataset.track) }
  }
  const onClipPointerDown = (event: React.PointerEvent<HTMLElement>, clip: Clip, edge: 'start' | 'end' | null) => {
    if (event.button !== 0 || !contentRef.current) return
    event.preventDefault(); event.stopPropagation()
    const additive = event.ctrlKey || event.metaKey
    const selected = selectedIds.includes(clip.id)
    if (edge) { if (!selected) onSelect(clip.id, 'replace') }
    else onSelect(clip.id, additive ? 'toggle' : event.shiftKey ? 'range' : selected ? 'preserve' : 'replace')
    if (additive || event.shiftKey) return
    event.currentTarget.setPointerCapture(event.pointerId)
    setIsPlaying(false)
    const ids = edge ? [clip.id] : selected ? selectedIds : [clip.id]
    gestureRef.current = { pointerId: event.pointerId, clip, edge, ids, startX: event.clientX, startY: event.clientY, pixelsPerSecond: contentRef.current.getBoundingClientRect().width / renderSpan, scrollLeft: viewportRef.current?.scrollLeft ?? 0, moved: false, draft: {}, snapped: null }
    dragPointer.current = { x: event.clientX, y: event.clientY }
  }
  useEffect(() => {
    const move = (event: PointerEvent) => {
      const g = gestureRef.current
      if (!g || event.pointerId !== g.pointerId) return
      dragPointer.current = { x: event.clientX, y: event.clientY }
      updateGesture(event.clientX, event.clientY, event.altKey)
    }
    const up = (event: PointerEvent) => { if (gestureRef.current && event.pointerId === gestureRef.current.pointerId) finishGesture(false) }
    const cancel = () => finishGesture(true)
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && gestureRef.current) { event.stopPropagation(); finishGesture(true) } }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', cancel)
    document.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
    return () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', cancel); document.removeEventListener('keydown', key, true); window.removeEventListener('blur', cancel) }
  })
  const updateGesture = (clientX: number, clientY: number, noSnap: boolean) => {
    const g = gestureRef.current
    const viewport = viewportRef.current
    if (!g || !viewport) return
    const scrolled = viewport.scrollLeft - g.scrollLeft
    const dx = clientX - g.startX + scrolled
    if (!g.moved && Math.hypot(dx, clientY - g.startY) < 3) return
    g.moved = true
    const dt = dx / g.pixelsPerSecond
    const draft: Record<string, Clip> = {}
    let snapped: number | null = null
    const tolerance = SNAP_PIXELS / g.pixelsPerSecond
    if (g.edge) {
      const asset = assetFor(g.clip)
      const original = g.edge === 'start' ? g.clip.startSeconds : g.clip.endSeconds
      // Timeline seconds become source seconds at the clip's own speed.
      const speed = clipSpeed(g.clip)
      let sourceTime = original + dt * speed
      if (!noSnap) {
        const edgeTime = g.edge === 'start' ? g.clip.timelineStart + dt : clipEnd(g.clip) + dt
        const snap = snapTime(edgeTime, snapTargets(clips, [g.clip.id], currentTime), tolerance)
        if (snap.snapped !== null) { sourceTime = original + (snap.time - (g.edge === 'start' ? g.clip.timelineStart : clipEnd(g.clip))) * speed; snapped = snap.snapped }
      }
      draft[g.clip.id] = trimEdge(g.clip, g.edge, sourceTime, sourceLength(g.clip), asset?.metadata.fps || fps)
    } else {
      const moving = clips.filter(clip => g.ids.includes(clip.id))
      const earliest = Math.min(...moving.map(clip => clip.timelineStart))
      let shift = Math.max(-earliest, dt)
      if (!noSnap) {
        const targets = snapTargets(clips, g.ids, currentTime)
        const start = snapTime(g.clip.timelineStart + shift, targets, tolerance)
        const end = snapTime(clipEnd(g.clip) + shift, targets, tolerance)
        if (start.snapped !== null) { shift = start.time - g.clip.timelineStart; snapped = start.snapped }
        else if (end.snapped !== null) { shift = end.time - clipEnd(g.clip); snapped = end.snapped }
        shift = Math.max(-earliest, shift)
      }
      const row = rowAt(clientX, clientY)
      const lowest = Math.min(...moving.filter(clip => clip.kind === g.clip.kind).map(clip => clip.track))
      const trackShift = row && row.kind === g.clip.kind ? Math.min(maxTrackShift(clips, g.ids, g.clip.kind), Math.max(-lowest, row.track - g.clip.track)) : 0
      for (const clip of moving) draft[clip.id] = { ...clip, timelineStart: Math.max(0, clip.timelineStart + shift), track: clip.kind === g.clip.kind ? clip.track + trackShift : clip.track }
    }
    g.draft = draft
    g.snapped = snapped
    setGestureDraft({ clips: draft, snapped, trimming: g.edge ? draft[g.clip.id] : null })
  }
  const finishGesture = (cancel: boolean) => {
    const g = gestureRef.current
    gestureRef.current = null
    dragPointer.current = null
    setGestureDraft(null)
    if (!g || cancel || !g.moved) return
    const changed = Object.values(g.draft).some(next => {
      const before = clips.find(clip => clip.id === next.id)
      return before && (before.timelineStart !== next.timelineStart || before.track !== next.track || before.startSeconds !== next.startSeconds || before.endSeconds !== next.endSeconds)
    })
    if (changed) onClipsChange(clips.map(clip => g.draft[clip.id] ?? clip))
  }
  // Auto-scroll while dragging near the viewport edges (clip drags and external drags alike).
  const dragging = Boolean(gestureDraft) || Boolean(dropHint)
  useEffect(() => {
    if (!dragging) return
    let frame = 0
    const tick = () => {
      const viewport = viewportRef.current
      const pointer = dragPointer.current
      if (viewport && pointer) {
        const rect = viewport.getBoundingClientRect()
        if (pointer.x > rect.right - 40) viewport.scrollLeft += 10
        else if (pointer.x < rect.left + 40) viewport.scrollLeft -= 10
        if (gestureRef.current) updateGesture(pointer.x, pointer.y, false)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [dragging])

  // ---------- external drops (pool assets, OS files) ----------
  const placementAt = (clientX: number, clientY: number): Placement => {
    const row = rowAt(clientX, clientY)
    const time = timeAtClientX(clientX)
    if (row) return { kind: row.kind, track: row.track, time }
    const content = contentRef.current?.getBoundingClientRect()
    if (content && clientY < content.top + RULER_HEIGHT + 4) return { kind: 'video', track: trackCount(clips, 'video') - 1, time }
    return { kind: 'audio', track: trackCount(clips, 'audio') - 1, time }
  }
  const finishDrop = () => { setDropHint(null); dragPointer.current = null }

  // ---------- ruler scrubbing, marquee ----------
  const startScrub = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    scrubbing.current = event.pointerId
    setIsPlaying(false)
    setTime(timeAtClientX(event.clientX))
  }
  const moveScrub = (event: React.PointerEvent<HTMLDivElement>) => { if (scrubbing.current === event.pointerId) setTime(timeAtClientX(event.clientX)) }
  const endScrub = (event: React.PointerEvent<HTMLDivElement>) => { if (scrubbing.current === event.pointerId) scrubbing.current = null }
  const contentPoint = (event: { clientX: number; clientY: number }) => {
    const rect = contentRef.current!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  const startMarquee = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !contentRef.current || gestureRef.current) return
    if ((event.target as HTMLElement).closest('.clip, .timeline-ruler, button')) return
    const viewport = viewportRef.current
    if (viewport && (event.clientY > viewport.getBoundingClientRect().top + viewport.clientTop + viewport.clientHeight || event.clientX > viewport.getBoundingClientRect().left + viewport.clientLeft + viewport.clientWidth)) return
    const point = contentPoint(event)
    marqueeRef.current = { pointerId: event.pointerId, x: point.x, y: point.y, currentX: point.x, currentY: point.y, additive: event.shiftKey || event.ctrlKey || event.metaKey, active: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveMarquee = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = marqueeRef.current
    if (!current || current.pointerId !== event.pointerId) return
    const point = contentPoint(event)
    const next = { ...current, currentX: point.x, currentY: point.y, active: current.active || Math.hypot(point.x - current.x, point.y - current.y) > 4 }
    marqueeRef.current = next
    if (next.active) setMarquee(next)
  }
  const endMarquee = (event: React.PointerEvent<HTMLDivElement>, cancel = false) => {
    const current = marqueeRef.current
    if (!current || current.pointerId !== event.pointerId || !contentRef.current) return
    marqueeRef.current = null
    setMarquee(null)
    if (cancel) return
    if (!current.active) {
      if (!current.additive) onClearSelection()
      setIsPlaying(false)
      setTime(timeAtClientX(event.clientX))
      return
    }
    const origin = contentRef.current.getBoundingClientRect()
    const box = { left: Math.min(current.x, current.currentX), right: Math.max(current.x, current.currentX), top: Math.min(current.y, current.currentY), bottom: Math.max(current.y, current.currentY) }
    const hits = Array.from(contentRef.current.querySelectorAll<HTMLElement>('.clip[data-id]'))
      .filter(element => { const r = element.getBoundingClientRect(); return rectsIntersect(box, { left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top }) })
      .map(element => element.dataset.id!)
    onMarqueeSelect(hits, current.additive)
  }

  // ---------- edits ----------
  const replaceClip = (next: Clip) => onClipsChange(clips.map(clip => clip.id === next.id ? next : clip))
  // Right-click a picture or text in the preview for the same menu as on the timeline.
  const openClipMenu = (event: React.MouseEvent<HTMLElement>, clip: Clip) => {
    event.preventDefault(); event.stopPropagation()
    if (!selectedIds.includes(clip.id)) onSelect(clip.id, 'replace')
    setOpenMenu({ x: event.clientX, y: event.clientY, up: false, clip })
  }
  const editSelected = (patch: (clip: Clip) => Clip) => onClipsChange(clips.map(clip => selectedIds.includes(clip.id) ? patch(clip) : clip))
  const markTrim = useCallback((edge: 'start' | 'end') => {
    const target = selectedClips.length === 1 ? selectedClips[0] : primaryClipAt(clips, currentTime)
    if (!target) return
    const sourceTime = sourceTimeAt(target, currentTime)
    if (sourceTime === null) return
    const asset = media.find(item => item.id === target.mediaId)
    const next = trimEdge(target, edge, sourceTime, sourceDuration(target, media), asset?.metadata.fps || fps)
    if (next.startSeconds === target.startSeconds && next.endSeconds === target.endSeconds) return
    onSelect(target.id, 'replace')
    onClipsChange(clips.map(clip => clip.id === target.id ? next : clip))
  }, [clips, selectedClips, currentTime, media, fps, onClipsChange, onSelect])
  const nudge = (dt: number, dTrack: number) => {
    if (!selectedClips.length) return
    const earliest = Math.min(...selectedClips.map(clip => clip.timelineStart))
    const shift = Math.max(-earliest, dt)
    onClipsChange(clips.map(clip => {
      if (!selectedIds.includes(clip.id)) return clip
      const lowest = Math.min(...selectedClips.filter(item => item.kind === clip.kind).map(item => item.track))
      const up = Math.min(maxTrackShift(clips, selectedIds, clip.kind), Math.max(-lowest, dTrack))
      return { ...clip, timelineStart: Math.max(0, clip.timelineStart + shift), track: Math.max(0, clip.track + up) }
    }))
  }
  // The clip C crops: the selected video clip, else the top picture under the playhead.
  const cropTarget = selectedClips.length === 1 ? (selectedClips[0].kind === 'video' ? selectedClips[0] : null)
    : clipsAt(clips, currentTime, 'video').filter(clip => !hiddenVideoTracks.includes(clip.track)).sort((a, b) => b.track - a.track)[0] ?? null
  // C: with no crop box yet, opens the crop tool; with one, crops just that clip to it.
  const cropClip = () => {
    if (!hasProject || !cropTarget) return
    if (!crop.enabled) { setIsPlaying(false); startCrop(); setTool('crop'); return }
    if (onCropClip(cropTarget.id)) { setTool(null); onSelect(cropTarget.id, 'replace') }
  }
  // Z: frame a zoom on the same clip C would crop. The playhead moves into it so its picture shows.
  const [zoomClipId, setZoomClipId] = useState<string | null>(null)
  const zoomClip = tool === 'zoom' ? clips.find(clip => clip.id === zoomClipId) ?? null : null
  const openZoom = (target: Clip | null = cropTarget) => {
    if (!hasProject || !target || target.kind !== 'video' || clipRotation(target)) return
    setIsPlaying(false)
    if (!isActive(target, currentTime)) setTime(target.timelineStart + Math.min(0.2, clipLength(target) / 2))
    onSelect(target.id, 'replace')
    setZoomClipId(target.id)
    setTool('zoom')
  }
  const setClipZoom = (patch: Partial<NonNullable<Clip['zoom']>> | null) => {
    if (!zoomClip) return
    const next = patch === null ? undefined : { x: 0, y: 0, size: 0.5, style: 'punch' as const, ...zoomClip.zoom, ...patch }
    onClipsChange(clips.map(clip => clip.id === zoomClip.id ? { ...clip, zoom: next } : clip))
  }
  const canSplit = clipsAt(clips, currentTime).some(clip => currentTime - clip.timelineStart >= 0.1 && clipEnd(clip) - currentTime >= 0.1)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (event.ctrlKey || event.metaKey || event.altKey || gestureRef.current) return
      const k = event.key
      if (k === ' ') { event.preventDefault(); togglePlayback() }
      else if (k.toLowerCase() === 'i' || k.toLowerCase() === 'o') { event.preventDefault(); markTrim(k.toLowerCase() === 'i' ? 'start' : 'end') }
      else if (k === '=' || k === '+') { event.preventDefault(); changeZoomRef.current(zoomRef.current * ZOOM_STEP) }
      else if (k === '-' || k === '_') { event.preventDefault(); changeZoomRef.current(zoomRef.current / ZOOM_STEP) }
      else if (k === '\\') { event.preventDefault(); fitTimelineRef.current() }
      else if (k === 'ArrowLeft' || k === 'ArrowRight') {
        if (!selectedIds.length) { event.preventDefault(); setTime(currentTime + (k === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 10 : 1) / fps); return }
        event.preventDefault(); nudge((k === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 10 : 1) / fps, 0)
      } else if ((k === 'ArrowUp' || k === 'ArrowDown') && selectedIds.length) { event.preventDefault(); nudge(0, k === 'ArrowUp' ? 1 : -1) }
      else if (k.toLowerCase() === 'c') { event.preventDefault(); cropClip() }
      else if (k.toLowerCase() === 'z') { event.preventDefault(); if (tool === 'zoom') setTool(null); else openZoom() }
      else if (k.toLowerCase() === 't' && hasProject) { event.preventDefault(); setIsPlaying(false); setTool(current => current === 'crop' ? null : current); onAddText(); focusText() }
      else if (k === 'Escape') { if (openMenu) setOpenMenu(null); else if (tool) setTool(null); else onClearSelection() }
      else if (k === 'Home') { event.preventDefault(); setTime(0) }
      else if (k === 'End') { event.preventDefault(); setTime(duration) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  useEffect(() => {
    if (!openMenu) return
    const close = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest('.timeline-popover')) setOpenMenu(null) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [openMenu])
  useEffect(() => {
    if (!levelMenu) return
    const close = (event: PointerEvent) => { if (!(event.target as HTMLElement).closest('.track-level-popover, .track-level')) setLevelMenu(null) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setLevelMenu(null) } }
    document.addEventListener('pointerdown', close)
    window.addEventListener('keydown', escape, true)
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('keydown', escape, true) }
  }, [levelMenu])
  // A track that empties loses its controls, so its popover closes too.
  useEffect(() => {
    if (levelMenu && !clips.some(clip => clip.kind === levelMenu.kind && clip.track === levelMenu.track)) setLevelMenu(null)
  }, [clips, levelMenu])

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const startY = event.clientY, startHeight = timelineHeight
    const move = (e: PointerEvent) => onTimelineHeightChange(clamp(startHeight - (e.clientY - startY), 140, 560))
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up) }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
  }

  // ---------- derived render data ----------
  const step = pixelsPerSecond > 0 ? rulerStep(pixelsPerSecond) : 1
  const ticks: number[] = []
  if (pixelsPerSecond > 0) {
    const first = Math.max(0, Math.floor((view.scrollLeft - view.width) / pixelsPerSecond / step))
    const last = Math.min(renderSpan, (view.scrollLeft + view.width * 2) / pixelsPerSecond)
    for (let i = first; i * step <= last + 1e-9 && ticks.length < 500; i++) ticks.push(Math.round(i * step * 1000) / 1000)
  }
  const playPct = clamp((currentTime / renderSpan) * 100, 0, 100)
  const cropBoxStyle = crop.enabled && displayBounds ? { left: displayBounds.left + crop.x / frameWidth * displayBounds.width, top: displayBounds.top + crop.y / frameHeight * displayBounds.height, width: crop.width / frameWidth * displayBounds.width, height: crop.height / frameHeight * displayBounds.height } : null
  const layers = displayBounds ? displayClips
    .filter(clip => clip.kind === 'video' && !hiddenVideoTracks.includes(clip.track) && currentTime >= clip.timelineStart - 1 && currentTime < clipEnd(clip) + 1)
    .sort((a, b) => a.track - b.track || a.timelineStart - b.timelineStart) : []
  const texts = displayBounds ? displayClips
    .filter(clip => clip.kind === 'text' && currentTime >= clip.timelineStart - 1e-6 && currentTime < clipEnd(clip) - 1e-6)
    .sort((a, b) => a.track - b.track || a.timelineStart - b.timelineStart) : []
  const menuClip = openMenu?.clip ?? (selectedClips.length === 1 ? selectedClips[0] : null)
  const toolbarDisabled = !hasProject
  const trimming = gestureDraft?.trimming ?? null
  const laneGhost = dropHint

  // Each track header's level button shows the track's gain in whole decibels and opens its slider.
  const levelButton = (kind: 'video' | 'audio', track: number, name: string, muted: boolean) => {
    const db = Math.max(MIN_VOLUME_DB, gainToDb(trackGain(kind, track, trackVolumes)))
    const open = levelMenu?.kind === kind && levelMenu.track === track
    return <button className={`track-level${Math.abs(db) >= 0.05 ? ' is-changed' : ''}${open ? ' is-open' : ''}${muted ? ' is-muted' : ''}`} aria-label={`Track ${name} volume`} aria-expanded={open}
      title={`Track volume ${formatDb(db, 1)} dB · click to change`}
      onClick={event => { const r = event.currentTarget.getBoundingClientRect(); setLevelMenu(open ? null : { kind, track, x: r.left, y: r.top - 6 }) }}>{formatDb(db, 0)}</button>
  }

  return (
    <div className="editor-grid" style={{ '--timeline-height': `${timelineHeight}px` } as React.CSSProperties}>
      <aside className="panel panel-media">{mediaPanel}</aside>

      <section className="panel panel-preview">
        <div ref={previewRef} className={`video-preview-frame${clips.length ? '' : ' is-empty'}`} onClick={() => { if (draggedLayer.current) { draggedLayer.current = false; return } if (hasProject) togglePlayback() }}>
          {displayBounds && <div className="frame-mask" style={{ left: displayBounds.left, top: displayBounds.top, width: displayBounds.width, height: displayBounds.height }} />}
          {displayBounds && <div className="frame-layers" style={{ left: displayBounds.left, top: displayBounds.top, width: displayBounds.width, height: displayBounds.height }}>
            {layers.map(clip => <VideoLayer key={clip.id} clip={clip} asset={assetFor(clip)} previewPath={previewPaths[assetFor(clip)?.metadata.filePath ?? '']} bounds={displayBounds} frameAspect={frameAspect}
              time={currentTime} playing={isPlaying} rate={playbackRate} muted={muteAudio || mutedVideoTracks.includes(clip.track)} gain={clipGain(clip, trackVolumes)} unzoomed={zoomClip?.id === clip.id} onPointerDown={event => startLayerDrag(event, clip, 'move')} onContextMenu={event => openClipMenu(event, clip)} />)}
          </div>}
          {displayBounds && texts.length > 0 && <TextOverlay clips={texts} bounds={displayBounds} selectedIds={selectedIds}
            onPointerDown={(event, clip) => startLayerDrag(event, clip, 'move')} onDoubleClick={clip => { onSelect(clip.id, 'replace'); focusText() }} onContextMenu={openClipMenu} />}
          {displayBounds && <LayerFrames clips={layers.filter(clip => isActive(clip, currentTime))} media={media} bounds={displayBounds} frameAspect={frameAspect} selectedIds={selectedIds}
            onResizeDown={(event, clip, handle) => startLayerDrag(event, clip, 'resize', handle)} onRotateDown={(event, clip) => startLayerDrag(event, clip, 'rotate')} />}
          {displayBounds && layerDraft && canvasGuides.x !== null && <div className="canvas-guide is-vertical" style={{ left: displayBounds.left + canvasGuides.x * displayBounds.width, top: displayBounds.top, height: displayBounds.height }} />}
          {displayBounds && layerDraft && canvasGuides.y !== null && <div className="canvas-guide is-horizontal" style={{ top: displayBounds.top + canvasGuides.y * displayBounds.height, left: displayBounds.left, width: displayBounds.width }} />}
          {trimming && <output className="trim-timecode">{trimming.startSeconds.toFixed(2)} – {trimming.endSeconds.toFixed(2)}</output>}
          {cropBoxStyle && (
            <div className={`crop-overlay-layer${tool === 'crop' ? '' : ' is-passive'}`}>
              <div className="crop-shade" style={{ clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${cropBoxStyle.left}px ${cropBoxStyle.top}px, ${cropBoxStyle.left}px ${cropBoxStyle.top + cropBoxStyle.height}px, ${cropBoxStyle.left + cropBoxStyle.width}px ${cropBoxStyle.top + cropBoxStyle.height}px, ${cropBoxStyle.left + cropBoxStyle.width}px ${cropBoxStyle.top}px, ${cropBoxStyle.left}px ${cropBoxStyle.top}px)` }} />
              <div className={`crop-box ${cropDragging ? 'is-dragging' : ''}`} onMouseDown={event => startCropDrag(event, 'move')} onClick={event => event.stopPropagation()} style={cropBoxStyle} title="Drag to move crop">
                <div className="crop-grid" />
                {cropBoxStyle.width > 110 && <span className="crop-label">{Math.round(crop.width)} × {Math.round(crop.height)}</span>}
                {CROP_CORNERS.map(corner => <div key={corner} className={`crop-handle crop-handle-${corner}`} onMouseDown={event => startCropDrag(event, corner)} title="Resize crop" />)}
              </div>
            </div>
          )}
          {displayBounds && zoomClip && isActive(zoomClip, currentTime) && (() => {
            const box = pictureBox(zoomClip, pictureAspect(zoomClip, assetFor(zoomClip), frameAspect), frameAspect)
            return <ZoomOverlay rect={{ left: displayBounds.left + box.x * displayBounds.width, top: displayBounds.top + box.y * displayBounds.height, width: box.width * displayBounds.width, height: box.height * displayBounds.height }}
              zoom={clipZoom(zoomClip)} onChange={box => setClipZoom(box)} />
          })()}
          {/* Shown whenever the timeline is empty, including after its last clip is removed, so there's always a way back in. */}
          {!clips.length && !cropBoxStyle && <div className="preview-empty" onClick={event => event.stopPropagation()}>
            <button className="btn-primary" onClick={onImport} aria-label="Import media"><Icon name="plus" size={14} /><span>Import media</span></button>
            <span className="preview-empty-hint">{media.length ? 'or drag something from Media, drop files, or paste a link' : 'or drop files, or paste a link'}</span>
          </div>}
          {hasProject && !isPlaying && duration > 0 && !trimming && !cropBoxStyle && tool !== 'zoom' && (
            <button className="preview-play" onClick={event => { event.stopPropagation(); togglePlayback() }} aria-label="Play preview" title={currentTime > 0 ? 'Resume' : 'Play'}><Icon name="play" size={22} /></button>
          )}
        </div>

        {hasProject && tool !== 'crop' && selectedText && <TextStrip clip={selectedText} onChange={replaceClip} />}
        {hasProject && tool === 'zoom' && <ZoomStrip zoom={zoomClip ? clipZoom(zoomClip) : null} onStyle={style => setClipZoom({ style })} onRemove={() => setClipZoom(null)} onDone={() => setTool(null)} />}
        {hasProject && tool === 'crop' && <CropStrip crop={crop} frameWidth={frameWidth} frameHeight={frameHeight} onChange={onCropChange} onCropClip={cropTarget ? cropClip : undefined} />}
        <div className="timeline-toolbar" ref={toolbarRef} role="toolbar" aria-label="Timeline editing">
          <button className="icon-button is-primary" onClick={togglePlayback} disabled={toolbarDisabled} aria-label={isPlaying ? 'Pause' : 'Play'} title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}><Icon name={isPlaying ? 'pause' : 'play'} size={15} /></button>
          <button className="icon-button" onClick={() => seekBy(-5)} disabled={toolbarDisabled} aria-label="Back five seconds" title="Back 5 seconds"><Icon name="skip-back" size={15} /></button>
          <button className="icon-button" onClick={() => seekBy(5)} disabled={toolbarDisabled} aria-label="Forward five seconds" title="Forward 5 seconds"><Icon name="skip-forward" size={15} /></button>
          <span className="timeline-time"><b>{formatDuration(currentTime)}</b><span className="timeline-time-total"> / {formatDuration(duration)}</span></span>
          <span className="timeline-divider" />
          <button className="icon-button" onClick={() => markTrim('start')} disabled={toolbarDisabled || !clipsAt(clips, currentTime, 'video').length} aria-label="Set in point" title="Set in point (I)"><Icon name="mark-in" size={15} /></button>
          <button className="icon-button" onClick={() => markTrim('end')} disabled={toolbarDisabled || !clipsAt(clips, currentTime, 'video').length} aria-label="Set out point" title="Set out point (O)"><Icon name="mark-out" size={15} /></button>
          <button className="icon-button" onClick={onSplit} disabled={!canSplit} aria-label="Split" title="Split at playhead (S)"><Icon name="scissors" size={15} /></button>
          <button className="icon-button" onClick={onRemoveSelected} disabled={!selectedIds.length} aria-label="Remove clip" title="Remove selected (Delete)"><Icon name="trash" size={15} /></button>
          <button className="icon-button" onClick={event => { const r = event.currentTarget.getBoundingClientRect(); setOpenMenu(openMenu ? null : { x: r.left, y: r.top - 6, up: true, clip: null }) }} disabled={!selectedIds.length} aria-label="Clip actions" title="More clip actions" aria-expanded={Boolean(openMenu)}>⋯</button>
          <span className="timeline-divider" />
          <button className={`tool-button${tool === 'crop' ? ' is-on' : ''}${crop.enabled ? ' has-crop' : ''}`} onClick={() => toggleTool('crop')} disabled={toolbarDisabled} aria-pressed={tool === 'crop'} title={crop.enabled ? `Crop: ${crop.width} × ${crop.height}` : 'Crop (C crops just one clip)'}><Icon name="crop" size={14} /><span>Crop</span></button>
          <button className={`tool-button${tool === 'zoom' ? ' is-on' : ''}`} onClick={() => tool === 'zoom' ? setTool(null) : openZoom()} disabled={toolbarDisabled || !cropTarget || Boolean(clipRotation(cropTarget))} aria-pressed={tool === 'zoom'} title="Zoom into part of a clip (Z)"><Icon name="zoom" size={14} /><span>Zoom</span></button>
          <button className="tool-button" onClick={() => { setIsPlaying(false); setTool(current => current === 'crop' ? null : current); onAddText(); focusText() }} disabled={toolbarDisabled} title="Add a text overlay at the playhead (T)"><Icon name="text" size={14} /><span>Text</span></button>
          <CanvasMenu project={project} media={media} disabled={toolbarDisabled} onChange={next => { setTool(current => current === 'crop' ? null : current); onProjectChange(next) }} />
          <span className="timeline-toolbar-spacer" />
          <button className="icon-button" onClick={onUndo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo edit">↶</button>
          <button className="icon-button" onClick={onRedo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo edit">↷</button>
          <span className="timeline-divider" />
          <select className={`speed-select${playbackRate !== 1 ? ' speed-select--active' : ''}`} value={playbackRate} onChange={e => onPlaybackRateChange(Number(e.target.value))} aria-label="Playback speed" title="Playback speed">
            {SPEED_OPTIONS.map(rate => <option key={rate} value={rate}>{rate}×</option>)}
          </select>
          <div className="timeline-zoom-controls">
            <button className="icon-button" onClick={() => changeZoom(zoom / ZOOM_STEP)} disabled={zoom <= MIN_ZOOM + 1e-6 || toolbarDisabled} aria-label="Zoom out" title="Zoom out (−)">−</button>
            <button className="timeline-zoom" onClick={fitTimeline} disabled={toolbarDisabled} title="Fit timeline (\) · Ctrl + wheel or pinch to zoom">{zoom < 1 ? zoom.toFixed(2) : zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×</button>
            <button className="icon-button" onClick={() => changeZoom(zoom * ZOOM_STEP)} disabled={zoom >= maxZoom(axisSpan) || toolbarDisabled} aria-label="Zoom in" title="Zoom in (=)">+</button>
          </div>
        </div>
      </section>

      <aside className="panel panel-inspector">{inspector}</aside>

      <section className="panel panel-timeline">
        <div className="timeline-resize" onPointerDown={startResize} title="Drag to resize the timeline" />
        <div className="timeline-shell">
          <div className="track-headers-clip">
            <div ref={headersRef} className="track-headers">
              <div className="track-header track-header-ruler" style={{ height: RULER_HEIGHT }} />
              {textTracks.length > 0 && <div className="track-headers-group">
                {textTracks.map(track => {
                  const used = clips.some(clip => clip.kind === 'text' && clip.track === track)
                  return <div key={`t${track}`} className={`track-header${used ? '' : ' is-empty'}`} style={{ height: rowHeight('text') + ROW_GAP }}><span>T{track + 1}</span></div>
                })}
              </div>}
              <div className="track-headers-group">
                {videoTracks.map(track => {
                  const used = clips.some(clip => clip.kind === 'video' && clip.track === track)
                  const hidden = hiddenVideoTracks.includes(track)
                  const silent = mutedVideoTracks.includes(track)
                  const name = `V${track + 1}`
                  return <div key={`v${track}`} className={`track-header${hidden ? ' is-disabled' : ''}${used ? '' : ' is-empty'}`} data-kind="video" data-track={track} style={{ height: rowHeight('video') + ROW_GAP }}>
                    <span className="track-header-name">{name}</span>
                    {used && <span className="track-header-controls">
                      <button className={`track-toggle${hidden ? ' is-off' : ''}`} onClick={() => onToggleVideoTrack(track)} aria-pressed={hidden} aria-label={`${hidden ? 'Show' : 'Hide'} track ${name}`} title={hidden ? 'Show track' : 'Hide track'}><Icon name={hidden ? 'eye-off' : 'eye'} size={12} /></button>
                      <button className={`track-toggle${silent ? ' is-off' : ''}`} onClick={() => onToggleVideoSound(track)} aria-pressed={silent} aria-label={`${silent ? 'Unmute' : 'Mute'} track ${name}`} title={silent ? 'Unmute track sound' : 'Mute track sound'}><Icon name={silent ? 'volume-off' : 'volume'} size={12} /></button>
                      {levelButton('video', track, name, silent)}
                    </span>}
                  </div>
                })}
              </div>
              <div className="track-headers-group">
                {audioTracks.map(track => {
                  const used = clips.some(clip => clip.kind === 'audio' && clip.track === track)
                  const muted = mutedAudioTracks.includes(track)
                  const name = `A${track + 1}`
                  return <div key={`a${track}`} className={`track-header${muted ? ' is-disabled' : ''}${used ? '' : ' is-empty'}`} data-kind="audio" data-track={track} style={{ height: rowHeight('audio') + ROW_GAP }}>
                    <span className="track-header-name">{name}</span>
                    {used && <span className="track-header-controls">
                      <button className={`track-toggle${muted ? ' is-off' : ''}`} onClick={() => onToggleAudioTrack(track)} aria-pressed={muted} aria-label={`${muted ? 'Unmute' : 'Mute'} track ${name}`} title={muted ? 'Unmute track' : 'Mute track'}><Icon name={muted ? 'volume-off' : 'volume'} size={12} /></button>
                      {levelButton('audio', track, name, muted)}
                    </span>}
                  </div>
                })}
              </div>
            </div>
          </div>
          <div ref={viewportRef} className="timeline-viewport"
            onPointerDown={startMarquee} onPointerMove={moveMarquee} onPointerUp={event => endMarquee(event)} onPointerCancel={event => endMarquee(event, true)}
            onDragOver={event => {
              if (!event.dataTransfer.types.includes(MEDIA_MIME) && !isOutsideDrag(event.dataTransfer.types)) return
              event.preventDefault()
              dragPointer.current = { x: event.clientX, y: event.clientY }
              const placement = placementAt(event.clientX, event.clientY)
              setDropHint({ ...placement, length: 0 })
            }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) finishDrop() }}
            onDrop={event => {
              event.preventDefault()
              const placement = placementAt(event.clientX, event.clientY)
              finishDrop()
              const ids = parseMediaIds(event.dataTransfer.getData(MEDIA_MIME))
              if (ids.length) { onInsertMedia(ids, placement); return }
              if (isOutsideDrag(event.dataTransfer.types)) {
                event.stopPropagation()
                onDropData(readDrop(event.dataTransfer, window.electronAPI.getPathForFile), placement)
              }
            }}>
            <div style={{ width: `calc(${zoom * 100 * renderSpan / axisSpan}% + ${zoom > 1 ? END_PAD : 0}px)` }}>
              <div ref={contentRef} className="timeline-content" data-span={renderSpan} style={{ width: `calc(100% - ${zoom > 1 ? END_PAD : 0}px)` }}>
                <div className="timeline-ruler" style={{ height: RULER_HEIGHT, '--minor': `${Math.max(4, step * pixelsPerSecond / 5)}px` } as React.CSSProperties}
                  onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={endScrub}>
                  {ticks.map(tick => <span key={tick} className="timeline-tick" style={{ left: `${tick / renderSpan * 100}%` }}>{formatRulerTime(tick, step)}</span>)}
                </div>
                {textTracks.length > 0 && <Tracks kind="text" tracks={textTracks} clips={displayClips.filter(clip => clip.kind === 'text')} media={media} span={renderSpan} selectedIds={selectedIds}
                  disabledTracks={[]} draggingIds={gestureDraft && !gestureDraft.trimming ? Object.keys(gestureDraft.clips) : []} dropHint={laneGhost}
                  time={currentTime} playing={isPlaying} rate={playbackRate} muteAll={muteAudio}
                  onClipPointerDown={onClipPointerDown} onClipDoubleClick={() => focusText()}
                  onClipContextMenu={(clip, x, y) => { if (!selectedIds.includes(clip.id)) onSelect(clip.id, 'replace'); setOpenMenu({ x, y, up: false, clip }) }} />}
                <Tracks kind="video" tracks={videoTracks} clips={displayClips.filter(clip => clip.kind === 'video')} media={media} span={renderSpan} selectedIds={selectedIds}
                  disabledTracks={hiddenVideoTracks} draggingIds={gestureDraft && !gestureDraft.trimming ? Object.keys(gestureDraft.clips) : []} dropHint={laneGhost}
                  time={currentTime} playing={isPlaying} rate={playbackRate} muteAll={muteAudio} trackVolumes={trackVolumes}
                  onClipPointerDown={onClipPointerDown} onClipContextMenu={(clip, x, y) => { if (!selectedIds.includes(clip.id)) onSelect(clip.id, 'replace'); setOpenMenu({ x, y, up: false, clip }) }} />
                <Tracks kind="audio" tracks={audioTracks} clips={displayClips.filter(clip => clip.kind === 'audio')} media={media} span={renderSpan} selectedIds={selectedIds}
                  disabledTracks={mutedAudioTracks} draggingIds={gestureDraft && !gestureDraft.trimming ? Object.keys(gestureDraft.clips) : []} dropHint={laneGhost}
                  time={currentTime} playing={isPlaying} rate={playbackRate} muteAll={muteAudio} trackVolumes={trackVolumes}
                  onClipPointerDown={onClipPointerDown} onClipContextMenu={(clip, x, y) => { if (!selectedIds.includes(clip.id)) onSelect(clip.id, 'replace'); setOpenMenu({ x, y, up: false, clip }) }} />
                {duration > 0 && <div className="timeline-end" style={{ left: `${duration / renderSpan * 100}%` }} title="End of export: the last clip" />}
                {gestureDraft?.snapped !== null && gestureDraft?.snapped !== undefined && <div className="timeline-snap" style={{ left: `${gestureDraft.snapped / renderSpan * 100}%` }} />}
                <div className="timeline-playhead" style={{ left: `${playPct}%` }} />
                {marquee?.active && <div className="timeline-marquee" style={{ left: Math.min(marquee.x, marquee.currentX), top: Math.min(marquee.y, marquee.currentY), width: Math.abs(marquee.currentX - marquee.x), height: Math.abs(marquee.currentY - marquee.y) }} />}
              </div>
            </div>
          </div>
        </div>
        {openMenu && <div className="timeline-popover timeline-actions" role="menu" style={{ left: openMenu.x, top: openMenu.y, transform: openMenu.up ? 'translateY(-100%)' : undefined }}>
          <button role="menuitem" onClick={() => { onDuplicate(); setOpenMenu(null) }}>Duplicate</button>
          {menuClip?.kind === 'text' && <button role="menuitem" onClick={() => { onSelect(menuClip.id, 'replace'); setOpenMenu(null); focusText() }}>Edit text</button>}
          {menuClip?.kind !== 'text' && <button role="menuitem" aria-label="Reset trim" disabled={!menuClip} onClick={() => { if (menuClip) replaceClip({ ...menuClip, startSeconds: 0, endSeconds: sourceLength(menuClip) }); setOpenMenu(null) }}>Reset trim</button>}
          {menuClip && menuClip.kind !== 'audio' && <>
            <span className="timeline-menu-divider" />
            <button role="menuitem" onClick={() => { onRestack('front'); setOpenMenu(null) }}>Bring to front<kbd>Ctrl+Shift+]</kbd></button>
            <button role="menuitem" onClick={() => { onRestack('forward'); setOpenMenu(null) }}>Bring forward<kbd>Ctrl+]</kbd></button>
            <button role="menuitem" onClick={() => { onRestack('backward'); setOpenMenu(null) }}>Send backward<kbd>Ctrl+[</kbd></button>
            <button role="menuitem" onClick={() => { onRestack('back'); setOpenMenu(null) }}>Send to back<kbd>Ctrl+Shift+[</kbd></button>
            <span className="timeline-menu-divider" />
          </>}
          {menuClip?.kind === 'video' && <>
            <button role="menuitem" onClick={() => { editSelected(clip => clip.kind === 'video' ? { ...clip, ...FILL_FRAME } : clip); setOpenMenu(null) }}>Fill frame</button>
            <button role="menuitem" onClick={() => { editSelected(clip => clip.kind === 'video' ? { ...clip, ...PIP_FRAME } : clip); setOpenMenu(null) }}>Picture-in-picture</button>
            <button role="menuitem" onClick={() => { editSelected(clip => clip.kind === 'video' ? turnClip(clip, 90) : clip); setOpenMenu(null) }}>Rotate right 90°</button>
            <button role="menuitem" onClick={() => { editSelected(clip => clip.kind === 'video' ? turnClip(clip, -90) : clip); setOpenMenu(null) }}>Rotate left 90°</button>
          </>}
          {menuClip?.kind === 'video' && <button role="menuitem" onClick={() => { setOpenMenu(null); openZoom(menuClip) }} disabled={Boolean(clipRotation(menuClip))}>{menuClip.zoom ? 'Edit zoom' : 'Zoom…'}<kbd>Z</kbd></button>}
          {menuClip?.zoom && <button role="menuitem" onClick={() => { editSelected(clip => ({ ...clip, zoom: undefined })); setOpenMenu(null) }}>Remove zoom</button>}
          {menuClip?.crop && <button role="menuitem" onClick={() => { editSelected(clip => ({ ...clip, crop: undefined })); setOpenMenu(null) }}>Remove crop</button>}
          {menuClip?.kind !== 'text' && <button role="menuitem" onClick={() => { editSelected(clip => clip.kind === 'text' ? clip : { ...clip, muted: !(menuClip?.muted ?? false) }); setOpenMenu(null) }}>{menuClip?.muted ? 'Unmute' : 'Mute'}</button>}
          <span className="timeline-menu-divider" />
          <button role="menuitem" onClick={() => { onRemoveSelected(); setOpenMenu(null) }}>Remove</button>
        </div>}
        {levelMenu && (() => {
          const { kind, track } = levelMenu
          const name = `${kind === 'video' ? 'V' : 'A'}${track + 1}`
          const muted = (kind === 'video' ? mutedVideoTracks : mutedAudioTracks).includes(track)
          const db = Math.max(MIN_VOLUME_DB, gainToDb(trackGain(kind, track, trackVolumes)))
          const setDb = (value: number) => {
            const next = Math.round(clamp(value, MIN_VOLUME_DB, MAX_VOLUME_DB) * 10) / 10
            onTrackVolumeChange(kind, track, Math.abs(next) < 0.05 ? 1 : dbToGain(next))
          }
          return <div className="timeline-popover track-level-popover" role="dialog" aria-label={`${name} track volume`} style={{ left: levelMenu.x, top: levelMenu.y, transform: 'translateY(-100%)' }}>
            <div className="track-level-title">{name} volume</div>
            <div className="track-level-row">
              <button className={`clip-mute${muted ? ' is-on' : ''}`} onClick={() => kind === 'video' ? onToggleVideoSound(track) : onToggleAudioTrack(track)} aria-pressed={muted} aria-label={muted ? `Unmute track ${name}` : `Mute track ${name}`} title={muted ? 'Unmute track' : 'Mute track'}>
                <Icon name={muted ? 'volume-off' : 'volume'} size={14} />
              </button>
              <input className="track-level-slider" type="range" min={MIN_VOLUME_DB} max={MAX_VOLUME_DB} step={0.5} value={db} disabled={muted} aria-label={`Track ${name} gain in decibels`}
                onChange={event => setDb(Number(event.target.value))} onDoubleClick={() => setDb(0)} />
              <button className="clip-volume-value track-level-value" onClick={() => setDb(0)} disabled={muted} title="Reset to 0 dB">{formatDb(db, 1)}</button>
            </div>
          </div>
        })()}
      </section>
    </div>
  )
}
