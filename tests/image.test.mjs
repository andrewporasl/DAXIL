// Still images (PNG, JPG, WebP, BMP) as timeline media, transparency included.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { clipFromAsset, DEFAULT_IMAGE_SECONDS, insertAssets, playbackTime, sourceDuration, TEXT_SOURCE_SECONDS } from '../renderer/src/lib/edit.ts'
import { MEDIA_EXTENSIONS } from '../renderer/src/lib/timeline.ts'
import { exportPlan } from '../shared/exportPlan.ts'

const clip = (over = {}) => ({ id: 'c', mediaId: 's', kind: 'video', track: 0, timelineStart: 0, startSeconds: 0, endSeconds: 2, x: 0, y: 0, scale: 1, opacity: 1, volume: 1, muted: false, ...over })
const base = { mode: 'video', inputPath: '', outputDir: '', outputFileName: 'o', trim: { enabled: false, startSeconds: 0, endSeconds: 0 }, crop: { enabled: false, x: 0, y: 0, width: 0, height: 0 }, compressionLevel: 'none', muteAudio: false, hasAudio: false }
const still = (over = {}) => ({ filePath: 'logo.png', fileName: 'logo.png', durationSeconds: 0, width: 100, height: 100, format: 'png', videoCodec: 'png', audioCodec: 'none', videoBitrate: 0, audioBitrate: 0, totalBitrate: 0, fileSizeBytes: 2_000_000, fps: 25, still: true, ...over })

async function tools() {
  const ffmpeg = (await import('ffmpeg-static')).default
  const ffprobe = (await import('ffprobe-static')).default.path
  const { runFFmpeg, buildClipFFmpegArgs } = await import('../main/ffmpeg.ts')
  const { readMetadata } = await import('../main/ffprobe.ts')
  const run = args => { const result = spawnSync(ffmpeg, ['-v', 'error', '-y', ...args], { maxBuffer: 64 * 1024 * 1024 }); assert.equal(result.status, 0, result.stderr.toString()); return result.stdout }
  return { ffmpeg, ffprobe, runFFmpeg, buildClipFFmpegArgs, readMetadata, run }
}

test('image files are importable media', () => {
  for (const file of ['a.png', 'B.PNG', 'c.jpg', 'd.jpeg', 'e.webp', 'f.bmp']) assert.ok(MEDIA_EXTENSIONS.test(file), file)
  assert.ok(!MEDIA_EXTENSIONS.test('notes.txt'))
})

