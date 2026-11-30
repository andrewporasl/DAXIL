// The zoom effect: a box on a clip's picture that the view moves into, in the preview and the export.
import test from 'node:test'
import assert from 'node:assert/strict'
import { clipZoom, zoomAmount, zoomExpressions, zoomView } from '../shared/transform.ts'
import { buildTimelineGraph } from '../main/ffmpegGraph.ts'

const box = (style = 'punch') => ({ x: 0.5, y: 0.25, size: 0.5, style })
const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-9, `${message}: ${a} vs ${b}`)

test('in & out zooms in over the first 0.6 s, holds, and zooms out over the last', () => {
  const zoom = box()
  near(zoomAmount(zoom, 0, 5), 0, 'starts on the whole picture')
  near(zoomAmount(zoom, 0.3, 5), 0.5, 'halfway in at half the ramp')
  near(zoomAmount(zoom, 2.5, 5), 1, 'holds on the box')
  near(zoomAmount(zoom, 5, 5), 0, 'ends on the whole picture again')
  // A short clip ramps over a third of its length each way.
  near(zoomAmount(zoom, 0.5, 1.5), 1, 'a 1.5 s clip is fully in at 0.5 s')
  assert.deepEqual(zoomView(zoom, 2.5, 5), { x: 0.5, y: 0.25, size: 0.5 })
  assert.deepEqual(zoomView(zoom, 0, 5), { x: 0, y: 0, size: 1 })
})

test('push in and pull out run over the whole clip', () => {
  near(zoomAmount(box('in'), 0, 4), 0, 'push in starts wide')
  near(zoomAmount(box('in'), 2, 4), 0.5, 'and is halfway at the middle')
  near(zoomAmount(box('in'), 4, 4), 1, 'and ends on the box')
  near(zoomAmount(box('out'), 0, 4), 1, 'pull out starts on the box')
  near(zoomAmount(box('out'), 4, 4), 0, 'and ends wide')
})

test('boxes that make no sense are ignored', () => {
  assert.equal(clipZoom({ zoom: { x: 0.8, y: 0, size: 0.5, style: 'punch' } }), null, 'off the picture')
  assert.equal(clipZoom({ zoom: { x: 0, y: 0, size: 0.01, style: 'punch' } }), null, 'too small')
  assert.equal(clipZoom({ zoom: { x: 0, y: 0, size: 0.5, style: 'spin' } }), null)
  assert.ok(clipZoom({ zoom: box() }))
})

// FFmpeg's expression language, enough to check the export follows the same curve as the preview.
function evaluate(expression, vars) {
  const js = expression.replace(/\bclip\(/g, 'clamp(').replace(/\b(on|iw|ih)\b/g, name => `vars.${name}`)
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
  return Function('vars', 'clamp', 'min', `return ${js}`)(vars, clamp, Math.min)
}

test('the export zooms along the preview\'s curve, at the clip\'s own speed', () => {
  for (const style of ['punch', 'in', 'out']) {
    const zoom = box(style)
    const e = zoomExpressions(zoom, 5, 2, 30) // 5 s on the timeline, played at 2×: 10 s of source at 30 fps
    for (const timeline of [0, 0.2, 0.45, 2.5, 4.7, 5]) {
      const on = timeline * 2 * 30
      const view = zoomView(zoom, timeline, 5)
      near(evaluate(e.z, { on }), 1 / view.size, `${style} zoom at ${timeline}s`)
      near(evaluate(e.x, { on, iw: 1000 }), view.x * 1000, `${style} x at ${timeline}s`)
      near(evaluate(e.y, { on, ih: 1000 }), view.y * 1000, `${style} y at ${timeline}s`)
    }
  }
})

test('a zoomed clip is sized, zoomed, then placed on the timeline', () => {
  const base = { mode: 'video', inputPath: '', outputDir: '', outputFileName: 'o', trim: { enabled: false, startSeconds: 0, endSeconds: 0 }, crop: { enabled: false, x: 0, y: 0, width: 0, height: 0 }, compressionLevel: 'none', muteAudio: false, hasAudio: false }
  const clip = { id: 'c', mediaId: 's', kind: 'video', track: 0, timelineStart: 1, startSeconds: 0, endSeconds: 3, x: 0, y: 0, scale: 1, opacity: 1, volume: 1, muted: false, zoom: box() }
  const graph = clips => buildTimelineGraph({ ...base, clips }, { duration: () => 10, input: () => 0, aspect: () => 1 }, 320, 180, 30, 'aac', true, false).filters
  // A square source fills a 180 × 180 picture in the 320 × 180 frame; zoompan works on it at twice the size.
  const chain = graph([clip]).find(filter => filter.includes('zoompan'))
  assert.match(chain, /^\[0:v\]fps=30,scale=360:360,zoompan=z='[^']+':x='[^']+':y='[^']+':d=1:s=180x180:fps=30,setpts=PTS-STARTPTS\+1\.000\/TB,fps=30,format=yuva420p,pad=320:180:/)
  const pip = graph([{ ...clip, x: 0.5, y: 0.5, scale: 0.25 }]).find(filter => filter.includes('zoompan'))
  assert.ok(pip.includes('scale=160:160,zoompan=') && pip.includes(':s=80x80:') && !pip.includes('pad='), pip)
  assert.ok(!graph([{ ...clip, zoom: undefined }]).some(filter => filter.includes('zoompan')), 'no zoom, no zoompan')
  assert.throws(() => graph([{ ...clip, zoom: { x: 0.9, y: 0, size: 0.5, style: 'punch' } }]), /invalid zoom/)
})
