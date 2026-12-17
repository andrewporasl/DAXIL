import type { Clip, ExportOptions } from '../shared/types'
import { clipDuration, clipGain, clipHasSound, clipSpeed, MAX_CLIP_SPEED, MAX_VOLUME, MIN_CLIP_SPEED, timelineSpan } from '../shared/exportPlan.ts'
import { clipCrop, clipRotation, clipStretch, clipZoom, croppedAspect, isFullFrame, rotatedSize, zoomExpressions } from '../shared/transform.ts'

// atempo only takes 0.5–2 per stage, so bigger changes are chained. Pitch is kept.
export function atempoChain(speed: number): string {
  const stages: string[] = []
  let rest = speed
  while (rest > 2) { stages.push('atempo=2'); rest /= 2 }
  while (rest < 0.5) { stages.push('atempo=0.5'); rest /= 0.5 }
  if (Math.abs(rest - 1) > 1e-6) stages.push(`atempo=${Number(rest.toFixed(6))}`)
  return stages.join(',')
}

// Where clip media comes from. input() opens a fresh input already seeked to the clip's range
// and returns its index: each cut decodes only its own range, and only when the graph pulls it.
// Sharing one decoded stream across cuts made FFmpeg queue raw frames for every cut still
// waiting its turn, which ran a 27-cut 1080p export out of memory.
export interface GraphSources {
  duration(mediaId: string): number
  input(clip: Clip, stream: 'v' | 'a'): number
  // The picture's height over its width, to size a turned picture-in-picture. Defaults to the frame's.
  aspect?(mediaId: string): number
}

