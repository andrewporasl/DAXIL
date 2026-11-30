import { spawn } from 'child_process'
import * as fs from 'fs'
import * as path from 'path'
import { RUN_DIR, removePath } from './sessionTemp.ts'

// Some sources play fine in FFmpeg but not in Chromium's <video>: iPhone HEVC/HDR files (their edit
// lists trip Chromium's demuxer), ProRes, Motion JPEG… For those the preview uses a light H.264 copy.
// Export always reads the original. Copies live in this run's temp folder and are removed on quit.
const runDir = path.join(RUN_DIR, 'proxies')
const jobs = new Map<string, Promise<string>>()

const isGif = (file: string) => path.extname(file).toLowerCase() === '.gif'

// Chromium's <video> can't play GIFs, and an H.264 copy would lose their transparency; VP9 in WebM keeps it.
function gifProxyArgs(input: string, output: string): string[] {
  return [
    '-y', '-i', input, '-map', '0:v:0', '-an',
    '-vf', "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)',format=yuva420p",
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '0', '-crf', '32', '-deadline', 'realtime', '-cpu-used', '8', '-g', '15',
    output
  ]
}

export function proxyArgs(input: string, output: string): string[] {
  if (isGif(input)) return gifProxyArgs(input, output)
  return [
    '-y', '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn',
    // 720 px on the short side is plenty for the preview pane; frequent keyframes keep scrubbing snappy.
    '-vf', "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)',format=yuv420p",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-g', '15',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
    '-movflags', '+faststart',
    output
  ]
}

export function makePreviewProxy(input: string, ffmpegPath: string): Promise<string> {
  const stat = fs.statSync(input)
  const key = `${path.normalize(input)}|${stat.size}|${stat.mtimeMs}`
  const existing = jobs.get(key)
  if (existing) return existing
  fs.mkdirSync(runDir, { recursive: true })
  const output = path.join(runDir, `proxy-${jobs.size + 1}${isGif(input) ? '.webm' : '.mp4'}`)
  const job = new Promise<string>((resolve, reject) => {
    const proc = spawn(ffmpegPath, proxyArgs(input, output), { windowsHide: true })
    let stderr = ''
    proc.stderr.on('data', data => { stderr = (stderr + String(data)).slice(-4000) })
    proc.on('error', error => reject(error))
    proc.on('close', code => code === 0 && fs.existsSync(output) ? resolve(output) : reject(new Error(`Could not make a preview copy: ${stderr.trim().split('\n').pop() ?? code}`)))
  })
  job.catch(() => jobs.delete(key))
  jobs.set(key, job)
  return job
}

export function discardProxies(): void {
  jobs.clear()
  removePath(runDir)
}
