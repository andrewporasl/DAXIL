import { spawn } from 'child_process'
import * as path from 'path'
import * as fs from 'fs'
import type { VideoMetadata } from '../shared/types'

function evalFraction(frac: string): number {
  const parts = frac.split('/')
  if (parts.length === 2) {
    const num = parseFloat(parts[0])
    const den = parseFloat(parts[1])
    return den !== 0 ? num / den : 0
  }
  return parseFloat(frac) || 0
}

// Phones store portrait video as landscape frames plus a rotation flag. FFmpeg applies the flag when
// decoding, so report the size as displayed: swap width and height for ±90° rotations.
export function displaySize(stream: Record<string, unknown>): { width: number; height: number } {
  const width = (stream['width'] as number) || 0
  const height = (stream['height'] as number) || 0
  const tags = (stream['tags'] as Record<string, string> | undefined) ?? {}
  const sideData = (stream['side_data_list'] as Array<Record<string, unknown>> | undefined) ?? []
  const matrix = sideData.find(item => typeof item['rotation'] === 'number')
  const rotation = Number(matrix?.['rotation'] ?? tags['rotate'] ?? 0)
  return Math.abs(Math.round(rotation / 90)) % 2 === 1 ? { width: height, height: width } : { width, height }
}

// GIFs carry no duration in their header, so count the frames and add up their delays, timed the
// way FFmpeg's GIF reader plays them.
function gifTiming(filePath: string, ffprobePath: string): Promise<{ frames: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffprobePath, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', filePath])
    let stdout = ''
    proc.stdout.on('data', (d: Buffer) => { stdout += d.toString() })
    proc.on('error', reject)
    proc.on('close', (code) => {
      if (code !== 0) { reject(new Error(`ffprobe could not read the GIF's frames (exit ${code})`)); return }
      const packets = stdout.split(/\r?\n/).filter(line => line.trim()).map(line => line.split(',').map(Number)).filter(([pts]) => Number.isFinite(pts))
      resolve({ frames: packets.length, duration: packets.reduce((end, [pts, length]) => Math.max(end, pts + (Number.isFinite(length) ? length : 0)), 0) })
    })
  })
}

export function readMetadata(filePath: string, ffprobePath = 'ffprobe'): Promise<VideoMetadata> {
  return new Promise((resolve, reject) => {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_streams',
      '-show_format',
      filePath
    ]

    const proc = spawn(ffprobePath, args)
    let stdout = ''
    let stderr = ''

    proc.stdout.on('data', (d: Buffer) => { stdout += d.toString() })
    proc.stderr.on('data', (d: Buffer) => { stderr += d.toString() })

    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffprobe failed (exit ${code}): ${stderr}`))
        return
      }

      try {
        const parsed = JSON.parse(stdout)
        const streams: Record<string, unknown>[] = parsed.streams || []
        const format: Record<string, unknown> = parsed.format || {}

        const videoStream = streams.find((s) => s['codec_type'] === 'video') || {}
        const audioStream = streams.find((s) => s['codec_type'] === 'audio') || {}

        // Single pictures come through FFmpeg's image readers (png_pipe, jpeg_pipe, ...).
        const still = /(^|,)(image2|\w+_pipe)(,|$)/.test((format['format_name'] as string) || '') && streams.filter((s) => s['codec_type'] === 'video').length === 1
        const durationSeconds = still ? 0 : parseFloat((format['duration'] as string) || '0') || 0
        const totalBitrate = parseInt((format['bit_rate'] as string) || '0', 10)
        const fileSizeBytes = parseInt((format['size'] as string) || '0', 10)

        const videoBitrate = parseInt((videoStream['bit_rate'] as string) || '0', 10)
        const audioBitrate = parseInt((audioStream['bit_rate'] as string) || '0', 10)

        const fpsRaw = (videoStream['r_frame_rate'] as string) || '0/1'
        const fps = Math.round(evalFraction(fpsRaw) * 100) / 100

        const formatNames: string = (format['format_name'] as string) || ''
        const ext = path.extname(filePath).replace('.', '').toLowerCase()
        const fmt = ext || formatNames.split(',')[0] || 'unknown'

        const meta: VideoMetadata = {
          filePath,
          fileName: path.basename(filePath),
          durationSeconds,
          ...displaySize(videoStream),
          format: fmt,
          videoCodec: (videoStream['codec_name'] as string) || 'unknown',
          audioCodec: (audioStream['codec_name'] as string) || 'none',
          videoBitrate,
          audioBitrate,
          totalBitrate,
          fileSizeBytes: fileSizeBytes || fs.statSync(filePath).size,
          fps,
          ...(still ? { still: true } : {})
        }

        if (!formatNames.split(',').includes('gif')) { resolve(meta); return }
        // One frame is a picture; more is an animation that loops.
        gifTiming(filePath, ffprobePath).then(({ frames, duration }) => resolve(frames > 1 && duration > 0
          ? { ...meta, durationSeconds: duration, loops: true }
          : { ...meta, durationSeconds: 0, still: true }), reject)
      } catch (e) {
        reject(new Error(`ffprobe JSON parse error: ${e}`))
      }
    })

    proc.on('error', (err) => {
      reject(new Error(`Failed to spawn ffprobe: ${err.message}. Check your DAXIL settings if you need to override the bundled binary path.`))
    })
  })
}
