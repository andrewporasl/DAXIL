// Resizing a picture in the preview by its eight handles, Photoshop style, and stretching it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTimelineGraph } from '../main/ffmpegGraph.ts'
import { clipStretch, isFullFrame, pictureBox } from '../shared/transform.ts'
import { handleCursor, resizeBox } from '../renderer/src/lib/edit.ts'

const frame = { width: 1000, height: 500 }
const options = (over = {}) => ({ proportional: false, frame, snap: 0, min: 20, maxWidth: 1000, maxHeight: 5000, ...over })
// A 200×100 box with its top-left corner at (300, 100).
const box = { cx: 400, cy: 150, width: 200, height: 100 }
const close = (actual, expected, message) => {
  for (const key of Object.keys(expected)) assert.ok(Math.abs(actual[key] - expected[key]) < 1e-6, `${message}: ${key} ${actual[key]} vs ${expected[key]}`)
}

test('an edge stretches one side; the opposite edge stays', () => {
  // Right edge (at x 500) pulled to 560.
  close(resizeBox(box, 0, { x: 1, y: 0 }, { x: 560, y: 170 }, options()).box, { cx: 430, cy: 150, width: 260, height: 100 }, 'right edge')
  // Top edge (at y 100) pulled up to 60: the bottom edge (200) stays.
  close(resizeBox(box, 0, { x: 0, y: -1 }, { x: 0, y: 60 }, options()).box, { cx: 400, cy: 130, width: 200, height: 140 }, 'top edge')
  // Shift on an edge keeps the shape, growing about the middle of the other side.
  close(resizeBox(box, 0, { x: 1, y: 0 }, { x: 600, y: 150 }, options({ proportional: true })).box, { cx: 450, cy: 150, width: 300, height: 150 }, 'edge, keeping the shape')
})

test('a corner keeps the shape, and Shift changes width and height separately', () => {
  // Bottom-right corner (500, 200) pulled to (700, 300): twice the size, top-left (300, 100) fixed.
  close(resizeBox(box, 0, { x: 1, y: 1 }, { x: 700, y: 300 }, options({ proportional: true })).box, { cx: 500, cy: 200, width: 400, height: 200 }, 'corner')
  // Off the diagonal it still keeps the shape, by how far the pointer pulls along it.
  const off = resizeBox(box, 0, { x: 1, y: 1 }, { x: 700, y: 200 }, options({ proportional: true })).box
  assert.ok(Math.abs(off.width / off.height - 2) < 1e-9)
  // Free: each side follows the pointer.
  close(resizeBox(box, 0, { x: 1, y: 1 }, { x: 700, y: 200 }, options()).box, { cx: 500, cy: 150, width: 400, height: 100 }, 'free corner')
  // Top-left corner: the bottom-right (500, 200) stays put.
  close(resizeBox(box, 0, { x: -1, y: -1 }, { x: 400, y: 150 }, options({ proportional: true })).box, { cx: 450, cy: 175, width: 100, height: 50 }, 'top-left corner')
})

test('a turned picture resizes along its own sides, its opposite corner fixed', () => {
  // Turned 90°: the box's own right edge points down. Its centre is (400, 150), so that edge sits at y 250.
  const result = resizeBox(box, 90, { x: 1, y: 0 }, { x: 999, y: 290 }, options()).box
  close(result, { width: 240, height: 100, cx: 400, cy: 170 }, 'turned right edge')
  // A turned corner: the opposite corner keeps its place on screen.
  const turned = { ...box }, degrees = 30, radians = degrees * Math.PI / 180
  const corner = (b, sx, sy) => ({ x: b.cx + sx * b.width / 2 * Math.cos(radians) - sy * b.height / 2 * Math.sin(radians), y: b.cy + sx * b.width / 2 * Math.sin(radians) + sy * b.height / 2 * Math.cos(radians) })
  const before = corner(turned, -1, -1)
  const after = resizeBox(turned, degrees, { x: 1, y: 1 }, { x: 650, y: 350 }, options({ proportional: true })).box
  const fixed = corner(after, -1, -1)
  assert.ok(Math.abs(fixed.x - before.x) < 1e-6 && Math.abs(fixed.y - before.y) < 1e-6, 'the top-left corner did not move')
  assert.ok(after.width > box.width && Math.abs(after.width / after.height - 2) < 1e-9)
})

