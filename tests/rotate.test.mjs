// Rotating video, picture and GIF clips: the shared maths, the export graph and real exports.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { buildTimelineGraph } from '../main/ffmpegGraph.ts'
import { clipRotation, normalizeDegrees, pictureBox, rotatedSize } from '../shared/transform.ts'
import { snapRotation, turnClip } from '../renderer/src/lib/edit.ts'

const clip = (over = {}) => ({ id: 'c', mediaId: 's', kind: 'video', track: 0, timelineStart: 0, startSeconds: 0, endSeconds: 2, x: 0, y: 0, scale: 1, opacity: 1, volume: 1, muted: false, ...over })
const base = { mode: 'video', inputPath: '', outputDir: '', outputFileName: 'o', trim: { enabled: false, startSeconds: 0, endSeconds: 0 }, crop: { enabled: false, x: 0, y: 0, width: 0, height: 0 }, compressionLevel: 'none', muteAudio: false, hasAudio: false }
const sources = { duration: () => 10, input: () => 0, aspect: () => 0.5 }

test('angles are kept between -180 and 180 degrees, clockwise positive', () => {
  assert.equal(normalizeDegrees(0), 0)
  assert.equal(normalizeDegrees(90), 90)
  assert.equal(normalizeDegrees(270), -90)
  assert.equal(normalizeDegrees(-270), 90)
  assert.equal(normalizeDegrees(180), 180)
  assert.equal(normalizeDegrees(-180), 180)
  assert.equal(normalizeDegrees(725), 5)
  assert.equal(clipRotation(clip()), 0, 'a clip saved before rotation existed is upright')
  assert.equal(clipRotation(clip({ rotation: NaN })), 0)
  assert.equal(clipRotation(clip({ rotation: 450 })), 90)
})

test('a rotated box is measured by the space it covers', () => {
  assert.deepEqual(rotatedSize(80, 40, 0), { width: 80, height: 40 })
  const quarter = rotatedSize(80, 40, 90)
  assert.ok(Math.abs(quarter.width - 40) < 1e-9 && Math.abs(quarter.height - 80) < 1e-9)
  const diagonal = rotatedSize(10, 10, 45)
  assert.ok(Math.abs(diagonal.width - 10 * Math.SQRT2) < 1e-5)
})

test('the picture box is where the picture really sits, letterboxed for a full-frame clip', () => {
  // A square picture full frame in 16:9: centred, as tall as the frame.
  const square = pictureBox(clip(), 1, 9 / 16)
  assert.ok(Math.abs(square.width - 9 / 16) < 1e-9 && Math.abs(square.height - 1) < 1e-9)
  assert.ok(Math.abs(square.x - (1 - 9 / 16) / 2) < 1e-9 && square.y === 0)
  // Picture-in-picture: its own corner and size, height from the picture's shape.
  const pip = pictureBox(clip({ x: 0.1, y: 0.2, scale: 0.4 }), 0.5, 0.5)
  assert.deepEqual(pip, { x: 0.1, y: 0.2, width: 0.4, height: 0.4 })
})

test('turning a clip by quarter turns wraps around', () => {
  assert.equal(turnClip(clip(), 90).rotation, 90)
  assert.equal(turnClip(clip({ rotation: 90 }), -90).rotation, 0)
  assert.equal(turnClip(clip({ rotation: 180 }), 90).rotation, -90)
  assert.equal(turnClip(clip({ rotation: -90 }), -90).rotation, 180)
})

test('dragging the rotate handle snaps to upright and quarter turns unless Alt is held', () => {
  assert.equal(snapRotation(3, {}), 0)
  assert.equal(snapRotation(-87, {}), -90)
  assert.equal(snapRotation(178, {}), 180)
  assert.equal(snapRotation(30, {}), 30)
  assert.equal(snapRotation(3, { free: true }), 3)
  assert.equal(snapRotation(22, { steps: true }), 15, 'Shift turns in 15 degree steps')
  assert.equal(snapRotation(23, { steps: true }), 30)
  assert.equal(snapRotation(12.345, {}), 12.3, 'kept to a tenth of a degree')
})

test('export graph: an upright clip is unchanged and a rotated one turns about its centre', () => {
  const upright = buildTimelineGraph({ ...base, clips: [clip({ x: 0.25, y: 0.25, scale: 0.25 })] }, sources, 320, 180, 30, 'aac', true, false)
  assert.ok(!upright.filters.some(filter => filter.includes('rotate=')), 'no rotate filter for an upright clip')
  assert.ok(upright.filters.some(filter => filter.includes('scale=80:-2')))

  // 80×40 box at (80, 45): centre (120, 65). Turned 90° it covers 40×80, so it sits at (100, 25).
  const turned = buildTimelineGraph({ ...base, clips: [clip({ x: 0.25, y: 0.25, scale: 0.25, rotation: 90 })] }, sources, 320, 180, 30, 'aac', true, false)
  const layer = turned.filters.find(filter => filter.includes('rotate='))
  assert.ok(layer, turned.filters.join('\n'))
  assert.match(layer, /scale=80:40,/)
  assert.match(layer, /rotate=a=1\.5707963\d*:ow=40:oh=80:c=black@0/)
  assert.ok(turned.filters.some(filter => filter.includes('overlay=x=100:y=25:')), turned.filters.join('\n'))

  // Full frame: the whole frame turns about its centre and stays frame-sized.
  const full = buildTimelineGraph({ ...base, clips: [clip({ rotation: -30 })] }, sources, 320, 180, 30, 'aac', true, false)
  assert.ok(full.filters.some(filter => /pad=320:180.*rotate=a=-0\.5235987\d*:ow=320:oh=180:c=black@0/.test(filter)), full.filters.join('\n'))
  assert.ok(full.filters.some(filter => filter.includes('overlay=x=0:y=0:')))

  assert.throws(() => buildTimelineGraph({ ...base, clips: [clip({ rotation: Infinity })] }, sources, 320, 180, 30, 'aac', true, false), /invalid rotation/)
})