test('a PNG or JPG reads as a still picture with no sound', async () => {
  const { ffprobe, readMetadata, run } = await tools()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil still '))
  try {
    const png = path.join(work, 'logo.png'), jpg = path.join(work, 'photo.jpg'), video = path.join(work, 'clip.mp4')
    run(['-f', 'lavfi', '-i', 'color=c=red:s=120x80', '-frames:v', '1', png])
    run(['-f', 'lavfi', '-i', 'color=c=red:s=64x48', '-frames:v', '1', jpg])
    run(['-f', 'lavfi', '-i', 'color=c=red:s=64x48:d=1', '-c:v', 'libx264', video])
    for (const [file, width, height] of [[png, 120, 80], [jpg, 64, 48]]) {
      const meta = await readMetadata(file, ffprobe)
      assert.equal(meta.still, true, `${path.basename(file)} is a still`)
      assert.deepEqual([meta.width, meta.height, meta.audioCodec], [width, height, 'none'])
    }
    assert.ok(!(await readMetadata(video, ffprobe)).still, 'a video is not a still')
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})

test('an image clip starts at five seconds and can be stretched without a source limit', () => {
  const asset = { id: 'logo', kind: 'video', metadata: still() }
  const placed = clipFromAsset(asset, 0, 3, 'x')
  assert.deepEqual([placed.kind, placed.timelineStart, placed.startSeconds, placed.endSeconds], ['video', 3, 0, DEFAULT_IMAGE_SECONDS])
  assert.equal(DEFAULT_IMAGE_SECONDS, 5)
  assert.equal(sourceDuration(placed, [asset]), TEXT_SOURCE_SECONDS)
  // Back to back with a video: the next asset starts where the image ends.
  const video = { id: 'v', kind: 'video', metadata: still({ still: false, durationSeconds: 4, filePath: 'v.mp4' }) }
  const { clips } = insertAssets([], [asset, video], { kind: 'video', track: 0, time: 0 }, (() => { let n = 0; return () => 'n' + ++n })())
  assert.deepEqual(clips.map(c => [c.timelineStart, c.endSeconds]), [[0, 5], [5, 4]])
})

test('an image clip is a looped input held for the clip length, not a seek into a file', async () => {
  const { buildClipFFmpegArgs } = await tools()
  const media = [{ id: 'logo', kind: 'video', metadata: still() }]
  const options = { ...base, inputPath: 'logo.png', media, clips: [clip({ mediaId: 'logo', endSeconds: 7 })], project: { width: 320, height: 180, fps: 30 } }
  const args = buildClipFFmpegArgs(options, 2_000_000, 0, 320, 180)
  const at = args.indexOf('logo.png')
  assert.deepEqual(args.slice(at - 7, at + 1), ['-loop', '1', '-framerate', '30', '-t', '7', '-i', 'logo.png'])
  assert.ok(!args.includes('-ss'), 'a picture has nothing to seek into')
})

test('compressing a timeline with an image does not treat the picture as a zero-length video', () => {
  const media = [{ id: 'logo', kind: 'video', metadata: still() }]
  const plan = exportPlan({ ...base, compressionLevel: '50', media, clips: [clip({ mediaId: 'logo', endSeconds: 5 })] }, still())
  assert.ok(Number.isFinite(plan.targetBytes) && plan.targetBytes < 5_000_000, `target ${plan.targetBytes} bytes for 5 s of one picture`)
})

test('real export: a transparent PNG shows the video beneath it, letterbox included', async () => {
  const { ffprobe, ffmpeg, runFFmpeg, readMetadata, run } = await tools()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil alpha '))
  try {
    const blue = path.join(work, 'blue.mp4'), logo = path.join(work, 'logo.png')
    run(['-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', blue])
    // A square PNG: an opaque red middle on a fully transparent surround.
    run(['-f', 'lavfi', '-i', "color=c=red:s=100x100,format=rgba,geq=r=255:g=0:b=0:a='if(between(X,25,74)*between(Y,25,74),255,0)'", '-frames:v', '1', logo])
    const logoMeta = await readMetadata(logo, ffprobe)
    const probe = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=pix_fmt', '-of', 'csv=p=0', logo], { encoding: 'utf8' })
    assert.equal(probe.stdout.trim(), 'rgba', 'the fixture really has an alpha channel')
    const media = [{ id: 'blue', kind: 'video', metadata: await readMetadata(blue, ffprobe) }, { id: 'logo', kind: 'video', metadata: logoMeta }]
    // Full frame on V2: the square picture letterboxes inside the 16:9 frame.
    const clips = [clip({ id: 'bg', mediaId: 'blue', endSeconds: 2 }), clip({ id: 'img', mediaId: 'logo', track: 1, endSeconds: 2 })]
    const outputPath = path.join(work, 'out.mp4')
    await runFFmpeg({ ...base, inputPath: blue, outputPath, media, clips, project: { width: 320, height: 180, fps: 30 } }, 1000, 2, 320, 180, ffmpeg, () => {})
    const frame = run(['-i', outputPath, '-vf', 'select=eq(n\\,15)', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    const pixel = (x, y) => { const i = (y * 320 + x) * 3; return { r: frame[i], g: frame[i + 1], b: frame[i + 2] } }
    const isBlue = p => p.b > 150 && p.r < 70, isRed = p => p.r > 150 && p.b < 70
    // 100 px → 180 px tall, centred: the picture spans x 70–250, its opaque middle x 115–205, y 45–135.
    assert.ok(isRed(pixel(160, 90)), `the opaque middle is red: ${JSON.stringify(pixel(160, 90))}`)
    assert.ok(isBlue(pixel(160, 15)), `the transparent part of the picture shows the video: ${JSON.stringify(pixel(160, 15))}`)
    assert.ok(isBlue(pixel(20, 90)), `the letterbox beside the picture shows the video: ${JSON.stringify(pixel(20, 90))}`)
    assert.ok(Math.abs((await readMetadata(outputPath, ffprobe)).durationSeconds - 2) < 0.1)
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})

// ---------- GIFs ----------
// Ten frames, 0.1 s each; frame n is grey level 20 + 20n, and the right half is transparent.
// A palette made from the frames keeps the greys exact (GIF's default palette would merge them).
const gifFrames = "color=c=black:s=64x48:r=10:d=1,format=rgba,geq=r='20+20*N':g='20+20*N':b='20+20*N':a='if(lt(X,32),255,0)',split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse=alpha_threshold=128"

test('an animated GIF reads as looping media with its real length; a one-frame GIF is a still', async () => {
  const { ffprobe, readMetadata, run } = await tools()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil gif '))
  try {
    const animated = path.join(work, 'dance.gif'), single = path.join(work, 'dot.gif')
    run(['-f', 'lavfi', '-i', gifFrames, '-loop', '0', animated])
    run(['-f', 'lavfi', '-i', 'color=c=red:s=8x8', '-frames:v', '1', single])
    const meta = await readMetadata(animated, ffprobe)
    assert.equal(meta.loops, true)
    assert.ok(!meta.still)
    assert.ok(Math.abs(meta.durationSeconds - 1) < 0.01, `ten 0.1 s frames last 1 s, got ${meta.durationSeconds}`)
    assert.deepEqual([meta.width, meta.height, meta.audioCodec], [64, 48, 'none'])
    const dot = await readMetadata(single, ffprobe)
    assert.equal(dot.still, true)
    assert.ok(!dot.loops)
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})

test('a GIF clip lands as one play and can be stretched past its end to replay', () => {
  const asset = { id: 'gif', kind: 'video', metadata: still({ still: false, loops: true, durationSeconds: 1.2, filePath: 'dance.gif', format: 'gif' }) }
  const placed = clipFromAsset(asset, 0, 0, 'x')
  assert.deepEqual([placed.startSeconds, placed.endSeconds], [0, 1.2])
  assert.equal(sourceDuration(placed, [asset]), TEXT_SOURCE_SECONDS)
  assert.ok(MEDIA_EXTENSIONS.test('dance.GIF'))
})

test('the preview plays a stretched GIF from the start again each time it runs out', () => {
  const asset = { id: 'gif', kind: 'video', metadata: still({ still: false, loops: true, durationSeconds: 1, filePath: 'dance.gif', format: 'gif' }) }
  const gif = clip({ mediaId: 'gif', timelineStart: 10, startSeconds: 0.3, endSeconds: 3.3 })
  const at = time => Number(playbackTime(gif, asset, time).toFixed(6))
  assert.deepEqual([10, 10.5, 10.7, 11.2, 12.69].map(at), [0.3, 0.8, 0, 0.5, 0.99])
  // At double speed the source runs twice as fast and still wraps.
  assert.equal(Number(playbackTime({ ...gif, speed: 2 }, asset, 10.5).toFixed(6)), 0.3)
  // Ordinary video is never wrapped.
  const video = { ...asset, metadata: { ...asset.metadata, loops: false, durationSeconds: 8 } }
  assert.equal(Number(playbackTime(gif, video, 12).toFixed(6)), 2.3)
})

test('a GIF clip loops its input, entering the loop where the clip starts', async () => {
  const { buildClipFFmpegArgs } = await tools()
  const media = [{ id: 'gif', kind: 'video', metadata: still({ still: false, loops: true, durationSeconds: 1, filePath: 'dance.gif', format: 'gif' }) }]
  // Starts 1.3 s into the GIF (its second play, 0.3 s in) and runs 2.2 s.
  const options = { ...base, inputPath: 'dance.gif', media, clips: [clip({ mediaId: 'gif', startSeconds: 1.3, endSeconds: 3.5 })], project: { width: 320, height: 180, fps: 30 } }
  const args = buildClipFFmpegArgs(options, 1000, 1, 320, 180)
  const at = args.indexOf('dance.gif')
  assert.deepEqual(args.slice(at - 8, at + 1), ['-stream_loop', '-1', '-ss', '0.3', '-t', '2.2', '-an', '-i', 'dance.gif'])
})

test('stills are read with the image reader, which can hold any picture, a one-frame GIF included', async () => {
  const { buildClipFFmpegArgs } = await tools()
  const media = [{ id: 'dot', kind: 'video', metadata: still({ filePath: 'dot.gif', format: 'gif', videoCodec: 'gif' }) }]
  const args = buildClipFFmpegArgs({ ...base, inputPath: 'dot.gif', media, clips: [clip({ mediaId: 'dot', endSeconds: 3 })], project: { width: 320, height: 180, fps: 30 } }, 1000, 0, 320, 180)
  const at = args.indexOf('dot.gif')
  // The image reader doesn't know .gif by name, so the GIF decoder is named too.
  assert.deepEqual(args.slice(at - 11, at + 1), ['-f', 'image2', '-c:v', 'gif', '-loop', '1', '-framerate', '30', '-t', '3', '-i', 'dot.gif'])
})

test('real export: a stretched GIF replays from its first frame and keeps its transparency', async () => {
  const { ffprobe, ffmpeg, runFFmpeg, readMetadata, run } = await tools()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil gif export '))
  try {
    const blue = path.join(work, 'blue.mp4'), gif = path.join(work, 'dance.gif'), dot = path.join(work, 'dot.gif')
    run(['-f', 'lavfi', '-i', 'color=c=blue:s=64x48:r=10:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', blue])
    run(['-f', 'lavfi', '-i', gifFrames, '-loop', '0', gif])
    run(['-f', 'lavfi', '-i', 'color=c=red:s=64x48', '-frames:v', '1', dot])
    const media = [{ id: 'blue', kind: 'video', metadata: await readMetadata(blue, ffprobe) }, { id: 'gif', kind: 'video', metadata: await readMetadata(gif, ffprobe) }, { id: 'dot', kind: 'video', metadata: await readMetadata(dot, ffprobe) }]
    // The GIF starts 0.3 s in and is stretched to 2.5 s: frames 3–9, then 0–9, then 0–7.
    const clips = [clip({ id: 'bg', mediaId: 'blue', endSeconds: 3 }), clip({ id: 'g', mediaId: 'gif', track: 1, startSeconds: 0.3, endSeconds: 2.8 }), clip({ id: 'd', mediaId: 'dot', track: 1, timelineStart: 2.5, endSeconds: 0.5 })]
    const outputPath = path.join(work, 'out.mp4')
    await runFFmpeg({ ...base, inputPath: blue, outputPath, media, clips, project: { width: 64, height: 48, fps: 10 } }, 1000, 3, 64, 48, ffmpeg, () => {})
    const frames = run(['-i', outputPath, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    const size = 64 * 48 * 3
    const pixel = (n, x, y) => { const i = n * size + (y * 64 + x) * 3; return [frames[i], frames[i + 1], frames[i + 2]] }
    // The GIF's own frames, as FFmpeg decodes them, are the reference; each must be told apart.
    const own = run(['-i', gif, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
    const gifGrey = n => own[n * size + (24 * 64 + 8) * 3]
    for (let n = 1; n < 10; n++) assert.ok(gifGrey(n) - gifGrey(n - 1) > 15, `fixture frames ${n - 1} and ${n} differ: ${gifGrey(n - 1)}, ${gifGrey(n)}`)
    const greys = []
    for (let n = 0; n < 25; n++) {
      const expected = gifGrey((n + 3) % 10)
      const [r, g, b] = pixel(n, 8, 24)
      greys.push(r)
      assert.ok(Math.abs(r - expected) < 12 && Math.abs(b - expected) < 12 && Math.abs(g - expected) < 12, `timeline frame ${n} shows GIF frame ${(n + 3) % 10} (grey ${expected}); got ${[r, g, b]} — greys so far ${greys}`)
      const right = pixel(n, 56, 24)
      assert.ok(right[2] > 150 && right[0] < 70, `the transparent half shows the video beneath on frame ${n}: ${right}`)
    }
    const [r, , b] = pixel(27, 32, 24)
    assert.ok(r > 150 && b < 70, `the one-frame GIF shows after the loop: ${[r, b]}`)
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})

test('real preview copy: a GIF becomes a WebM that keeps its transparency and length', async () => {
  const { ffmpeg, ffprobe, run } = await tools()
  const { makePreviewProxy } = await import('../main/previewProxy.ts')
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil gif proxy '))
  try {
    const gif = path.join(work, 'dance.gif')
    run(['-f', 'lavfi', '-i', gifFrames, '-loop', '0', gif])
    const proxy = await makePreviewProxy(gif, ffmpeg)
    assert.equal(path.extname(proxy), '.webm', 'Chromium plays transparent video only as WebM')
    const probe = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name:stream_tags=alpha_mode', '-of', 'json', proxy], { encoding: 'utf8' })
    const info = JSON.parse(probe.stdout)
    assert.equal(info.streams[0].codec_name, 'vp9')
    assert.equal(info.streams[0].tags?.alpha_mode, '1', 'the copy carries an alpha channel')
    assert.ok(Math.abs(Number(info.format.duration) - 1) < 0.05, `the copy lasts as long as the GIF: ${info.format.duration}`)
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})
