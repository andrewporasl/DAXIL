// Real FFmpeg exports that check the promises the app makes about memory, size and preview.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { sliceTimeline } from '../shared/exportPlan.ts'

const clip = (over = {}) => ({ id: 'c', mediaId: 's', kind: 'video', track: 0, timelineStart: 0, startSeconds: 0, endSeconds: 2, x: 0, y: 0, scale: 1, opacity: 1, volume: 1, muted: false, ...over })
const base = { mode: 'video', outputDir: '', outputFileName: 'o', trim: { enabled: false, startSeconds: 0, endSeconds: 0 }, crop: { enabled: false, x: 0, y: 0, width: 0, height: 0 }, compressionLevel: 'none', muteAudio: false, hasAudio: true }

async function tools() {
  const ffmpeg = (await import('ffmpeg-static')).default
  const ffprobe = (await import('ffprobe-static')).default.path
  const { runFFmpeg, buildClipFFmpegArgs } = await import('../main/ffmpeg.ts')
  const { readMetadata } = await import('../main/ffprobe.ts')
  const run = args => { const result = spawnSync(ffmpeg, ['-v', 'error', '-y', ...args], { maxBuffer: 256 * 1024 * 1024 }); assert.equal(result.status, 0, result.stderr.toString()); return result.stdout }
  return { ffmpeg, ffprobe, runFFmpeg, buildClipFFmpegArgs, readMetadata, run }
}

