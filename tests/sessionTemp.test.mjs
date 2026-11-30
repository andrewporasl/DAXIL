// Everything made while editing lives in one temp folder per run and is gone after DAXIL closes.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { RUN_DIR, TEMP_ROOT, discardArea, discardRun, isRunTemp, processAlive, sweepDeadRuns, sweepLegacy, tempDir } from '../main/sessionTemp.ts'
import { savePastedImage } from '../main/pasted.ts'
import { keepDroppedFiles } from '../main/dropped.ts'

const work = () => fs.mkdtempSync(path.join(os.tmpdir(), 'daxil-session-test '))

test('each run gets its own folder in the system temp folder, one area per kind of file', () => {
  assert.equal(path.dirname(RUN_DIR), TEMP_ROOT)
  assert.match(path.basename(RUN_DIR), new RegExp(`^run-${process.pid}-`))
  const pictures = tempDir('pictures')
  assert.equal(pictures, path.join(RUN_DIR, 'pictures'))
  assert.ok(fs.statSync(pictures).isDirectory())
  assert.ok(isRunTemp(path.join(pictures, 'a.png')))
  assert.ok(!isRunTemp(RUN_DIR), 'the run folder itself is not a file in it')
  assert.ok(!isRunTemp(path.join(os.homedir(), 'Pictures', 'a.png')), 'your own files are not temporary')
})

test('closing DAXIL deletes pasted pictures and everything else the run made', () => {
  const pasted = savePastedImage(tempDir('pictures'), new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 'image/png')
  const preview = path.join(tempDir('scratch'), 'preview.mp4'); fs.writeFileSync(preview, 'x')
  discardArea('scratch')
  assert.ok(!fs.existsSync(preview), 'one area can go on its own')
  assert.ok(fs.existsSync(pasted))
  discardRun()
  assert.ok(!fs.existsSync(pasted))
  assert.ok(!fs.existsSync(RUN_DIR))
})

test('folders left by runs that are no longer running are swept; live runs and other names are kept', () => {
  const root = work()
  try {
    const dead = path.join(root, 'run-111-abc'), live = path.join(root, 'run-222-def'), mine = path.join(root, 'run-333-ghi'), other = path.join(root, 'notes')
    for (const dir of [dead, live, mine, other]) { fs.mkdirSync(path.join(dir, 'pictures'), { recursive: true }); fs.writeFileSync(path.join(dir, 'pictures', 'a.png'), 'x') }
    sweepDeadRuns(root, pid => pid === 222, mine)
    assert.ok(!fs.existsSync(dead), 'a crashed run')
    assert.ok(fs.existsSync(live), 'another DAXIL still open')
    assert.ok(fs.existsSync(mine), 'this run')
    assert.ok(fs.existsSync(other), 'not ours')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('a process counts as running only if it exists', () => {
  assert.ok(processAlive(process.pid))
  assert.ok(!processAlive(0))
  assert.ok(!processAlive(-5))
})

test('leftovers from older versions are cleared: the old pasted pictures folder and stale temp files', () => {
  const root = work()
  try {
    const userData = path.join(root, 'userData'), tmp = path.join(root, 'tmp')
    fs.mkdirSync(path.join(userData, 'Pasted images'), { recursive: true })
    fs.writeFileSync(path.join(userData, 'Pasted images', 'Pasted image 2026-11-01.png'), 'x')
    fs.writeFileSync(path.join(userData, 'config.json'), '{}')
    // A process number no system hands out, so the run is surely dead (1 is init on Linux and macOS).
    fs.mkdirSync(path.join(tmp, 'daxil-downloads', 'run-2147483646-x'), { recursive: true })
    fs.mkdirSync(path.join(tmp, 'daxil-preview-old'), { recursive: true })
    fs.mkdirSync(path.join(tmp, 'daxil-preview-new'), { recursive: true })
    fs.writeFileSync(path.join(tmp, 'daxil_palette_123.png'), 'x')
    fs.writeFileSync(path.join(tmp, 'someone-elses.png'), 'x')
    const now = Date.now(), old = new Date(now - 24 * 60 * 60 * 1000)
    for (const name of ['daxil-preview-old', 'daxil_palette_123.png', 'someone-elses.png']) fs.utimesSync(path.join(tmp, name), old, old)
    sweepLegacy(userData, tmp, now)
    assert.ok(!fs.existsSync(path.join(userData, 'Pasted images')))
    assert.ok(fs.existsSync(path.join(userData, 'config.json')), 'settings stay')
    assert.ok(!fs.existsSync(path.join(tmp, 'daxil-downloads')), 'a dead run, and then its empty root')
    assert.ok(!fs.existsSync(path.join(tmp, 'daxil-preview-old')))
    assert.ok(!fs.existsSync(path.join(tmp, 'daxil_palette_123.png')))
    assert.ok(fs.existsSync(path.join(tmp, 'daxil-preview-new')), 'recent, maybe an older DAXIL still running')
    assert.ok(fs.existsSync(path.join(tmp, 'someone-elses.png')), 'not ours')
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})

test('a picture already in our own temp folder is not copied again when dropped', () => {
  const root = work()
  try {
    const keep = path.join(root, 'daxil', 'run-1-x', 'pictures'); fs.mkdirSync(keep, { recursive: true })
    const ours = path.join(keep, 'Pasted image.png'); fs.writeFileSync(ours, 'x')
    assert.deepEqual(keepDroppedFiles(keep, [ours], root), [ours])
    assert.deepEqual(fs.readdirSync(keep), ['Pasted image.png'])
  } finally { fs.rmSync(root, { recursive: true, force: true }) }
})
