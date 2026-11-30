// Bringing a picture forward or sending it back: layer order is track order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { compactTracks, layersAt, restackClip } from '../renderer/src/lib/edit.ts'

const clip = (id, track, start = 0, length = 4, kind = 'video') => ({ id, mediaId: 'm', kind, track, timelineStart: start, startSeconds: 0, endSeconds: length, x: 0, y: 0, scale: 1, opacity: 1, volume: 1, muted: false })
const order = (clips, time = 1) => layersAt(compactTracks(clips).clips, time).map(item => item.id)

test('forward and backward pass one layer; front and back pass them all', () => {
  const stack = [clip('a', 0), clip('b', 1), clip('c', 2)]
  assert.deepEqual(order(stack), ['c', 'b', 'a'])
  assert.deepEqual(order(restackClip(stack, 'a', 'forward')), ['c', 'a', 'b'])
  assert.deepEqual(order(restackClip(stack, 'a', 'front')), ['a', 'c', 'b'])
  assert.deepEqual(order(restackClip(stack, 'c', 'backward')), ['b', 'c', 'a'])
  assert.deepEqual(order(restackClip(stack, 'c', 'back')), ['b', 'a', 'c'])
  assert.equal(restackClip(stack, 'c', 'forward'), stack, 'already on top: nothing changes')
  assert.equal(restackClip(stack, 'a', 'back'), stack)
})

test('a free row is used as it is; other clips on a taken row are not disturbed', () => {
  // d sits on track 1 later on, out of the way of a: moving a up lands on track 1 beside it.
  const clips = [clip('a', 0, 0, 2), clip('b', 0, 2, 2), clip('d', 1, 5, 2)]
  const next = restackClip([...clips, clip('top', 1, 0, 2)], 'a', 'forward')
  assert.equal(next.find(item => item.id === 'a').track, 2)
  assert.equal(next.find(item => item.id === 'b').track, 0, 'clips elsewhere in time stay')
})

test('only layers on screen at the playhead count when a time is given', () => {
  // c (track 1) overlaps a only later; b (track 2) is on screen with a at 1 s.
  const clips = [clip('a', 0, 0, 6), clip('c', 1, 4, 2), clip('b', 2, 0, 2)]
  assert.deepEqual(order(restackClip(clips, 'a', 'forward', 1)), ['a', 'b'], 'passes b, the layer seen above it')
  assert.deepEqual(layersAt(compactTracks(restackClip(clips, 'a', 'forward')).clips, 1).map(item => item.id), ['b', 'a'], 'without a time it passes c first')
})

test('text stacks among text only, above every picture; sound has no order', () => {
  const clips = [clip('v', 0), clip('t1', 0, 0, 4, 'text'), clip('t2', 1, 0, 4, 'text'), clip('s', 0, 0, 4, 'audio')]
  assert.deepEqual(order(clips), ['t2', 't1', 'v'])
  assert.deepEqual(order(restackClip(clips, 't1', 'front')), ['t1', 't2', 'v'])
  assert.equal(restackClip(clips, 's', 'front'), clips)
})
