// Cropping a single clip: the frame crop box becomes that clip's own crop, in preview and export alike.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cropClipTo } from '../renderer/src/lib/edit.ts'
import { clipCrop, croppedAspect, pictureBox } from '../shared/transform.ts'
import { buildTimelineGraph } from '../main/ffmpegGraph.ts'

const clip = (over = {}) => ({ id: 'c', mediaId: 's', kind: 'video', track: 0, timelineStart: 0, startSeconds: 0, endSeconds: 2, x: 0, y: 0, scale: 1, opacity: 1, volume: 1, muted: false, ...over })
const close = (actual, expected) => { for (const key of Object.keys(expected)) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-6, `${key}: ${actual[key]} vs ${expected[key]}`) }
const frameAspect = 9 / 16

test('a full-frame clip shows the cropped part filling the frame', () => {
  // The middle quarter of a 16:9 frame, on a 16:9 source that fills it.
  const next = cropClipTo(clip(), { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, 9 / 16, frameAspect)
  close(next.crop, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 })
  assert.equal(next.scale, 1, 'it stays full frame')
  assert.equal(croppedAspect(next, 9 / 16), 9 / 16, 'same shape, so it fills the frame exactly')
  // Cropping again narrows the last crop.
  const again = cropClipTo(next, { x: 0, y: 0, width: 0.5, height: 1 }, 9 / 16, frameAspect)
  close(again.crop, { x: 0.25, y: 0.25, width: 0.25, height: 0.5 })
})

test('a letterboxed source maps the box onto the picture, not the bars', () => {
  // A square source in a 16:9 frame fills the middle 9/16 of its width.
  const box = pictureBox(clip(), 1, frameAspect)
  const next = cropClipTo(clip(), { x: 0, y: 0, width: 0.5, height: 1 }, 1, frameAspect)
  close(next.crop, { x: 0, y: 0, width: (0.5 - box.x) / box.width, height: 1 })
})

test('a picture-in-picture keeps the cropped part where it was on screen', () => {
  const pip = clip({ x: 0.5, y: 0.5, scale: 0.4 })
  const before = pictureBox(pip, 9 / 16, frameAspect)
  const next = cropClipTo(pip, { x: 0.6, y: 0.5, width: 0.5, height: 0.2 }, 9 / 16, frameAspect)
  const after = pictureBox(next, croppedAspect(next, 9 / 16), frameAspect)
  close(after, { x: 0.6, y: 0.5, width: before.x + before.width - 0.6, height: 0.2 })
  assert.equal(cropClipTo(pip, { x: 0, y: 0, width: 0.2, height: 0.2 }, 9 / 16, frameAspect), null, 'a box that misses the picture does nothing')
  assert.equal(cropClipTo(clip({ rotation: 30 }), { x: 0, y: 0, width: 0.5, height: 0.5 }, 9 / 16, frameAspect), null, 'a turned clip is not cropped')
})

test('nonsense crops are ignored; the export crops the source before placing it', () => {
  assert.equal(clipCrop({ crop: { x: 0.5, y: 0, width: 0.8, height: 1 } }), null)
  assert.equal(clipCrop({ crop: { x: 0, y: 0, width: 1, height: 1 } }), null, 'the whole picture is no crop')
  const base = { mode: 'video', inputPath: '', outputDir: '', outputFileName: 'o', trim: { enabled: false, startSeconds: 0, endSeconds: 0 }, crop: { enabled: false, x: 0, y: 0, width: 0, height: 0 }, compressionLevel: 'none', muteAudio: false, hasAudio: false }
  const sources = { duration: () => 10, input: () => 0, aspect: () => 9 / 16 }
  const graph = clips => buildTimelineGraph({ ...base, clips }, sources, 320, 180, 30, 'aac', true, false).filters
  const filters = graph([clip({ crop: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } })])
  assert.ok(filters.some(filter => /fps=30,crop=w=trunc\(iw\*0\.5\/2\)\*2:h=trunc\(ih\*0\.5\/2\)\*2:x=trunc\(iw\*0\.25\):y=trunc\(ih\*0\.25\)/.test(filter) && filter.includes('scale=320:180:force_original_aspect_ratio=decrease')), filters.join('\n'))
  // A stretched, cropped picture-in-picture is sized from the crop's shape: 80 wide, a quarter-width crop of 16:9 is 180 tall, × 1.5.
  assert.ok(graph([clip({ x: 0.1, y: 0.1, scale: 0.25, stretch: 1.5, crop: { x: 0, y: 0, width: 0.25, height: 1 } })]).some(filter => filter.includes('scale=80:270')), 'tall crop')
  assert.throws(() => graph([clip({ crop: { x: 0.9, y: 0, width: 0.5, height: 1 } })]), /invalid crop/)
})
