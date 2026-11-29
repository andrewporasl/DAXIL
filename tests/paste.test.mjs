// Pasting from the system clipboard: copied clips, links, image files and raw pictures.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pasteAction } from '../renderer/src/lib/paste.ts'
import { savePastedImage } from '../main/pasted.ts'

const ours = { tag: 'daxil-clips:1', marked: true }

test('our own clipboard marker pastes the copied clips', () => {
  assert.deepEqual(pasteAction({ text: 'daxil-clips:1', files: [] }, ours), { kind: 'clips' })
})

test('a picture copied from a browser or a screenshot pastes as a picture, even beside a link', () => {
  const action = pasteAction({ text: 'https://example.com/cat.png', files: [{ path: '', type: 'image/png' }] }, ours)
  assert.deepEqual(action, { kind: 'media', paths: [], pictures: [0] })
})

test('image and video files copied in the file manager paste as those files', () => {
  const files = [{ path: 'C:/pics/logo.png', type: 'image/png' }, { path: 'C:/clips/a.mp4', type: 'video/mp4' }, { path: 'C:/notes.txt', type: 'text/plain' }]
  assert.deepEqual(pasteAction({ text: '', files }, null), { kind: 'media', paths: ['C:/pics/logo.png', 'C:/clips/a.mp4'], pictures: [] })
})

test('a link pastes as a link, and a file we cannot use does not hide it', () => {
  assert.deepEqual(pasteAction({ text: ' https://youtu.be/x ', files: [{ path: '', type: 'text/html' }] }, null), { kind: 'link', url: 'https://youtu.be/x' })
})

test('plain text does nothing, unless clips were copied without a marker', () => {
  assert.equal(pasteAction({ text: 'hello', files: [] }, null), null)
  assert.equal(pasteAction({ text: 'hello', files: [] }, ours), null, 'something newer than our clips was copied')
  assert.deepEqual(pasteAction({ text: '', files: [] }, { tag: 'daxil-clips:1', marked: false }), { kind: 'clips' })
})

test('a pasted picture is saved under a dated name that never overwrites', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil pasted '))
  try {
    const when = new Date(2026, 10, 26, 14, 3, 9)
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
    const first = savePastedImage(dir, png, 'image/png', when)
    const second = savePastedImage(dir, png, 'image/png', when)
    assert.equal(path.basename(first), 'Pasted image 2026-11-26 14-03-09.png')
    assert.equal(path.basename(second), 'Pasted image 2026-11-26 14-03-09 (2).png')
    assert.deepEqual([...fs.readFileSync(first)], [...png])
    assert.equal(path.extname(savePastedImage(dir, png, 'image/jpeg', when)), '.jpg')
    assert.throws(() => savePastedImage(dir, png, 'image/svg+xml', when), /picture/)
    assert.throws(() => savePastedImage(dir, new Uint8Array(), 'image/png', when), /empty/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