async function tools() {
  const ffmpeg = (await import('ffmpeg-static')).default
  const ffprobe = (await import('ffprobe-static')).default.path
  const { runFFmpeg } = await import('../main/ffmpeg.ts')
  const { readMetadata } = await import('../main/ffprobe.ts')
  const run = args => { const result = spawnSync(ffmpeg, ['-v', 'error', '-y', ...args], { maxBuffer: 64 * 1024 * 1024 }); assert.equal(result.status, 0, result.stderr.toString()); return result.stdout }
  return { ffmpeg, ffprobe, runFFmpeg, readMetadata, run }
}

test('real export: a rotated picture, a rotated video and the see-through corners around them', async () => {
  const { ffprobe, ffmpeg, runFFmpeg, readMetadata, run } = await tools()
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil rotate '))
  try {
    const blue = path.join(work, 'blue.mp4'), red = path.join(work, 'red.png'), green = path.join(work, 'green.mp4')
    run(['-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', blue])
    // A 2:1 picture with a transparent right quarter, so its alpha has to survive the turn.
    run(['-f', 'lavfi', '-i', "color=c=red:s=100x50,format=rgba,geq=r=255:g=0:b=0:a='if(lt(X,75),255,0)'", '-frames:v', '1', red])
    run(['-f', 'lavfi', '-i', 'color=c=0x00ff00:s=160x90:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', green])
    const media = [
      { id: 'blue', kind: 'video', metadata: await readMetadata(blue, ffprobe) },
      { id: 'red', kind: 'video', metadata: await readMetadata(red, ffprobe) },
      { id: 'green', kind: 'video', metadata: await readMetadata(green, ffprobe) }
    ]
    const project = { width: 320, height: 180, fps: 30 }
    const frameOf = async (clips, name) => {
      const outputPath = path.join(work, name)
      await runFFmpeg({ ...base, inputPath: blue, outputPath, media, clips, project }, 1000, 2, 320, 180, ffmpeg, () => {})
      const frame = run(['-i', outputPath, '-vf', 'select=eq(n\\,15)', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
      return (x, y) => { const i = (y * 320 + x) * 3; return { r: frame[i], g: frame[i + 1], b: frame[i + 2] } }
    }
    const isBlue = p => p.b > 150 && p.r < 70 && p.g < 70, isRed = p => p.r > 150 && p.b < 70 && p.g < 70, isGreen = p => p.g > 150 && p.r < 70 && p.b < 70

    // Picture-in-picture, 80×40 at (80, 45), turned a quarter clockwise about (120, 65): it now
    // stands 40 wide and 80 tall, x 100–140, y 25–105. Its transparent right quarter ends up at the bottom.
    const pixel = await frameOf([clip({ id: 'bg', mediaId: 'blue' }), clip({ id: 'img', mediaId: 'red', track: 1, x: 0.25, y: 0.25, scale: 0.25, rotation: 90 })], 'pip.mp4')
    assert.ok(isRed(pixel(120, 35)), `turned upright, the picture reaches above its old top edge: ${JSON.stringify(pixel(120, 35))}`)
    assert.ok(isBlue(pixel(90, 65)), `where the upright picture was, beside the turned one, is the video: ${JSON.stringify(pixel(90, 65))}`)
    assert.ok(isBlue(pixel(120, 100)), `the transparent quarter turned to the bottom and shows the video: ${JSON.stringify(pixel(120, 100))}`)
    assert.ok(isRed(pixel(120, 80)), `just above it the picture is opaque: ${JSON.stringify(pixel(120, 80))}`)

    // A full-frame video turned a quarter: 320×180 stands 180 wide, cropped by the frame top and bottom.
    const full = await frameOf([clip({ id: 'bg', mediaId: 'blue' }), clip({ id: 'g', mediaId: 'green', track: 1, rotation: 90 })], 'full.mp4')
    assert.ok(isGreen(full(160, 90)) && isGreen(full(160, 5)) && isGreen(full(80, 90)), 'the turned video fills its middle 180 px column')
    assert.ok(isBlue(full(30, 90)) && isBlue(full(290, 90)), `either side of it shows the video beneath: ${JSON.stringify(full(30, 90))}`)
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})