// Composite every video track over black and mix every sounding clip over silence.
// Lower tracks go first so a higher track always draws on top; on one track a later
// clip draws over an earlier one. Text clips arrive as full-frame PNG inputs and sit
// above all video. Returns the labels the crop/speed/encode stages use.
export function buildTimelineGraph(
  options: ExportOptions,
  sources: GraphSources,
  frameWidth: number,
  frameHeight: number,
  fps: number,
  primaryAudioCodec: string,
  wantVideo: boolean,
  wantAudio: boolean,
  textInputFor?: (clip: Clip, length: number) => number
): { filters: string[]; video: string; audio: string | null; duration: number } {
  const clips = options.clips ?? []
  const hidden = options.hiddenVideoTracks ?? []
  const duration = timelineSpan(clips, hidden)
  if (duration <= 0) throw new Error('Add at least one clip before exporting.')
  const filters: string[] = []
  const fix = (value: number) => value.toFixed(3)
  for (const gain of Object.values(options.trackVolumes ?? {})) {
    if (typeof gain !== 'number' || !Number.isFinite(gain) || gain < 0 || gain > MAX_VOLUME + 1e-6) throw new Error('A track has an invalid volume.')
  }
  for (const clip of clips) {
    if (clip.kind === 'text') {
      if (!(clip.endSeconds - clip.startSeconds >= 0.05) || !Number.isFinite(clip.timelineStart) || clip.timelineStart < 0) throw new Error('A text clip has an invalid length.')
      continue
    }
    const length = clip.endSeconds - clip.startSeconds
    if (!Number.isFinite(length) || length < 0.1 || clip.startSeconds < 0 || clip.endSeconds > sources.duration(clip.mediaId) + 0.01 || !Number.isFinite(clip.timelineStart) || clip.timelineStart < 0) {
      throw new Error('A clip has an invalid source range.')
    }
    if (clip.kind === 'video' && (!(clip.scale > 0 && clip.scale <= 1) || !(clip.opacity >= 0 && clip.opacity <= 1))) throw new Error('A video clip has an invalid size or opacity.')
    if (clip.rotation !== undefined && !Number.isFinite(clip.rotation)) throw new Error('A video clip has an invalid rotation.')
    if (clip.stretch !== undefined && !(Number.isFinite(clip.stretch) && clip.stretch > 0)) throw new Error('A video clip has an invalid shape.')
    if (clip.zoom !== undefined && !clipZoom(clip)) throw new Error('A video clip has an invalid zoom.')
    if (clip.crop !== undefined && !clipCrop(clip) && !(clip.crop.width > 0.9999 && clip.crop.height > 0.9999)) throw new Error('A video clip has an invalid crop.')
    if (!Number.isFinite(clip.volume) || clip.volume < 0 || clip.volume > MAX_VOLUME + 1e-6) throw new Error('A clip has an invalid volume.')
    if (clip.speed !== undefined && !(clip.speed >= MIN_CLIP_SPEED && clip.speed <= MAX_CLIP_SPEED)) throw new Error('A clip has an invalid speed.')
  }

  let video = 'vbase'
  if (wantVideo) {
    filters.push(`color=c=black:s=${frameWidth}x${frameHeight}:r=${fps}:d=${fix(duration)},format=yuv420p[vbase]`)
    const visible = clips
      .filter(clip => clip.kind === 'video' && !hidden.includes(clip.track))
      .sort((a, b) => a.track - b.track || a.timelineStart - b.timelineStart)
    visible.forEach((clip, index) => {
      const speed = clipSpeed(clip)
      const start = fix(clip.timelineStart)
      const end = fix(clip.timelineStart + clipDuration(clip))
      // A clip's own speed stretches or squeezes its timestamps; fps= then drops or repeats frames.
      const pts = speed === 1 ? `PTS-STARTPTS+${start}/TB` : `(PTS-STARTPTS)/${Number(speed.toFixed(6))}+${start}/TB`
      const full = isFullFrame(clip)
      const degrees = clipRotation(clip)
      const even = (value: number) => Math.max(2, Math.round(value / 2) * 2)
      const width = even(frameWidth * clip.scale)
      // A turned or stretched picture-in-picture is sized outright: a turned one needs its exact
      // height to find its centre, and a stretched one isn't its own shape.
      const stretch = clipStretch(clip)
      const height = even(width * croppedAspect(clip, sources.aspect?.(clip.mediaId) || frameHeight / frameWidth) * stretch)
      // A cropped clip keeps only its part of the source, which is then placed like a whole picture.
      const crop = clipCrop(clip)
      const cut = (value: number) => Number(value.toFixed(6))
      const cropFilter = crop ? `crop=w=trunc(iw*${cut(crop.width)}/2)*2:h=trunc(ih*${cut(crop.height)}/2)*2:x=trunc(iw*${cut(crop.x)}):y=trunc(ih*${cut(crop.y)}),` : ''
      // The letterbox is see-through, as in the preview, so lower tracks show beside a picture that
      // doesn't fill the frame. Alpha goes on first: padding a picture without it paints opaque black.
      const scale = full
        ? `format=yuva420p,scale=${frameWidth}:${frameHeight}:force_original_aspect_ratio=decrease,pad=${frameWidth}:${frameHeight}:(ow-iw)/2:(oh-ih)/2:color=black@0`
        : degrees || Math.abs(stretch - 1) >= 0.001 ? `scale=${width}:${height}` : `scale=${width}:-2`
      const alpha = clip.opacity < 1 ? `,colorchannelmixer=aa=${clip.opacity.toFixed(3)}` : ''
      // Turned about the picture's centre onto a see-through canvas: the whole frame for a full-frame
      // clip (the frame crops it, as in the preview), or just the space the turned picture covers.
      const turned = degrees ? (full ? { width: frameWidth, height: frameHeight } : (({ width: w, height: h }) => ({ width: even(Math.ceil(w)), height: even(Math.ceil(h)) }))(rotatedSize(width, height, degrees))) : null
      const rotate = turned ? `,rotate=a=${Number((degrees * Math.PI / 180).toFixed(9))}:ow=${turned.width}:oh=${turned.height}:c=black@0` : ''
      const zoom = clipZoom(clip)
      if (zoom) {
        // Zoomed: the picture is sized first (at twice its size, so zoompan's whole-pixel steps stay
        // smooth), zoomed on the source's own clock, then timed onto the timeline like any clip.
        // zoompan numbers its frames afresh, so it runs before setpts places them.
        const shape = croppedAspect(clip, sources.aspect?.(clip.mediaId) || frameHeight / frameWidth)
        const picture = !full ? { width, height } : shape > frameHeight / frameWidth ? { width: even(frameHeight / shape), height: frameHeight } : { width: frameWidth, height: even(frameWidth * shape) }
        const e = zoomExpressions(zoom, clipDuration(clip), speed, fps)
        const pad = full ? `,format=yuva420p,pad=${frameWidth}:${frameHeight}:(ow-iw)/2:(oh-ih)/2:color=black@0` : ''
        filters.push(`[${sources.input(clip, 'v')}:v]fps=${fps},${cropFilter}scale=${picture.width * 2}:${picture.height * 2},zoompan=z='${e.z}':x='${e.x}':y='${e.y}':d=1:s=${picture.width}x${picture.height}:fps=${fps},setpts=${pts},fps=${fps}${pad},setsar=1,format=yuva420p${alpha}${rotate}[c${index}]`)
      } else filters.push(`[${sources.input(clip, 'v')}:v]setpts=${pts},fps=${fps},${cropFilter}${scale},setsar=1,format=yuva420p${alpha}${rotate}[c${index}]`)
      const next = `v${index}`
      const x = turned && !full ? frameWidth * clip.x + width / 2 - turned.width / 2 : frameWidth * clip.x
      const y = turned && !full ? frameHeight * clip.y + height / 2 - turned.height / 2 : frameHeight * clip.y
      filters.push(`[${video}][c${index}]overlay=x=${Math.round(x)}:y=${Math.round(y)}:eof_action=pass:enable='between(t,${start},${end})'[${next}]`)
      video = next
    })
    const texts = clips.filter(clip => clip.kind === 'text').sort((a, b) => a.track - b.track || a.timelineStart - b.timelineStart)
    texts.forEach((clip, index) => {
      if (!textInputFor) throw new Error('Text could not be prepared for export.')
      const length = clip.endSeconds - clip.startSeconds
      const start = fix(clip.timelineStart)
      const end = fix(clip.timelineStart + length)
      filters.push(`[${textInputFor(clip, length)}:v]scale=${frameWidth}:${frameHeight},format=rgba,setpts=PTS-STARTPTS+${start}/TB[t${index}]`)
      const next = `vt${index}`
      filters.push(`[${video}][t${index}]overlay=x=0:y=0:eof_action=pass:enable='between(t,${start},${end})'[${next}]`)
      video = next
    })
  }

  let audio: string | null = null
  if (wantAudio) {
    const sounding = clips.filter(clip => clipHasSound(clip, options, primaryAudioCodec))
    const labels = ['[asilence]']
    filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${fix(duration)}[asilence]`)
    sounding.forEach((clip, index) => {
      const tempo = clipSpeed(clip) === 1 ? '' : `,${atempoChain(clipSpeed(clip))}`
      filters.push(`[${sources.input(clip, 'a')}:a]asetpts=PTS-STARTPTS${tempo},aresample=48000,aformat=channel_layouts=stereo,volume=${Number(clipGain(clip, options.trackVolumes).toFixed(6))},adelay=${Math.round(clip.timelineStart * 1000)}:all=1[a${index}]`)
      labels.push(`[a${index}]`)
    })
    filters.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:normalize=0,alimiter=limit=0.95:level=0:latency=1,atrim=duration=${fix(duration)}[acat]`)
    audio = 'acat'
  }
  return { filters, video, audio, duration }
}