test('real export: 27 reordered 1080p60 cuts of one file peak under 6 GB of memory', async t => {
  // One-second cuts in reverse source order: the worst case for a decoder shared between cuts,
  // which held every waiting cut's raw frames and peaked at 18 GB on exactly this timeline.
  const { ffmpeg, ffprobe, buildClipFFmpegArgs, readMetadata, run } = await tools()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil memory '))
  try {
    const source = path.join(work, 'long 1080p60.mp4')
    run(['-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=60:d=60', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=60', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '120', '-c:a', 'aac', '-shortest', source])
    const metadata = await readMetadata(source, ffprobe)
    const clips = Array.from({ length: 27 }, (_, i) => clip({ id: 'c' + i, timelineStart: i, startSeconds: 58 - i * 2, endSeconds: 59 - i * 2 }))
    const options = { ...base, inputPath: source, outputPath: path.join(work, 'out.mp4'), media: [{ id: 's', kind: 'video', metadata }], clips, project: { width: 1920, height: 1080, fps: 60 } }
    const args = buildClipFFmpegArgs(options, metadata.fileSizeBytes, metadata.durationSeconds, 1920, 1080)
    const result = spawnSync(ffmpeg, ['-benchmark', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    assert.equal(result.status, 0, result.stderr.slice(-2000))
    // Older FFmpeg builds print kB, newer ones KiB.
    const reported = Number(/maxrss=(\d+)\s*(?:kB|KiB)/.exec(result.stderr)?.[1])
    assert.ok(reported > 0, 'FFmpeg reports its peak memory')
    // FFmpeg multiplies getrusage's ru_maxrss by 1024; macOS already reports it in bytes.
    const peakGB = (process.platform === 'darwin' ? reported / 1024 : reported) / 1024 / 1024
    t.diagnostic(`peak FFmpeg memory: ${peakGB.toFixed(2)} GB`)
    // The shared decoder this guards against peaked at 18 GB here. With a decoder per cut the peak is
    // about 1.5 GB on Windows and 3.7 GB on GitHub's Linux runners (more threads per decoder there).
    assert.ok(peakGB < 6, `peak FFmpeg memory ${peakGB.toFixed(2)} GB`)
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})

test('real export: a compression preset never exceeds its promised share of the source', async t => {
  // "Half size" promises at most half the source's bytes, so the limit is source bytes × (1 − reduction).
  // Fine noise is the hard case: the encoder cannot cheaply drop detail to stay on budget.
  const { ffprobe, ffmpeg, runFFmpeg, readMetadata, run } = await tools()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil size '))
  try {
    const sources = { detailed: 'testsrc2=s=1920x1080:r=30:d=5,noise=alls=12:allf=t', plain: 'testsrc2=s=1920x1080:r=30:d=5' }
    const misses = []
    for (const [name, picture] of Object.entries(sources)) {
      const source = path.join(work, `${name}.mp4`)
      run(['-f', 'lavfi', '-i', picture, '-f', 'lavfi', '-i', 'sine=frequency=500:duration=5', '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', '12M', '-c:a', 'aac', '-b:a', '192k', '-shortest', source])
      const metadata = await readMetadata(source, ffprobe)
      for (const [level, share] of [['25', 0.75], ['50', 0.5], ['75', 0.25], ['90', 0.1]]) {
        const outputPath = path.join(work, `${name} ${level}.mp4`)
        const options = { ...base, inputPath: source, outputPath, compressionLevel: level, media: [{ id: 's', kind: 'video', metadata }], clips: [clip({ endSeconds: metadata.durationSeconds })], project: { width: 1920, height: 1080, fps: 30 } }
        await runFFmpeg(options, metadata.fileSizeBytes, metadata.durationSeconds, 1920, 1080, ffmpeg, () => {})
        const limit = metadata.fileSizeBytes * share
        const over = (fs.statSync(outputPath).size / limit - 1) * 100
        t.diagnostic(`${name} 1080p, −${level}%: ${over >= 0 ? '+' : ''}${over.toFixed(2)}% against its limit`)
        if (over > 0) misses.push(`${name} −${level}%: ${over.toFixed(1)}% over`)
      }
    }
    assert.deepEqual(misses, [], 'every preset fits under its limit')
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})

test('real preview: the 5-second preview shows the same frames as the export at that time', async () => {
  // The app renders a preview by slicing the timeline and exporting the slice (ffmpeg:video-preview).
  // Each preview frame must match the export's frame at the same timeline time.
  const { ffprobe, ffmpeg, runFFmpeg, readMetadata, run } = await tools()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil preview match '))
  try {
    const moving = path.join(work, 'moving.mp4'), pip = path.join(work, 'pip.mp4')
    // The hue turns 12° every frame, so every pixel changes from one frame to the next.
    run(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=6,hue=h=360*t', '-c:v', 'libx264', '-crf', '10', moving])
    run(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30', '-t', '6', '-c:v', 'libx264', '-crf', '10', pip])
    const media = [{ id: 's', kind: 'video', metadata: await readMetadata(moving, ffprobe) }, { id: 'p', kind: 'video', metadata: await readMetadata(pip, ffprobe) }]
    const clips = [
      clip({ id: 'main', endSeconds: 5 }),                                                                                 // 0–5 s
      clip({ id: 'pip', mediaId: 'p', track: 1, timelineStart: 1, startSeconds: 2, endSeconds: 5, scale: 0.5, x: 0.5, y: 0.5 }) // 1–4 s, bottom right
    ]
    const options = { ...base, hasAudio: false, inputPath: moving, media, project: { width: 320, height: 180, fps: 30 } }
    const exported = path.join(work, 'export.mp4'), preview = path.join(work, 'preview.mp4')
    await runFFmpeg({ ...options, outputPath: exported, clips }, 1000, 5, 320, 180, ffmpeg, () => {})
    await runFFmpeg({ ...options, outputPath: preview, clips: sliceTimeline(clips, 1.5, 2) }, 1000, 5, 320, 180, ffmpeg, () => {})
    const frame = (file, n) => run(['-i', file, '-vf', `select=eq(n\\,${n})`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    const difference = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]); return sum / a.length }
    // 1.5 s into the timeline at 30 fps is export frame 45.
    for (const n of [0, 20, 45, 59]) {
      const sameTime = difference(frame(preview, n), frame(exported, 45 + n))
      const nextFrame = difference(frame(exported, 45 + n), frame(exported, 46 + n))
      assert.ok(nextFrame > 3, `the fixture moves enough to tell frames apart (${nextFrame.toFixed(2)})`)
      // Both are lossy encodes, so "same frame" means far closer than the neighbouring frame is.
      assert.ok(sameTime < nextFrame / 3, `preview frame ${n} matches export frame ${45 + n}: mean difference ${sameTime.toFixed(2)}, neighbouring frames differ by ${nextFrame.toFixed(2)}`)
    }
    assert.ok(Math.abs((await readMetadata(preview, ffprobe)).durationSeconds - 2) < 0.1, 'the preview is exactly the requested window')
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})