test('sizes stop at the limits instead of flipping over', () => {
  const tiny = resizeBox(box, 0, { x: 1, y: 0 }, { x: 100, y: 150 }, options()).box
  assert.equal(tiny.width, 20, 'dragged past the far edge, it stops at the smallest size')
  assert.equal(tiny.cx, 310, 'still anchored on its left edge')
  const wide = resizeBox(box, 0, { x: 1, y: 1 }, { x: 5000, y: 5000 }, options({ proportional: true })).box
  assert.equal(wide.width, 1000, 'no wider than the frame')
  assert.equal(wide.height, 500, 'and the shape is kept at the limit')
})

test('upright edges snap to the canvas edges and centre lines', () => {
  const right = resizeBox(box, 0, { x: 1, y: 0 }, { x: 994, y: 150 }, options({ snap: 8 }))
  assert.equal(right.box.width, 700, 'the right edge snaps to the frame edge')
  assert.deepEqual(right.guides, { x: 1, y: null })
  const corner = resizeBox(box, 0, { x: 1, y: 1 }, { x: 600, y: 247 }, options({ snap: 8, proportional: true }))
  assert.equal(corner.box.height, 150, 'a corner snaps the closer side; the bottom reaches the centre line')
  assert.equal(corner.box.width, 300)
  assert.deepEqual(corner.guides, { x: null, y: 0.5 })
  assert.deepEqual(resizeBox(box, 10, { x: 1, y: 0 }, { x: 994, y: 150 }, options({ snap: 8 })).guides, { x: null, y: null }, 'a turned box does not snap')
})

test('each handle shows the cursor for its direction, turned with the picture', () => {
  assert.equal(handleCursor({ x: 1, y: 0 }, 0), 'ew-resize')
  assert.equal(handleCursor({ x: 1, y: 1 }, 0), 'nwse-resize')
  assert.equal(handleCursor({ x: 0, y: -1 }, 0), 'ns-resize')
  assert.equal(handleCursor({ x: 1, y: -1 }, 0), 'nesw-resize')
  assert.equal(handleCursor({ x: 1, y: 0 }, 90), 'ns-resize')
  assert.equal(handleCursor({ x: 1, y: 0 }, 45), 'nwse-resize')
})

test('a stretched picture is drawn taller or flatter than its own shape, preview and export alike', () => {
  const clip = { id: 'c', mediaId: 's', kind: 'video', track: 0, timelineStart: 0, startSeconds: 0, endSeconds: 2, x: 0.25, y: 0.25, scale: 0.25, opacity: 1, volume: 1, muted: false }
  assert.equal(clipStretch(clip), 1, 'missing means its own shape')
  assert.equal(clipStretch({ stretch: NaN }), 1)
  assert.equal(pictureBox({ ...clip, stretch: 2 }, 0.5, 0.5).height, 0.5)
  assert.ok(!isFullFrame({ x: 0, y: 0, scale: 1, stretch: 1.5 }), 'a stretched full-width picture is no longer letterboxed')
  assert.ok(isFullFrame({ x: 0, y: 0, scale: 1, stretch: 1 }))

  const base = { mode: 'video', inputPath: '', outputDir: '', outputFileName: 'o', trim: { enabled: false, startSeconds: 0, endSeconds: 0 }, crop: { enabled: false, x: 0, y: 0, width: 0, height: 0 }, compressionLevel: 'none', muteAudio: false, hasAudio: false }
  const sources = { duration: () => 10, input: () => 0, aspect: () => 0.5 }
  const graph = clips => buildTimelineGraph({ ...base, clips }, sources, 320, 180, 30, 'aac', true, false).filters
  assert.ok(graph([clip]).some(filter => filter.includes('scale=80:-2')), 'its own shape scales as before')
  assert.ok(graph([{ ...clip, stretch: 1.5 }]).some(filter => filter.includes('scale=80:60,')), 'stretched: 80 wide, 40 × 1.5 tall')
  // Turned and stretched: 80×60 turned a quarter covers 60×80, centred on (120, 75).
  const turned = graph([{ ...clip, stretch: 1.5, rotation: 90 }])
  assert.ok(turned.some(filter => /scale=80:60,.*rotate=a=1\.57\d*:ow=60:oh=80/.test(filter)), turned.join('\n'))
  assert.ok(turned.some(filter => filter.includes('overlay=x=90:y=35:')), turned.join('\n'))
  assert.throws(() => graph([{ ...clip, stretch: 0 }]), /invalid shape/)
})
