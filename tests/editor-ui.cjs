// Exercise real React pointer handling in an isolated Electron window.
const { app, BrowserWindow, clipboard, ipcMain, nativeImage, protocol } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Readable } = require('node:stream')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil-ui-'))
app.setPath('userData', path.join(work, 'profile'))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
protocol.registerSchemesAsPrivileged([{ scheme: 'safe-file', privileges: { secure: true, standard: true, stream: true, supportFetchAPI: true, corsEnabled: true } }])

app.whenReady().then(async () => {
  let window
  try {
    const ffmpeg = require('ffmpeg-static')
    const source = path.join(work, 'source video.mp4')
    const generated = spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=8', '-c:v', 'libx264', source], { encoding: 'utf8' })
    assert.equal(generated.status, 0, generated.stderr)
    const thumbnail = spawnSync(ffmpeg, ['-v', 'error', '-i', source, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-']).stdout
    const audioSource = path.join(work, 'music track.wav')
    const secondSource = path.join(work, 'second video.mp4')
    assert.equal(spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8', audioSource]).status, 0)
    assert.equal(spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=2', '-c:v', 'libx264', secondSource]).status, 0)
    // A 100 px square PNG: opaque red middle, transparent surround.
    const logo = path.join(work, 'logo (alpha).png')
    assert.equal(spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', "color=c=red:s=100x100,format=rgba,geq=r=255:g=0:b=0:a='if(between(X,25,74)*between(Y,25,74),255,0)'", '-frames:v', '1', logo]).status, 0)
    let exported
    let imports = 0
    ipcMain.handle('dialog:open-file', () => source)
    let nextImport = null
    ipcMain.handle('dialog:open-media', () => nextImport ?? (++imports === 1 ? [source] : [audioSource, secondSource]))
    // Like the real downloader, every link gives a fresh file, which the app treats as temporary.
    let downloads = 0
    const isDownload = file => path.basename(file).startsWith('download')
    ipcMain.handle('download:start', (_, url) => { if (String(url).includes('/hidden/')) throw new Error('That post is hidden.'); const file = path.join(work, `download${++downloads}.mp4`); fs.copyFileSync(secondSource, file); return { filePath: file, title: `clip${downloads}` } })
    let discarded = []
    ipcMain.handle('download:discard', (_, files) => { discarded.push(...files); return files.length })
    ipcMain.handle('download:cancel', () => {})
    const revealed = []
    ipcMain.handle('shell:open-folder', (_, file) => { revealed.push(file) })
    ipcMain.handle('ffmpeg:measure', () => 123456)
    let previewed
    ipcMain.handle('ffmpeg:video-preview', (_, options) => { previewed = options; return { path: source, sizeBytes: 54321 } })
    let settingsState = { defaultOutputDir: work, convertOutputDir: path.join(work, 'converted'), mp3OutputDir: '', ffmpegPath: 'auto', ffprobePath: 'auto', ytDlpPath: 'auto' }
    ipcMain.handle('settings:get', () => ({ ...settingsState }))
    ipcMain.handle('settings:set', (_, patch) => { settingsState = { ...settingsState, ...patch } })
    ipcMain.handle('dialog:open-folder', () => path.join(work, 'music'))
    // Pasted picture data is saved by main; here it lands in the work folder.
    let pastedSaves = []
    ipcMain.handle('media:save-pasted', (_, bytes, type) => { const file = path.join(work, `pasted ${pastedSaves.length + 1}.png`); fs.writeFileSync(file, Buffer.from(bytes)); pastedSaves.push({ file, type }); return file })
    // Pictures dragged in from a browser: the download is faked with the test logo.
    const webFetches = []
    let failWebFetch = null
    ipcMain.handle('media:fetch-dropped', (_, url, referrer) => {
      webFetches.push(referrer ? { url, referrer } : { url })
      if (url === failWebFetch) throw new Error('The site refused the picture (HTTP 403).')
      const file = path.join(work, `pasted web ${webFetches.length}.png`); fs.copyFileSync(logo, file); return file
    })
    ipcMain.handle('media:keep-dropped', (_, files) => files)
    const isPasted = file => path.basename(file).startsWith('pasted ')
    ipcMain.handle('ffprobe:metadata', (_, file = source) => file === logo || isPasted(file) ? { filePath: file, fileName: path.basename(file), durationSeconds: 0, width: 100, height: 100, format: 'png', videoCodec: 'png', audioCodec: 'none', videoBitrate: 0, audioBitrate: 0, totalBitrate: 0, fileSizeBytes: fs.statSync(logo).size, fps: 25, still: true } : ({ filePath: file, fileName: path.basename(file), durationSeconds: file === secondSource || isDownload(file) ? 2 : 8, width: file === audioSource ? 0 : 320, height: file === audioSource ? 0 : 180, format: 'mp4', videoCodec: 'h264', audioCodec: file === audioSource ? 'pcm_s16le' : 'none', videoBitrate: 100000, audioBitrate: 0, totalBitrate: 100000, fileSizeBytes: fs.statSync(source).size, fps: 30 }))
    ipcMain.handle('ffmpeg:thumbnails', () => ['data:image/jpeg;base64,' + thumbnail.toString('base64')])
    ipcMain.handle('dialog:save-export', () => path.join(work, 'edited.mp4'))
    ipcMain.handle('update:status', () => ({ state: 'idle', mode: 'dev', current: '0.0.0' }))
    ipcMain.handle('convert:output-path', (_, mode, name) => path.join(mode === 'audio' && settingsState.mp3OutputDir ? settingsState.mp3OutputDir : path.join(work, 'converted'), `${name}${mode === 'audio' ? '.mp3' : mode === 'gif' ? '.gif' : '.mp4'}`))
    ipcMain.handle('ffmpeg:run', (event, options) => { exported = options; event.sender.send('ffmpeg:progress', { type: 'complete', outputPath: options.outputPath, outputSizeBytes: 123456 }) })
    protocol.handle('safe-file', request => {
      const file = new URL(request.url).searchParams.get('path')
      const size = fs.statSync(file).size
      const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') || '')
      const start = range && range[1] ? Number(range[1]) : 0
      const end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
      const headers = { 'Content-Type': file.endsWith('.wav') ? 'audio/wav' : file.endsWith('.png') ? 'image/png' : 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Access-Control-Allow-Origin': '*' }
      if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: range ? 206 : 200, headers })
    })
    window = new BrowserWindow({ width: 1280, height: 820, show: false, webPreferences: { preload: path.join(root, 'out/preload/preload.js'), sandbox: false, backgroundThrottling: false, offscreen: true } })
    const contents = window.webContents
    const bounded = (promise, label) => Promise.race([promise, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), 8000); timer.unref() })])
    const js = script => bounded(contents.executeJavaScript(script, true), script.slice(0, 100)).catch(error => { throw new Error(`${error.message}
  in: ${script.slice(0, 200)}`) })
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
    const waitFor = async (condition, message) => {
      const deadline = Date.now() + 8000
      while (Date.now() < deadline) { if (await condition()) return; await pause(30) }
      throw new Error(message)
    }
    const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`)
    const count = selector => js(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
    const clipsOn = selector => js(`Array.from(document.querySelectorAll(${JSON.stringify(selector)}), clip => ({ in: Number(clip.dataset.in), out: Number(clip.dataset.out), start: Number(clip.dataset.start), track: Number(clip.dataset.track) })).sort((a, b) => a.track - b.track || a.start - b.start)`)
    const ranges = async () => (await clipsOn('.clip-video')).map(clip => [clip.in, clip.out])
    const rect = selector => js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height } })()`)
    const input = (type, x, y, buttons = 0) => bounded(contents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 }), type)
    const dragXY = async (selector, dx, dy, from = 'center') => {
      const box = await rect(selector)
      const x = from === 'center' ? box.x + box.width / 2 : box.x + box.width * from, y = box.y + box.height / 2
      await input('mouseMoved', x, y)
      await input('mousePressed', x, y, 1)
      for (let step = 1; step <= 8; step++) { await input('mouseMoved', x + dx * step / 8, y + dy * step / 8, 1); await pause(16) }
      await input('mouseReleased', x + dx, y + dy)
      await pause(40)
    }
    const drag = (selector, dx) => dragXY(selector, dx, 0)
    const clickAt = async (x, y) => { await input('mousePressed', x, y, 1); await input('mouseReleased', x, y) }
    const seekTo = async fraction => { const r = await rect('.timeline-ruler'); await clickAt(r.x + r.width * fraction, r.y + 8) }
    const frames = () => js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
    // The visible timeline (clips plus editing room) is exposed as data-span; measure the scale from it.
    const span = () => js(`Number(document.querySelector('.timeline-content').dataset.span)`)
    const timelineEnd = () => js(`Math.max(1, ...Array.from(document.querySelectorAll('.clip'), c => Number(c.dataset.start) + Number(c.dataset.out) - Number(c.dataset.in)))`)
    const pps = async () => (await rect('.timeline-content')).width / await span()
    const poolDrop = async (index, selector, fraction = 0.02) => {
      await js(`document.querySelectorAll('.media-asset')[${index}].dispatchEvent(new MouseEvent('click', { bubbles:true }))`)
      await js(`window.dragData = new DataTransfer(); document.querySelectorAll('.media-asset')[${index}].dispatchEvent(new DragEvent('dragstart', { bubbles:true, dataTransfer:window.dragData }))`)
      await js(`(() => { const lane = document.querySelector(${JSON.stringify(selector)}); const r = lane.getBoundingClientRect(); const x = r.left + r.width * ${fraction}; lane.dispatchEvent(new DragEvent('dragover', { bubbles:true, cancelable:true, dataTransfer:window.dragData, clientX:x, clientY:r.top + 8 })); lane.dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, dataTransfer:window.dragData, clientX:x, clientY:r.top + 8 })) })()`)
    }
    const submitLink = () => js(`document.querySelector('.link-box-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); true`)
    const setInput = (selector, value) => js(`(() => { const input = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })) })()`)

    if (process.env.DAXIL_TEST_URL) await window.loadURL(process.env.DAXIL_TEST_URL)
    else await window.loadFile(path.join(root, 'out/renderer/index.html'))
    contents.debugger.attach('1.3')
    await js('window.confirm = () => true; true')

    // Before anything is imported there is one way in: the Import button (or a drop, or a pasted link).
    assert.equal(await count('[aria-label="Import media"]'), 1, 'one import button on the empty screen')
    assert.equal(await count('.media-asset, .link-box-add, .link-box-gif'), 0)
    fs.writeFileSync(path.join(root, 'out/editor-ui-empty.png'), (await contents.capturePage()).toPNG())

    // Import → the first video becomes the project and lands on V1.
    await click('[aria-label="Import media"]')
    await waitFor(async () => (await ranges()).length === 1, 'Video did not load')
    await waitFor(() => js('document.querySelector(".layer video") && document.querySelector(".layer video").readyState >= 2'), 'Video preview did not load')
    assert.equal(await count('.track-video'), 2, 'V1 plus one spare video track')
    assert.equal(await count('.track-audio'), 1, 'one spare audio track')
    const pixelsPerSecond = (await rect('.clip-video')).width / 8

    // There is editing room after the last clip, and the export end is marked at the clip's end.
    const spanBefore = await span()
    assert.ok(spanBefore > 8.5, `the timeline shows room past the last clip: ${spanBefore}`)
    const endMark = async () => (await rect('.timeline-end')).x - (await rect('.timeline-content')).x

    // Trim from the end, undo, redo, then trim from the start (the out point stays put).
    const endBefore8 = await endMark()
    await drag('.clip-video .clip-trim.end', -2 * pixelsPerSecond)
    assert.ok(Math.abs((await ranges())[0][1] - 6) < 0.05, `right trim should remove two seconds: ${JSON.stringify(await ranges())}`)
    assert.equal(await span(), spanBefore, 'shortening a clip never re-zooms the timeline')
    assert.ok(Math.abs((await rect('.clip-video')).width - 6 * pixelsPerSecond) < 2, 'the clip shrinks in place at the same scale')
    assert.ok(Math.abs((endBefore8 - await endMark()) - 2 * pixelsPerSecond) < 2, 'the export end follows the last clip')
    // The trimmed tail can be dragged straight back out, then the trim is restored for the rest of the test.
    await drag('.clip-video .clip-trim.end', 2 * pixelsPerSecond)
    assert.ok(Math.abs((await ranges())[0][1] - 8) < 0.05, `the clip can be lengthened again: ${JSON.stringify(await ranges())}`)
    await click('[aria-label="Undo edit"]')
    assert.ok(Math.abs((await ranges())[0][1] - 6) < 0.05)
    await click('[aria-label="Undo edit"]')
    assert.deepEqual(await ranges(), [[0, 8]], 'one undo should restore the whole drag')
    await click('[aria-label="Redo edit"]')
    await drag('.clip-video .clip-trim.start', await pps())
    const trimmed = (await clipsOn('.clip-video'))[0]
    assert.ok(Math.abs(trimmed.in - 1) < 0.05 && Math.abs(trimmed.out - 6) < 0.05, `left trim keeps the out point: ${JSON.stringify(trimmed)}`)
    assert.ok(Math.abs(trimmed.start - 1) < 0.05, 'the clip stays where it was on the timeline (its start edge moved right)')

    // Split under the playhead.
    const clipBox = await rect('.clip-video')
    await clickAt(clipBox.x + clipBox.width / 2, clipBox.y + clipBox.height / 2)
    await seekTo((trimmed.start + 2.5) / await span())
    await click('[aria-label="Split"]')
    await waitFor(async () => (await ranges()).length === 2, 'Split did not create two clips')
    const split = await clipsOn('.clip-video')
    assert.ok(Math.abs(split[0].out - split[1].in) < 0.001 && Math.abs(split[1].start - (split[0].start + split[0].out - split[0].in)) < 0.001, `split keeps continuity: ${JSON.stringify(split)}`)

    // Drag the second clip up onto V2: it becomes a stacked layer in the preview.
    const secondBox = (await js(`Array.from(document.querySelectorAll('.clip-video'), c => { const r = c.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height, start:Number(c.dataset.start) } }).sort((a,b) => a.start - b.start)`))[1]
    const v2 = await rect('.track-video[data-track="1"]')
    await input('mouseMoved', secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height / 2)
    await input('mousePressed', secondBox.x + secondBox.width / 2, secondBox.y + secondBox.height / 2, 1)
    for (let step = 1; step <= 8; step++) { await input('mouseMoved', secondBox.x + secondBox.width / 2 + 30 * step / 8, secondBox.y + secondBox.height / 2 + (v2.y + v2.height / 2 - secondBox.y - secondBox.height / 2) * step / 8, 1); await pause(16) }
    await input('mouseReleased', secondBox.x + secondBox.width / 2 + 30, v2.y + v2.height / 2)
    await waitFor(async () => (await count('.track-video[data-track="1"] .clip-video')) === 1, 'clip did not move to V2')
    assert.equal(await count('.track-video'), 3, 'V3 appears as the new spare track')
    const stacked = (await clipsOn('.clip-video')).find(clip => clip.track === 1)
    assert.ok(stacked.start > split[1].start + 0.1, 'the clip also moved later in time while changing track')
    await seekTo((stacked.start + 0.5) / await span())
    await waitFor(async () => (await count('.layer')) === 2, 'both layers render in the preview')
    await click('[aria-label="Undo edit"]')
    assert.equal(await count('.track-video[data-track="1"] .clip-video'), 0, 'undo puts it back on V1')
    await click('[aria-label="Redo edit"]')

    // Selecting the lower picture doesn't lift it: V2 still covers it, but its outline and handles show on top.
    // First slide the V2 clip back over the V1 clip so both are on screen at once.
    const under = (await clipsOn('.clip-video')).find(clip => clip.track === 0)
    const underLength = under.out - under.in
    await drag('.track-video[data-track="1"] .clip-video', (under.start + underLength / 3 - stacked.start) * await pps())
    const over = (await clipsOn('.clip-video')).find(clip => clip.track === 1)
    assert.ok(over.start > under.start && over.start < under.start + underLength - 0.2, `V2 now overlaps V1: ${JSON.stringify([under, over])}`)
    await seekTo((over.start + 0.1) / await span())
    await waitFor(() => js(`document.querySelectorAll('.frame-layers .layer[style*="visibility: visible"]').length === 2`), 'both pictures are not on screen together')
    const lowerId = await js(`document.querySelector('.track-video[data-track="0"] .clip-video').dataset.id`)
    const upperId = await js(`document.querySelector('.track-video[data-track="1"] .clip-video').dataset.id`)
    const lowerClip = await rect('.track-video[data-track="0"] .clip-video')
    await clickAt(lowerClip.x + 12, lowerClip.y + lowerClip.height / 2)
    await waitFor(() => js(`document.querySelector('.layer-frame.is-selected')?.dataset.id === ${JSON.stringify(lowerId)}`), 'the lower clip is not selected in the preview')
    const stage = await rect('.frame-layers')
    const topAt = () => js(`document.elementFromPoint(${stage.x + stage.width / 4}, ${stage.y + stage.height / 3})?.closest('.layer')?.dataset.id`)
    assert.equal(await topAt(), upperId, 'the selected lower picture stays under the one above it')
    assert.deepEqual(await js(`Array.from(document.querySelectorAll('.frame-layers .layer'), layer => layer.dataset.id)`), [lowerId, upperId], 'layers stay in track order')
    assert.ok(await js(`Array.from(document.querySelectorAll('.frame-layers .layer')).every(layer => getComputedStyle(layer).zIndex === 'auto')`), 'no layer is raised')
    assert.equal(await count('.layer-frame'), 2, 'every picture on screen has an outline')
    assert.ok(await js(`getComputedStyle(document.querySelector('.layer-frame:not(.is-selected)')).outlineStyle === 'none'`), 'an unselected picture has no border')
    assert.ok(await js(`getComputedStyle(document.querySelector('.layer-frame.is-selected')).outlineStyle === 'solid'`), 'the selected one does')
    assert.deepEqual(await js(`Array.from(document.querySelectorAll('.layer-frame.is-selected .layer-resize-handle'), handle => handle.dataset.handle)`), ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'], 'a handle on every corner and edge')
    assert.equal(await count('.layer-frame.is-selected .layer-rotate-handle'), 1, 'the selected picture has a rotate handle')

    // Rotate: a quarter turn from the clip panel, then a free drag of the handle about the centre.
    await waitFor(async () => await count('[aria-label="Rotate right 90°"]') === 1, 'the clip panel has no rotate buttons')
    // Opening the strip shrinks the preview a frame or two later; measure once the outline holds still.
    const settled = async selector => {
      let last = await rect(selector)
      for (let tries = 0; tries < 60; tries++) {
        await frames()
        const now = await rect(selector)
        if (Math.abs(now.x - last.x) < 0.5 && Math.abs(now.width - last.width) < 0.5 && Math.abs(now.height - last.height) < 0.5) return now
        last = now
      }
      throw new Error(`${selector} kept moving`)
    }
    const frameBefore = await settled('.layer-frame.is-selected')
    await click('[aria-label="Rotate right 90°"]')
    await waitFor(() => js(`document.querySelector('.layer[data-id=${JSON.stringify(lowerId)}]').style.transform === 'rotate(90deg)'`), 'the picture did not turn')
    const frameTurned = await settled('.layer-frame.is-selected')
    assert.ok(Math.abs(frameTurned.width - frameBefore.height) < 2 && Math.abs(frameTurned.height - frameBefore.width) < 2, `the outline turns with the picture: ${JSON.stringify([frameBefore, frameTurned])}`)
    assert.equal(await topAt(), upperId, 'turning it does not lift it either')
    const handle = await rect('.layer-frame.is-selected .layer-rotate-handle')
    const centre = { x: frameTurned.x + frameTurned.width / 2, y: frameTurned.y + frameTurned.height / 2 }
    const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }
    const radius = Math.hypot(from.x - centre.x, from.y - centre.y), start = Math.atan2(from.y - centre.y, from.x - centre.x)
    await input('mouseMoved', from.x, from.y)
    await input('mousePressed', from.x, from.y, 1)
    for (let step = 1; step <= 8; step++) { const a = start + Math.PI / 4 * step / 8; await input('mouseMoved', centre.x + radius * Math.cos(a), centre.y + radius * Math.sin(a), 1); await pause(16) }
    await input('mouseReleased', centre.x + radius * Math.cos(start + Math.PI / 4), centre.y + radius * Math.sin(start + Math.PI / 4))
    let turnedTo = ''
    await waitFor(async () => {
      turnedTo = await js(`document.querySelector('.layer[data-id=${JSON.stringify(lowerId)}]').style.transform`)
      return Math.abs(Number(/rotate\(([-\d.]+)deg\)/.exec(turnedTo)?.[1]) - 135) < 1.5
    }, 'dragging the rotate handle a further 45° did not turn the picture to 135°').catch(error => { throw new Error(`${error.message}: ${turnedTo}`) })
    await click('[aria-label="Undo edit"]')
    await click('[aria-label="Undo edit"]')
    await waitFor(() => js(`!document.querySelector('.layer[data-id=${JSON.stringify(lowerId)}]').style.transform`), 'undo did not stand the picture upright again')
    await click('[aria-label="Undo edit"]')
    assert.equal((await clipsOn('.clip-video')).find(clip => clip.track === 1).start, stacked.start, 'undo slides V2 back')

    // Resizing like Photoshop: an edge stretches one side, a corner keeps the shape, Shift on a corner
    // changes width and height separately. The opposite edge or corner stays put each time.
    // (Alt, modifier 1, turns snapping off so the sizes are exact; Shift is 8.)
    const upperRow = await rect('.track-video[data-track="1"] .clip-video')
    await clickAt(upperRow.x + 12, upperRow.y + upperRow.height / 2)
    await seekTo((stacked.start + 0.1) / await span())
    await waitFor(() => js(`document.querySelector('.layer-frame.is-selected')?.dataset.id === ${JSON.stringify(upperId)}`), 'the V2 picture is not selected')
    const dragHandle = async (name, dx, dy, modifiers) => {
      const box = await rect(`.layer-frame.is-selected .layer-resize-handle[data-handle="${name}"]`)
      const x = box.x + box.width / 2, y = box.y + box.height / 2
      const mouse = (type, px, py, buttons) => bounded(contents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x: px, y: py, modifiers, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 }), type)
      await mouse('mouseMoved', x, y, 0)
      await mouse('mousePressed', x, y, 1)
      for (let step = 1; step <= 6; step++) { await mouse('mouseMoved', x + dx * step / 6, y + dy * step / 6, 1); await pause(16) }
      await mouse('mouseReleased', x + dx, y + dy, 0)
      await frames()
      return settled('.layer-frame.is-selected')
    }
    const near = (a, b) => Math.abs(a - b) < 1.5
    const f0 = await settled('.layer-frame.is-selected')
    const f1 = await dragHandle('w', 60, 0, 1)
    assert.ok(near(f1.x, f0.x + 60) && near(f1.width, f0.width - 60) && near(f1.height, f0.height) && near(f1.x + f1.width, f0.x + f0.width), `the left edge narrows it alone: ${JSON.stringify([f0, f1])}`)
    const layerBox = await rect(`.layer[data-id=${JSON.stringify(upperId)}]`)
    assert.ok(near(layerBox.width, f1.width) && near(layerBox.height, f1.height), 'the picture is stretched to its frame')
    const f2 = await dragHandle('nw', 50, 10, 1)
    assert.ok(near(f2.width / f2.height, f1.width / f1.height) && f2.width < f1.width - 20, `a corner keeps the shape: ${JSON.stringify([f1, f2])}`)
    assert.ok(near(f2.x + f2.width, f1.x + f1.width) && near(f2.y + f2.height, f1.y + f1.height), 'the opposite corner stays put')
    fs.writeFileSync(path.join(root, 'out/editor-ui-resize.png'), (await contents.capturePage()).toPNG())
    const seHandle = await rect('.layer-frame.is-selected .layer-resize-handle[data-handle="se"]')
    assert.ok(await js(`document.elementFromPoint(${seHandle.x + seHandle.width / 2}, ${seHandle.y + seHandle.height / 2})?.dataset.handle === 'se'`), 'a handle on the frame edge is not cut off by the preview')
    const f3 = await dragHandle('se', -30, -40, 9)
    assert.ok(near(f3.width, f2.width - 30) && near(f3.height, f2.height - 40) && near(f3.x, f2.x) && near(f3.y, f2.y), `Shift on a corner sets width and height separately: ${JSON.stringify([f2, f3])}`)
    for (let n = 0; n < 3; n++) await click('[aria-label="Undo edit"]')
    const back = await settled('.layer-frame.is-selected')
    assert.ok(near(back.width, f0.width) && near(back.height, f0.height), 'undo restores the size')

    // Layer order: the Layers panel lists what's on screen, top first. Ctrl+[ sends the selected picture
    // back, the panel's arrow brings it forward again, and the preview's right-click menu has the same.
    const layerRows = () => js(`Array.from(document.querySelectorAll('.layer-list .layer-row'), row => row.dataset.id)`)
    const stackOrder = () => js(`Array.from(document.querySelectorAll('.frame-layers .layer'), layer => layer.dataset.id)`)
    // Slide V2 back over V1 so both are on screen.
    await drag('.track-video[data-track="1"] .clip-video', (under.start + underLength / 3 - stacked.start) * await pps())
    await seekTo(((await clipsOn('.clip-video')).find(clip => clip.track === 1).start + 0.1) / await span())
    await waitFor(async () => (await layerRows()).length === 2, 'both pictures are not listed as layers')
    assert.deepEqual(await layerRows(), [upperId, lowerId], 'the Layers panel lists the top picture first')
    assert.equal(await js(`document.querySelector('.layer-row.is-selected')?.dataset.id`), upperId, 'the selected picture is marked')
    await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '[', code: 'BracketLeft', ctrlKey: true, bubbles: true, cancelable: true })); true`)
    await waitFor(async () => JSON.stringify(await layerRows()) === JSON.stringify([lowerId, upperId]), 'Ctrl+[ did not send the picture back')
    assert.deepEqual(await stackOrder(), [upperId, lowerId], 'the preview restacks with it')
    assert.equal(await count('.track-video'), 3, 'no extra track is left behind')
    assert.ok(await js(`document.querySelector('.layer-row[data-id=${JSON.stringify(upperId)}] [aria-label^="Send"]').disabled`), 'the bottom layer cannot go lower')
    await js(`document.querySelector('.layer-row[data-id=${JSON.stringify(upperId)}] [aria-label^="Bring"]').click()`)
    await waitFor(async () => JSON.stringify(await layerRows()) === JSON.stringify([upperId, lowerId]), 'the panel arrow did not bring it forward')
    const upperLayer = await rect(`.layer[data-id=${JSON.stringify(upperId)}]`)
    await js(`document.querySelector('.layer[data-id=${JSON.stringify(upperId)}]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${upperLayer.x + 5}, clientY: ${upperLayer.y + 5} }))`)
    await js(`Array.from(document.querySelectorAll('[role="menuitem"]')).find(button => button.textContent.startsWith('Send to back')).click()`)
    await waitFor(async () => JSON.stringify(await layerRows()) === JSON.stringify([lowerId, upperId]), 'Send to back from the preview menu did not work')
    for (let n = 0; n < 3; n++) await click('[aria-label="Undo edit"]')
    assert.deepEqual(await layerRows(), [upperId, lowerId], 'undo restores the order')
    await click('[aria-label="Undo edit"]')
    assert.equal((await clipsOn('.clip-video')).find(clip => clip.track === 1).start, stacked.start, 'and the slide')

    // Dragging the top clip up onto the spare V3 doesn't open yet another track: it stays on V2.
    const v3Row = await rect('.track-video[data-track="2"]')
    const topClip = await rect('.track-video[data-track="1"] .clip-video')
    await dragXY('.track-video[data-track="1"] .clip-video', 0, v3Row.y + v3Row.height / 2 - (topClip.y + topClip.height / 2))
    assert.equal(await count('.track-video[data-track="1"] .clip-video'), 1, 'the top clip stays one above the rest')
    assert.equal(await count('.track-video'), 3, 'no extra empty tracks pile up')
    // Leapfrogging: alternately lift the lower clip above the other. The two clips swap places and the
    // timeline stays at V1, V2 and one spare, however many times it's done.
    for (let hop = 0; hop < 4; hop++) {
      const lower = await rect('.track-video[data-track="0"] .clip-video')
      const spare = await rect('.track-video[data-track="2"]')
      await dragXY('.track-video[data-track="0"] .clip-video', 0, spare.y + spare.height / 2 - (lower.y + lower.height / 2))
      assert.equal(await count('.track-video'), 3, `leapfrog ${hop + 1}: still V1, V2 and one spare`)
      assert.equal(await count('.track-video[data-track="0"] .clip-video'), 1)
      assert.equal(await count('.track-video[data-track="1"] .clip-video'), 1)
    }
    for (let hop = 0; hop < 4; hop++) await click('[aria-label="Undo edit"]')

    // Snapping: drag the V2 clip back near the end of the V1 clip and it snaps exactly.
    const v1Clip = (await clipsOn('.clip-video')).find(clip => clip.track === 0)
    const v1End = v1Clip.start + v1Clip.out - v1Clip.in
    const stackedBox = await rect('.track-video[data-track="1"] .clip-video')
    const offset = (v1End - stacked.start) * await pps() + 5
    await drag('.track-video[data-track="1"] .clip-video', offset)
    const snapped = (await clipsOn('.clip-video')).find(clip => clip.track === 1)
    assert.ok(Math.abs(snapped.start - v1End) < 0.001, `clip start snaps to the neighbour's end: ${snapped.start} vs ${v1End}`)
    void stackedBox

    // Ctrl+wheel zoom keeps the frame under the cursor fixed.
    const fraction = x => js(`(() => { const r = document.querySelector('.timeline-content').getBoundingClientRect(); return (${x} - r.left) / r.width })()`)
    const zoomView = await rect('.timeline-viewport')
    const ax = zoomView.x + zoomView.width * 0.6, ay = zoomView.y + 40
    const before = await fraction(ax)
    for (let i = 0; i < 5; i++) await bounded(contents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseWheel', x: ax, y: ay, deltaX: 0, deltaY: -120, modifiers: 2 }), 'wheel')
    await frames()
    assert.ok(Math.abs(await fraction(ax) - before) < 0.003, 'wheel zoom drifted')
    assert.ok(await count('.timeline-tick') > 1, 'ruler shows ticks')
    await click('.timeline-zoom')
    await frames()

    // Zoom out past fit: the strip stays full width and shows more empty timeline; Fit comes back.
    const fitSpan = await span()
    const fitWidth = (await rect('.timeline-content')).width
    for (let i = 0; i < 12; i++) await click('[aria-label="Zoom out"]')
    await frames()
    assert.equal(await js(`document.querySelector('.timeline-zoom').textContent`), '0.25×')
    assert.ok(Math.abs(await span() - fitSpan * 4) < 0.01, `zoomed out to 0.25× shows four times the range: ${await span()} vs ${fitSpan}`)
    assert.ok(Math.abs((await rect('.timeline-content')).width - fitWidth) < 2, 'the strip still fills the viewport')
    assert.ok(await js(`document.querySelector('[aria-label="Zoom out"]').disabled`), 'zoom out stops at 0.25×')
    await click('.timeline-zoom')
    await frames()
    assert.ok(Math.abs(await span() - fitSpan) < 0.01, 'Fit returns to the clips plus headroom')

    // Marquee across both video tracks, delete, undo.
    const content = await rect('.timeline-content')
    const v3 = await rect('.track-video[data-track="2"]')
    const v1Row = await rect('.track-video[data-track="0"]')
    await input('mousePressed', content.x + content.width - 8, v3.y + 4, 1)
    for (let step = 1; step <= 6; step++) { await input('mouseMoved', content.x + content.width - 8 - (content.width - 40) * step / 6, v3.y + 4 + (v1Row.y + v1Row.height - 4 - v3.y - 4) * step / 6, 1); await pause(16) }
    await input('mouseReleased', content.x + 32, v1Row.y + v1Row.height - 4)
    assert.equal(await count('.clip-video.is-selected'), 2, 'marquee selects clips on both tracks')
    await click('[aria-label="Remove clip"]')
    assert.equal((await ranges()).length, 0)
    // An emptied timeline offers the way back in, as the empty screen did.
    assert.equal(await count('.preview-empty [aria-label="Import media"]'), 1, 'removing the last clip brings back the import prompt')
    // Hit-tested, not just present: the frame's layer box must not sit on top of it.
    assert.ok(await js(`(() => { const button = document.querySelector('.preview-empty [aria-label="Import media"]'); const r = button.getBoundingClientRect(); return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })()`), 'the import prompt is covered and cannot be clicked')
    await click('[aria-label="Undo edit"]')
    assert.equal((await ranges()).length, 2)
    assert.equal(await count('.preview-empty'), 0, 'the prompt leaves once there are clips again')

    // Audio tracks: drop onto A1 and A2, move between them, trim, mute the track.
    await click('[aria-label="Import media"]')
    await waitFor(() => js('document.querySelectorAll(".media-asset").length === 3'), 'Media pool did not import video and audio')
    await poolDrop(1, '.track-audio[data-track="0"]')
    assert.equal(await count('.clip-audio'), 1, 'audio can be dropped onto A1')
    assert.equal(await count('.track-audio'), 2, 'A2 appears as the spare audio track')
    await poolDrop(1, '.track-audio[data-track="1"]', 0.3)
    assert.equal(await count('.track-audio[data-track="1"] .clip-audio'), 1, 'a second audio clip lands on A2')
    assert.equal(await count('.track-audio'), 3)
    const a1 = await rect('.track-audio[data-track="0"]')
    const a2Clip = await rect('.track-audio[data-track="1"] .clip-audio')
    await dragXY('.track-audio[data-track="1"] .clip-audio', 0, a1.y + a1.height / 2 - (a2Clip.y + a2Clip.height / 2))
    assert.equal(await count('.track-audio[data-track="0"] .clip-audio'), 2, 'audio clips can move between tracks')
    await click('[aria-label="Undo edit"]')
    assert.equal(await count('.track-audio[data-track="1"] .clip-audio'), 1)
    const audioBefore = (await clipsOn('.track-audio[data-track="1"] .clip-audio'))[0]
    await drag('.track-audio[data-track="1"] .clip-audio', 40)
    assert.ok((await clipsOn('.track-audio[data-track="1"] .clip-audio'))[0].start > audioBefore.start, 'audio can be moved on its track')
    await drag('.track-audio[data-track="1"] .clip-audio .clip-trim.end', -40)
    assert.ok((await clipsOn('.track-audio[data-track="1"] .clip-audio'))[0].out < audioBefore.out, 'audio edges can be trimmed')
    await click('[aria-label="Mute track A1"]')
    assert.equal(await count('.track-audio[data-track="0"].is-disabled'), 1)
    await click('[aria-label="Unmute track A1"]')

    // Video tracks mute too: the picture stays, its sound goes.
    await click('[aria-label="Mute track V1"]')
    await waitFor(() => js('document.querySelectorAll(".layer video").length > 0 && Array.from(document.querySelectorAll(".layer video")).every(v => v.muted)'), 'muting V1 did not silence its video')
    assert.equal(await count('.track-video[data-track="0"].is-disabled'), 0, 'a muted video track still shows')
    await click('[aria-label="Unmute track V1"]')
    await waitFor(() => js('Array.from(document.querySelectorAll(".layer video")).every(v => !v.muted)'), 'unmuting V1 did not restore its sound')

    // Each track has its own level: the header shows it in dB and its popover sets it.
    await click('[aria-label="Track A1 volume"]')
    await waitFor(() => js('Boolean(document.querySelector(".track-level-popover"))'), 'the track volume popover did not open')
    await js(`(() => { const slider = document.querySelector('.track-level-slider'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '-6'); slider.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await waitFor(() => js('document.querySelector(\'[aria-label="Track A1 volume"]\').textContent === "−6"'), 'the A1 header does not show its new level')
    await waitFor(() => js('Array.from(document.querySelectorAll(".track-audio[data-track=\'0\'] audio")).every(a => Math.abs(a.volume - 0.501) < 0.01)'), 'the A1 preview is not turned down')
    assert.ok(await js('Array.from(document.querySelectorAll(".track-audio[data-track=\'1\'] audio")).every(a => a.volume === 1)'), 'A2 keeps its level')
    exported = null
    await js(`Array.from(document.querySelectorAll('.export-panel .prop-segment button')).find(button => button.textContent === 'MP4').click()`)
    await js(`Array.from(document.querySelectorAll('.export-panel button')).find(button => /Export MP4/.test(button.textContent)).click()`)
    await waitFor(() => exported, 'export with a track level was not requested')
    assert.ok(Math.abs(exported.trackVolumes.a0 - 0.501) < 0.01, `the track level goes to the export: ${JSON.stringify(exported.trackVolumes)}`)
    await click('.track-level-popover .track-level-value')
    await waitFor(() => js('document.querySelector(\'[aria-label="Track A1 volume"]\').textContent === "0"'), 'reset did not return A1 to 0 dB')
    await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); true`)
    await waitFor(async () => await count('.track-level-popover') === 0, 'Escape did not close the track volume popover')

    // Pool delete cascades to the timeline (confirm is auto-accepted) and undoes as one step.
    const audioClipsBefore = await count('.clip-audio')
    const poolBefore = await count('.media-asset')
    await js(`document.querySelectorAll('.media-asset')[1].querySelector('.media-asset-remove').click()`)
    assert.equal(await count('.media-asset'), poolBefore - 1, 'the asset leaves the pool')
    assert.equal(await count('.clip-audio'), 0, 'its clips leave the timeline')
    await click('[aria-label="Undo edit"]')
    assert.equal(await count('.media-asset'), poolBefore, 'undo restores the asset')
    assert.equal(await count('.clip-audio'), audioClipsBefore, 'and its clips')

    // Rename a pool asset: the timeline labels follow, and it is one undo step.
    await js(`document.querySelectorAll('.media-asset')[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 60, clientY: 200 }))`)
    await js(`Array.from(document.querySelectorAll('[role="menuitem"]')).find(button => button.textContent.startsWith('Rename')).click()`)
    await waitFor(() => js('Boolean(document.querySelector(".media-asset-rename"))'), 'rename field did not open')
    await setInput('.media-asset-rename', 'intro shot')
    await js(`document.querySelector('.media-asset-rename').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`)
    await waitFor(() => js('document.querySelectorAll(".media-asset")[0].textContent.includes("intro shot")'), 'pool tile was not renamed')
    assert.ok((await js(`Array.from(document.querySelectorAll('.clip-video .clip-name'), n => n.textContent)`)).some(text => text.includes('intro shot')), 'timeline clips show the new name')
    await click('[aria-label="Undo edit"]')
    assert.ok(!(await js('document.querySelectorAll(".media-asset")[0].textContent')).includes('intro shot'), 'rename is undoable')
    await click('[aria-label="Redo edit"]')

    // Toolbar stays compact; the inspector holds the selected clip's properties, then compression and export.
    const toolbar = await rect('.timeline-toolbar')
    assert.ok(toolbar.height < 40, 'editing controls should stay compact')
    assert.equal(await js('document.querySelectorAll(".timeline-editor input").length'), 0)
    const headings = await js(`Array.from(document.querySelectorAll('.inspector-heading .section-title'), h => h.textContent)`)
    assert.equal(headings[headings.length - 1], 'Export')
    assert.ok(!headings.includes('Compression'), 'compression is part of export')

    // Crop and transform live on the timeline toolbar as compact strips.
    const toolButton = label => `Array.from(document.querySelectorAll('.tool-button')).find(button => button.textContent === '${label}')`
    await js(`${toolButton('Crop')}.click()`)
    await waitFor(() => js('Boolean(document.querySelector(".tool-strip .tool-strip-tag.is-crop") && document.querySelector(".crop-box"))'), 'crop strip did not open')
    await js(`Array.from(document.querySelectorAll('.tool-segment button')).find(button => button.textContent === '1:1').click()`)
    await waitFor(() => js('(() => { const r = document.querySelector(".crop-box").getBoundingClientRect(); return Math.abs(r.width - r.height) < 2 })()'), '1:1 crop is not square')
    assert.equal(await js('document.querySelector(".crop-overlay-layer").classList.contains("is-passive")'), false)
    await js(`${toolButton('Crop')}.click()`)
    assert.ok(await js('document.querySelector(".crop-overlay-layer").classList.contains("is-passive")'), 'closed crop tool lets clicks through')
    assert.ok(await js(`${toolButton('Crop')}.classList.contains('has-crop')`), 'crop button marks an applied crop')
    await js(`${toolButton('Crop')}.click()`)
    await js(`Array.from(document.querySelectorAll('.tool-chip')).find(button => button.textContent === 'Reset').click()`)
    await waitFor(() => js('!document.querySelector(".crop-box")'), 'crop reset did not clear the crop')

    // Crop just one cut: C opens the crop box, C again gives it to the selected clip alone. Undo puts it back.
    const cutClip = (await clipsOn('.track-video[data-track="0"] .clip-video'))[0]
    const cutId = await js(`document.querySelector('.track-video[data-track="0"] .clip-video').dataset.id`)
    await seekTo((cutClip.start + 0.2) / await span())
    const cutBox = await rect('.track-video[data-track="0"] .clip-video')
    await clickAt(cutBox.x + 12, cutBox.y + cutBox.height / 2)
    const pressC = () => js(`document.activeElement && document.activeElement.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', bubbles: true, cancelable: true })); true`)
    await pressC()
    await waitFor(() => js('Boolean(document.querySelector(".crop-box"))'), 'C did not open the crop box')
    assert.ok(await js(`Boolean(Array.from(document.querySelectorAll('.tool-chip')).find(button => button.textContent.startsWith('Crop clip')))`), 'the crop strip offers to crop just the clip')
    await js(`Array.from(document.querySelectorAll('.tool-segment button')).find(button => button.textContent === '1:1').click()`)
    await pressC()
    await waitFor(() => js(`Boolean(document.querySelector('.clip[data-id=${JSON.stringify(cutId)}] .clip-flag'))`), 'the clip was not cropped on its own')
    assert.ok(await js('!document.querySelector(".crop-box")'), 'the frame crop is handed over, not kept for the whole export')
    const shown = await js(`(() => { const layer = document.querySelector('.layer[data-id=${JSON.stringify(cutId)}]'); const picture = layer.querySelector('.layer-picture').getBoundingClientRect(); const media = layer.querySelector('.layer-video').getBoundingClientRect(); return { picture: picture.width / picture.height, zoom: media.width / picture.width } })()`)
    assert.ok(Math.abs(shown.picture - 1) < 0.02, `the cut now shows the square crop filling the frame height: ${JSON.stringify(shown)}`)
    assert.ok(shown.zoom > 1.5, 'only the cropped part of the source shows')
    exported = null
    await js(`Array.from(document.querySelectorAll('.export-panel .btn-primary')).find(button => button.textContent.includes('Export')).click()`)
    await waitFor(() => exported, 'export with a cropped cut was not requested')
    assert.equal(exported.crop.enabled, false, 'the export frame is not cropped')
    const croppedCut = exported.clips.find(clip => clip.id === cutId)
    assert.ok(croppedCut.crop && Math.abs(croppedCut.crop.width * 320 - croppedCut.crop.height * 180) < 2, `the cut exports with its square crop: ${JSON.stringify(croppedCut.crop)}`)
    assert.equal(exported.clips.filter(clip => clip.crop).length, 1, 'only that cut is cropped')
    await click('[aria-label="Undo edit"]')
    await waitFor(() => js(`!document.querySelector('.clip[data-id=${JSON.stringify(cutId)}] .clip-flag')`), 'undo did not uncrop the clip')
    assert.ok(await js('Boolean(document.querySelector(".crop-box"))'), 'undo brings the crop box back')
    await click('[aria-label="Redo edit"]')
    await waitFor(() => js(`Boolean(document.querySelector('.clip[data-id=${JSON.stringify(cutId)}] .clip-flag'))`), 'redo did not crop it again')
    assert.ok(await js('!document.querySelector(".crop-box")'))
    await click('[aria-label="Undo edit"]')
    await waitFor(() => js('Boolean(document.querySelector(".crop-box"))'), 'undo again')
    await js(`${toolButton('Crop')}.classList.contains('is-on') || ${toolButton('Crop')}.click()`)
    await js(`Array.from(document.querySelectorAll('.tool-chip')).find(button => button.textContent === 'Reset').click()`)
    await waitFor(() => js('!document.querySelector(".crop-box")'), 'crop reset did not clear the crop')
    await js(`${toolButton('Crop')}.classList.contains('is-on') && ${toolButton('Crop')}.click()`)

    // Zoom: Z opens the zoom tool on the selected clip; drag a box on its picture, pick a style.
    await seekTo((cutClip.start + 0.2) / await span())
    const cutRow = await rect('.track-video[data-track="0"] .clip-video')
    await clickAt(cutRow.x + 12, cutRow.y + cutRow.height / 2)
    await js(`document.activeElement && document.activeElement.blur(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', bubbles: true, cancelable: true })); true`)
    await waitFor(() => js('Boolean(document.querySelector(".zoom-overlay"))'), 'Z did not open the zoom tool')
    const zoomArea = await settled('.zoom-overlay') // the zoom strip opening shrinks the preview a frame later
    const at = (fx, fy) => ({ x: zoomArea.x + zoomArea.width * fx, y: zoomArea.y + zoomArea.height * fy })
    const boxFrom = at(0.25, 0.25), boxTo = at(0.75, 0.6)
    await input('mouseMoved', boxFrom.x, boxFrom.y)
    await input('mousePressed', boxFrom.x, boxFrom.y, 1)
    for (let step = 1; step <= 6; step++) { await input('mouseMoved', boxFrom.x + (boxTo.x - boxFrom.x) * step / 6, boxFrom.y + (boxTo.y - boxFrom.y) * step / 6, 1); await pause(16) }
    await input('mouseReleased', boxTo.x, boxTo.y)
    await waitFor(() => js(`Boolean(Array.from(document.querySelectorAll('.clip[data-id=${JSON.stringify(cutId)}] .clip-flag')).find(flag => flag.textContent === 'Zoom'))`), 'drawing a box did not add a zoom')
    assert.equal(await js('document.querySelector(".zoom-label").textContent'), '2.0×', 'the box keeps the shape of the picture: the larger side wins')
    await js(`Array.from(document.querySelectorAll('[aria-label="Zoom style"] button')).find(button => button.textContent === 'Push in').click()`)
    exported = null
    await js(`Array.from(document.querySelectorAll('.export-panel .btn-primary')).find(button => button.textContent.includes('Export')).click()`)
    await waitFor(() => exported, 'export with a zoom was not requested')
    const zoomed = exported.clips.find(clip => clip.id === cutId).zoom
    assert.ok(zoomed && zoomed.style === 'in' && Math.abs(zoomed.x - 0.25) < 0.01 && Math.abs(zoomed.y - 0.25) < 0.01 && Math.abs(zoomed.size - 0.5) < 0.01, `the cut exports with its zoom: ${JSON.stringify(zoomed)}`)
    await js(`Array.from(document.querySelectorAll('.tool-chip')).find(button => button.textContent === 'Done').click()`)
    await waitFor(() => js('!document.querySelector(".zoom-overlay")'), 'Done did not close the zoom tool')
    const zoomTransform = () => js(`document.querySelector('.layer[data-id=${JSON.stringify(cutId)}] .layer-zoom').style.transform`)
    await seekTo((cutClip.start + (cutClip.out - cutClip.in) * 0.9) / await span())
    await waitFor(async () => /scale\(1\.[5-9]/.test(await zoomTransform()), 'the preview does not push in')
    for (let n = 0; n < 2; n++) await click('[aria-label="Undo edit"]')
    await waitFor(() => js(`!Array.from(document.querySelectorAll('.clip[data-id=${JSON.stringify(cutId)}] .clip-flag')).some(flag => flag.textContent === 'Zoom')`), 'undo did not remove the zoom')
    assert.equal(await zoomTransform(), '', 'and the picture is whole again')

    // Export carries the free-form clips and the project frame.
    exported = null
    await js(`Array.from(document.querySelectorAll('.export-panel .btn-primary')).find(button => button.textContent.includes('Export')).click()`)
    await waitFor(() => exported, 'Export was not requested')
    assert.equal(exported.clips.length, 2 + audioClipsBefore)
    assert.deepEqual(exported.project, { width: 320, height: 180, fps: 30 })
    assert.ok(exported.clips.every(clip => typeof clip.track === 'number' && typeof clip.timelineStart === 'number'))

    // Size check and invalidation.
    await js(`Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Get exact').click()`)
    await waitFor(() => js('document.querySelector(".export-metric-card").textContent.includes("exact")'), 'Measured size was not displayed')
    await js(`document.querySelector('.speed-select').value = '2'; document.querySelector('.speed-select').dispatchEvent(new Event('change', { bubbles:true }))`)
    assert.ok(!(await js('document.querySelector(".export-metric-card").textContent')).includes('exact'), 'changing settings invalidates a measured size')

    // The canvas can be changed after import; export follows it.
    await click('.canvas-button')
    await waitFor(() => js('Boolean(document.querySelector(".canvas-popover"))'), 'canvas menu did not open')
    await js(`Array.from(document.querySelectorAll('.canvas-popover button')).find(button => button.textContent.includes('Square')).click()`)
    await waitFor(() => js('!document.querySelector(".canvas-popover") && document.querySelector(".canvas-button").textContent.includes("1:1")'), 'canvas did not switch to square')
    exported = null
    await js(`Array.from(document.querySelectorAll('.export-panel .btn-primary')).find(button => button.textContent.includes('Export')).click()`)
    await waitFor(() => exported, 'Export was not requested after canvas change')
    assert.deepEqual(exported.project, { width: 1080, height: 1080, fps: 30 })
    await click('.canvas-button')
    await setInput('.canvas-custom input[aria-label="Canvas width"]', '320')
    await setInput('.canvas-custom input[aria-label="Canvas height"]', '180')
    await js(`document.querySelector('.canvas-custom .tool-chip').click()`)
    await waitFor(() => js('document.querySelector(".canvas-button").textContent.includes("16:9")'), 'custom canvas size did not apply')

    // Preview renders a short window of the real export and plays it in a popup.
    await js(`Array.from(document.querySelectorAll('.export-panel button')).find(button => button.textContent.includes('Preview')).click()`)
    await waitFor(() => js('Boolean(document.querySelector(".preview-modal video"))'), 'preview popup did not open')
    assert.equal(previewed.mode, 'video')
    assert.deepEqual(previewed.project, { width: 320, height: 180, fps: 30 })
    const previewEnd = Math.max(...previewed.clips.map(c => c.timelineStart + c.endSeconds - c.startSeconds))
    assert.ok(previewed.clips.length > 0 && previewEnd / (previewed.playbackRate ?? 1) <= 5.01, `preview plays for at most 5 s: ${previewEnd} at ${previewed.playbackRate}×`)
    assert.ok((await js('document.querySelector(".preview-modal").textContent')).includes('320 × 180'))
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await waitFor(() => js('!document.querySelector(".preview-modal")'), 'Escape did not close the preview')

    // A failed download shows only the reason, not Electron's "Error invoking remote method" wrapper.
    await setInput('.link-box-input', 'https://x.com/hidden/status/1')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'the link dialog did not open')
    await js(`document.querySelector('.link-modal button.link-choice').click()`)
    await waitFor(() => js('Boolean(document.querySelector(".link-box-error"))'), 'the download error was not shown')
    assert.equal(await js('document.querySelector(".link-box-error").textContent'), 'That post is hidden.', 'download errors drop the IPC wrapper')

    // Paste a link: a dialog asks whether to edit it or convert it. Into the pool, it lands at the end of V1;
    // GIF goes straight to the converted-links folder.
    const beforeLink = (await ranges()).length
    const endBefore = await timelineEnd()
    await setInput('.link-box-input', 'https://x.com/someone/status/1')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'the link dialog did not open')
    assert.ok((await js('document.querySelector(".link-modal").textContent')).includes('x.com'), 'the dialog names the site')
    assert.equal(await js('document.activeElement && document.activeElement.textContent.includes("Add to media pool")'), true, 'Enter picks the media pool')
    await js(`document.querySelector('.link-modal button.link-choice').click()`)
    await waitFor(async () => (await ranges()).length === beforeLink + 1, 'the downloaded video was not added to the timeline')
    const linkClip = (await clipsOn('.clip-video')).find(clip => clip.track === 0 && Math.abs(clip.start - endBefore) < 0.01)
    assert.ok(linkClip, 'the link lands at the end of V1')
    exported = null
    // Convert to GIF: a name step, where a blank name keeps the generic download name.
    await setInput('.link-box-input', 'https://youtu.be/abc')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-choice-go"))'), 'the link dialog did not open')
    await js(`Array.from(document.querySelectorAll('.link-choice-formats button')).find(button => button.textContent.includes('GIF')).click()`)
    await click('.link-choice-go')
    await waitFor(() => js('Boolean(document.querySelector(".link-name-step"))'), 'GIF did not ask for a name')
    assert.equal(await js('document.activeElement === document.querySelector(".link-name-input")'), true, 'the name field is focused')
    assert.ok((await js('document.querySelector(".link-name-folder").textContent')).includes(path.join(work, 'converted')), 'GIFs show the converted-links folder')
    assert.equal(await count('.link-name-change'), 0, 'GIF folders are not chosen here')
    assert.equal(exported, null, 'nothing is downloaded before the name is confirmed')
    await click('.link-name-save')
    await waitFor(() => exported, 'Quick GIF export was not requested')
    assert.equal(exported.mode, 'gif')
    assert.equal(path.basename(exported.outputPath), 'clip2.gif', 'a blank name keeps the generic name')
    assert.equal(path.dirname(exported.outputPath), path.join(work, 'converted'), 'conversions go to their own folder, no save dialog')
    assert.deepEqual(exported.clips.map(clip => [clip.startSeconds, clip.endSeconds]), [[0, 2]], 'the whole downloaded clip becomes the GIF')
    assert.equal((await ranges()).length, beforeLink + 1, 'quick GIF does not touch the timeline')
    assert.ok(!(await js('Array.from(document.querySelectorAll(".media-asset"), a => a.textContent).join()')).includes('clip2'), 'a conversion does not land in the media pool')
    await waitFor(() => discarded.some(file => file.endsWith('download2.mp4')), 'the converted download was not deleted')

    // A conversion's result never offers to delete the project's own downloads.
    // A conversion ends on a splash naming the file, with a button that shows it in Finder / Explorer.
    await waitFor(() => js('Boolean(document.querySelector(".converted-modal"))'), 'no splash after the GIF')
    assert.equal(await js('document.querySelector(".converted-name").textContent'), 'clip2.gif')
    assert.equal(await count('.result-panel'), 0, 'the right panel stays clear')
    const revealButton = `document.querySelector('.converted-actions .btn-primary')`
    assert.match(await js(`${revealButton}.textContent`), /^Show in (Explorer|Finder|folder)$/)
    assert.equal(await js(`document.activeElement === ${revealButton}`), true, 'Enter shows the file')
    await js(`${revealButton}.click()`)
    await waitFor(() => revealed.length === 1, 'the file was not shown')
    assert.equal(revealed[0], exported.outputPath, 'it shows the converted file itself')
    assert.equal(await count('.converted-modal'), 0, 'the splash closes')
    assert.equal(await count('.cleanup-prompt'), 0, 'a conversion does not offer to delete pool downloads')

    // After a project export, the result panel offers to delete the (temporary) link downloads.
    exported = null
    await js(`Array.from(document.querySelectorAll('.export-panel .btn-primary')).find(button => button.textContent.includes('Export')).click()`)
    await waitFor(() => exported && exported.mode !== 'gif', 'project export was not requested')
    await waitFor(() => js('Boolean(document.querySelector(".cleanup-prompt"))'), 'no cleanup prompt after export')
    assert.ok((await js('document.querySelector(".cleanup-prompt").textContent')).includes('Delete 1 downloaded clip?'), 'only the pool download is offered for deletion')
    const poolWithDownloads = await js('document.querySelectorAll(".media-asset").length')
    await js(`document.querySelector('.cleanup-prompt .btn-danger').click()`)
    await waitFor(() => discarded.length === 2, `downloads were not discarded: ${JSON.stringify(discarded)}`)
    assert.ok(discarded.every(isDownload), 'only downloaded files are discarded')
    assert.equal(await js('document.querySelectorAll(".media-asset").length'), poolWithDownloads - 1, 'downloads leave the pool')
    assert.equal((await ranges()).length, beforeLink, 'the downloaded clip leaves the timeline')
    await click('[aria-label="Undo edit"]')
    assert.ok(!(await js('Array.from(document.querySelectorAll(".media-asset"), a => a.textContent).join()')).includes('clip1'), 'undo cannot bring back a deleted download')

    // Removing a download from the pool deletes its file too.
    discarded = []
    await setInput('.link-box-input', 'https://soundcloud.com/someone/track')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'the link dialog did not open')
    await js(`document.querySelector('.link-modal button.link-choice').click()`)
    await waitFor(async () => (await js('document.querySelectorAll(".media-asset").length')) === poolWithDownloads, 'third download not added')
    await js(`window.confirm = () => true; document.querySelector('[aria-label="Remove clip3 from pool"]').click()`)
    await waitFor(() => discarded.length === 1 && discarded[0].endsWith('download3.mp4'), `removing a download did not delete it: ${JSON.stringify(discarded)}`)

    // Convert and save: you name the file; MP4/GIF go to the converted-links folder, MP3s to the MP3 folder.
    await js(`document.querySelector('.export-result .btn-ghost, .result-panel .btn-ghost') && document.querySelector('.export-result .btn-ghost, .result-panel .btn-ghost').click(); true`)
    const timelineBefore = (await ranges()).length
    // Convert to MP4 with a name: auto-saves to the converted-links folder under that name.
    exported = null
    await setInput('.link-box-input', 'https://youtu.be/named')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'the link dialog did not open')
    await js(`document.querySelector('.link-choice-go').click()`)
    await waitFor(() => js('Boolean(document.querySelector(".link-name-step"))'), 'Save as did not ask for a name')
    await setInput('.link-name-input', 'funny cat.MP4')
    await js(`document.querySelector('.link-name-input').form.requestSubmit()`)
    await waitFor(() => exported, 'named MP4 was not requested')
    assert.equal(exported.outputPath, path.join(work, 'converted', 'funny cat.mp4'))
    await waitFor(() => js('document.querySelector(".converted-name")?.textContent === "funny cat.mp4"'), 'no splash for the named MP4')
    await js(`Array.from(document.querySelectorAll('.converted-actions button')).find(button => button.textContent === 'Done').click()`)
    await waitFor(() => js('!document.querySelector(".converted-modal")'), 'Done did not close the splash')

    // Escape on the name step closes the dialog without downloading.
    exported = null
    await setInput('.link-box-input', 'https://soundcloud.com/someone/other')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'the link dialog did not open')
    await js(`document.querySelector('.link-choice-go').click()`)
    await waitFor(() => js('Boolean(document.querySelector(".link-name-step"))'), 'no name step')
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await waitFor(() => js('!document.querySelector(".link-modal")'), 'Escape did not close the name step')
    assert.equal(exported, null)

    // MP3: choose a folder (remembered), name it, save there.
    await setInput('.link-box-input', 'https://soundcloud.com/someone/other')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'the link dialog did not reopen')
    await js(`Array.from(document.querySelectorAll('[aria-label="Convert to"] button')).find(b => b.textContent === 'MP3').click()`)
    await js(`document.querySelector('.link-choice-go').click()`)
    await waitFor(() => js('Boolean(document.querySelector(".link-name-change"))'), 'MP3 offers no folder choice')
    await js(`document.querySelector('.link-name-change').focus(); document.querySelector('.link-name-change').click()`)
    await waitFor(() => settingsState.mp3OutputDir === path.join(work, 'music'), 'the MP3 folder was not remembered')
    await waitFor(async () => (await js('document.querySelector(".link-name-folder").textContent')).includes(path.join(work, 'music')), 'the new folder is not shown')
    await waitFor(() => js('document.activeElement === document.querySelector(".link-name-input")'), 'focus did not return to the name after choosing a folder')
    // "t" adds a text clip on the timeline; pressed anywhere in the dialog, it must not.
    const clipsBeforeKeys = await count('.clip')
    await js(`document.querySelector('.link-name-change').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true }))`)
    await pause(150)
    assert.equal(await count('.clip'), clipsBeforeKeys, 'keys pressed in the link dialog do not edit the timeline')
    await js(`document.querySelector('.link-name-input').focus()`)
    await setInput('.link-name-input', 'my song')
    await click('.link-name-save')
    await waitFor(() => exported, 'convert to MP3 was not requested')
    assert.equal(exported.mode, 'audio')
    assert.equal(exported.outputPath, path.join(work, 'music', 'my song.mp3'))
    await waitFor(() => js('document.querySelector(".converted-name")?.textContent === "my song.mp3"'), 'no splash for the MP3')
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await waitFor(() => js('!document.querySelector(".converted-modal")'), 'Escape did not close the splash')
    assert.equal(revealed.length, 1, 'Done and Escape do not open the folder')
    assert.ok(!/clip4|clip5/.test(await js('Array.from(document.querySelectorAll(".media-asset"), a => a.textContent).join()')), 'conversions never land in the media pool')
    assert.equal((await ranges()).length, timelineBefore, 'converting does not touch the timeline')

    // MP4 picked while the MP3 folder differs: the step says where a sound-only link would go. Back returns.
    await setInput('.link-box-input', 'https://soundcloud.com/someone/third')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'the link dialog did not open')
    await js(`Array.from(document.querySelectorAll('[aria-label="Convert to"] button')).find(b => b.textContent === 'MP4').click()`)
    await js(`document.querySelector('.link-choice-go').click()`)
    await waitFor(() => js('Boolean(document.querySelector(".link-name-step"))'), 'no name step')
    assert.ok((await js('document.querySelector(".link-name-step").textContent')).includes(path.join(work, 'music')), 'the MP4 step mentions where sound-only links go')
    await js(`document.querySelector('.link-name-back').click()`)
    await waitFor(() => js('Boolean(document.querySelector(".link-choice-go"))'), 'Back did not return to the choices')
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`)
    await waitFor(() => js('!document.querySelector(".link-modal")'), 'Escape did not close the dialog')

    // Clip properties: split a clip, give one piece its own speed and gain; the other piece is untouched.
    {
      const pieceSelector = '.track-video[data-track="0"] .clip-video'
      const before = await clipsOn(pieceSelector)
      const first = before[0]
      const firstBox = await js(`(() => { const c = Array.from(document.querySelectorAll('${pieceSelector}')).sort((a, b) => a.dataset.start - b.dataset.start)[0]; const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
      await clickAt(firstBox.x + firstBox.width * 0.25, firstBox.y + firstBox.height / 2)
      await seekTo((first.start + (first.out - first.in) / 2) / await span())
      await click('[aria-label="Split"]')
      await waitFor(async () => (await clipsOn(pieceSelector)).length === before.length + 1, 'split for clip properties failed')
      const pieces = await clipsOn(pieceSelector)
      const pieceBox = await js(`(() => { const c = Array.from(document.querySelectorAll('${pieceSelector}')).sort((a, b) => a.dataset.start - b.dataset.start)[0]; const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
      await clickAt(pieceBox.x + pieceBox.width / 2, pieceBox.y + pieceBox.height / 2)
      await waitFor(() => js('Boolean(document.querySelector(".clip-properties"))'), 'clip properties did not show for the selected piece')
      await js(`Array.from(document.querySelectorAll('[aria-label="Clip speed"] button')).find(b => b.textContent === '2×').click()`)
      await waitFor(() => js('Boolean(document.querySelector(".clip-speed"))'), 'no 2x badge on the clip')
      const widthAfter = await js(`(() => { const c = Array.from(document.querySelectorAll('${pieceSelector}')).sort((a, b) => a.dataset.start - b.dataset.start)[0]; return c.getBoundingClientRect().width })()`)
      assert.ok(Math.abs(widthAfter - pieceBox.width / 2) < 3, `a 2x piece is half as long on the timeline: ${pieceBox.width} -> ${widthAfter}`)
      assert.equal(await count('.clip-properties .clip-volume'), 0, 'a silent source offers no gain control')
      // Gain is per clip and works the same on audio-track clips (MP3, WAV…).
      const musicBox = await rect('.clip-audio')
      await clickAt(musicBox.x + Math.min(20, musicBox.width / 2), musicBox.y + musicBox.height / 2)
      await waitFor(() => js('Boolean(document.querySelector(".clip-properties .clip-volume"))'), 'no gain control for the audio clip')
      await js(`(() => { const slider = document.querySelector('.clip-volume'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '3'); slider.dispatchEvent(new Event('input', { bubbles: true })) })()`)
      await waitFor(() => js('document.querySelector(".clip-volume-value").textContent === "+3.0"'), 'gain did not change')
      // The boost reaches live playback through a Web Audio gain stage, and the file still loads.
      await waitFor(() => js('Array.from(document.querySelectorAll("audio")).some(a => a.dataset.gain === "1.413" && a.volume === 1)'), 'the preview is not boosted')
      assert.ok(await js('Array.from(document.querySelectorAll("audio")).every(a => !a.error)'), 'audio failed to load with CORS')
      // A layer mounts a second before its clip starts, so give a just-mounted video a moment to load.
      await waitFor(() => js('Array.from(document.querySelectorAll("video")).every(v => !v.error && v.readyState >= 1)'), 'video failed to load with CORS')
      exported = null
      await js(`Array.from(document.querySelectorAll('.export-panel .prop-segment button')).find(button => button.textContent === 'MP4').click()`)
      await js(`Array.from(document.querySelectorAll('.export-panel button')).find(button => /Export MP4/.test(button.textContent)).click()`)
      await waitFor(() => exported, 'export with a fast piece was not requested')
      const fastPiece = exported.clips.find(c => c.speed === 2)
      assert.ok(fastPiece, 'the piece exports with its speed')
      const louder = exported.clips.filter(c => c.kind === 'audio' && Math.abs(c.volume - 1.4125) < 0.01)
      assert.equal(louder.length, 1, `+3 dB is about 1.41x gain on exactly one audio clip: ${JSON.stringify(exported.clips.map(c => [c.kind, c.volume]))}`)
      assert.equal(exported.clips.filter(c => c.speed && c.speed !== 1).length, 1, 'only the selected piece changed')
      assert.equal(pieces.length, before.length + 1)
    }

    // Text: T adds a title at the playhead on its own track, edited from the strip and drawn in the preview.
    const key = (k, mods = {}) => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true, ...${JSON.stringify(mods)} })); true`)
    const setText = (selector, value, proto = 'HTMLTextAreaElement', event = 'input') => js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(${proto}.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true })) })()`)
    await js('document.activeElement && document.activeElement.blur(); true')
    await seekTo(0.1)
    await key('t')
    await waitFor(async () => await count('.clip-text') === 1 && await count('.text-strip-content') === 1, 'T did not add a text clip with its editor')
    assert.equal(await count('.track-text'), 2, 'one text row plus a spare')
    await setText('.text-strip-content', 'Hello DAXIL')
    await setText('.text-strip-font', 'serif', 'HTMLSelectElement', 'change')
    await waitFor(() => js('document.querySelector(".clip-text").textContent.includes("Hello DAXIL")'), 'text content did not reach the clip')
    await waitFor(async () => await count('.layer-text') === 1, 'text is not drawn in the preview')
    const textBefore = await rect('.layer-text')
    await dragXY('.layer-text', 30, -20)
    const textAfter = await rect('.layer-text')
    assert.ok(Math.abs(textAfter.x - textBefore.x - 30) < 3 && Math.abs(textAfter.y - textBefore.y + 20) < 3, `text drags in the preview: ${JSON.stringify([textBefore, textAfter])}`)

    fs.writeFileSync(path.join(root, 'out/editor-ui-text.png'), (await contents.capturePage()).toPNG())

    // Dragging near the canvas edge snaps the text to it and shows a guide until the drop.
    const frameBox = await js(`(() => { const r = document.querySelector('.frame-mask').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
    const snapFrom = await rect('.layer-text')
    const toLeft = frameBox.x + 4 - snapFrom.x
    const sx = snapFrom.x + snapFrom.width / 2, sy = snapFrom.y + snapFrom.height / 2
    await input('mouseMoved', sx, sy)
    await input('mousePressed', sx, sy, 1)
    for (let step = 1; step <= 8; step++) { await input('mouseMoved', sx + toLeft * step / 8, sy, 1); await pause(16) }
    await waitFor(async () => await count('.canvas-guide.is-vertical') === 1, 'no snap guide while dragging near the edge')
    await input('mouseReleased', sx + toLeft, sy)
    await waitFor(async () => await count('.canvas-guide') === 0, 'the guide stays after the drop')
    const textSnapped = await rect('.layer-text')
    assert.ok(Math.abs(textSnapped.x - frameBox.x) < 1.5, `text left edge snaps to the canvas edge: ${textSnapped.x} vs ${frameBox.x}`)
    await click('[aria-label="Undo edit"]')

    // Copy and paste: Ctrl+C / Ctrl+V puts a copy at the playhead, lifted clear of what is there.
    // Pastes go through Chromium's real paste (webContents.paste), reading the system clipboard.
    const paste = async () => { await js('document.activeElement && document.activeElement.blur(); true'); contents.paste(); await pause(60) }
    clipboard.clear()
    await js('document.activeElement && document.activeElement.blur(); true')
    await key('c', { ctrlKey: true })
    await pause(60)
    await paste()
    await waitFor(async () => await count('.clip-text') === 2, 'pasting text did not add a copy')
    const texts = await clipsOn('.clip-text')
    assert.deepEqual(texts.map(clip => clip.track).sort(), [0, 1], 'the overlapping copy goes up a track')
    const videosBefore = (await ranges()).length
    const videoBox = await rect('.clip-video')
    await clickAt(videoBox.x + videoBox.width / 2, videoBox.y + videoBox.height / 2)
    await key('x', { ctrlKey: true })
    await waitFor(async () => (await ranges()).length === videosBefore - 1, 'Ctrl+X did not cut the clip')
    await pause(60)
    await paste()
    await waitFor(async () => (await ranges()).length === videosBefore, 'Ctrl+V did not paste the cut clip')

    // Text goes to the export as images drawn by the renderer.
    exported = null
    await js(`Array.from(document.querySelectorAll('.export-panel .prop-segment button')).find(button => button.textContent === 'MP4').click()`)
    await js(`Array.from(document.querySelectorAll('.export-panel button')).find(button => /Export MP4/.test(button.textContent)).click()`)
    await waitFor(() => exported, 'export with text was not requested')
    const exportedTexts = exported.clips.filter(clip => clip.kind === 'text')
    assert.equal(exportedTexts.length, 2)
    assert.equal(exportedTexts[0].text.font, 'serif')
    assert.ok(exportedTexts.every(clip => /^data:image\/png;base64,/.test(exported.textImages[clip.id])), 'each text clip carries its PNG')

    // A picture imports as a five-second clip and previews as the image itself.
    nextImport = [logo]
    await click('[aria-label="Import media"]')
    const logoIndex = await (async () => { let index = -1; await waitFor(async () => (index = await js(`Array.from(document.querySelectorAll('.media-asset')).findIndex(a => a.textContent.includes('logo'))`)) >= 0, 'the PNG did not reach the pool'); return index })()
    assert.equal(await js(`document.querySelectorAll('.media-asset')[${logoIndex}].querySelectorAll('.media-asset-duration').length`), 0, 'a still picture shows no duration')
    assert.ok(await js(`document.querySelectorAll('.media-asset')[${logoIndex}].querySelector('.media-asset-thumb img').src.startsWith('safe-file://')`), 'the picture is its own thumbnail')
    const videosBeforeImage = (await ranges()).length
    await js(`document.querySelectorAll('.media-asset')[${logoIndex}].dispatchEvent(new MouseEvent('dblclick', { bubbles:true }))`)
    await waitFor(async () => (await ranges()).length === videosBeforeImage + 1, 'double-clicking the PNG did not append it')
    const imageClip = (await clipsOn('.clip-video')).sort((a, b) => b.start - a.start)[0]
    const videosBeforeImageRanges = await clipsOn('.clip-video')
    assert.deepEqual([imageClip.in, imageClip.out], [0, 5], 'a picture lands five seconds long')
    await seekTo((imageClip.start + 2.5) / await span())
    await waitFor(() => js(`Array.from(document.querySelectorAll('.layer img')).some(img => img.complete && img.naturalWidth === 100 && img.closest('.layer').style.visibility === 'visible')`), 'the picture is not shown in the preview')
    assert.equal(await count('.layer video[src*="logo"]'), 0, 'a picture is not played as video')
    nextImport = null

    // A picture on the system clipboard (a screenshot, "Copy image") pastes in at the playhead.
    const videosBeforePaste = (await ranges()).length
    clipboard.writeImage(nativeImage.createFromPath(logo))
    await paste()
    await waitFor(async () => (await ranges()).length === videosBeforePaste + 1, 'pasting a picture did not add a clip')
    assert.equal(pastedSaves.length, 1, 'the pasted picture was saved as a file')
    assert.equal(pastedSaves[0].type, 'image/png')
    const pastedMeta = spawnSync(require('ffprobe-static').path, ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', pastedSaves[0].file], { encoding: 'utf8' }).stdout.trim()
    assert.equal(pastedMeta, '100,100', 'the saved file is the copied picture')
    const pastedClip = (await clipsOn('.clip-video')).find(clip => !videosBeforeImageRanges.some(other => other.start === clip.start && other.track === clip.track && other.in === clip.in && other.out === clip.out))
    assert.ok(pastedClip && pastedClip.out === 5, `the pasted picture is a five-second clip: ${JSON.stringify(pastedClip)}`)
    // Plain text on the clipboard pastes nothing.
    clipboard.writeText('just words')
    await paste()
    assert.equal((await ranges()).length, videosBeforePaste + 1, 'plain text does not paste')

    // A GIF dragged from Google Images, as Chrome hands it over: the result's /imgres link, the
    // thumbnail's markup, no file. The full-size original is fetched and lands where it was dropped.
    const browserDrop = (selector, fraction, data) => js(`(() => {
      const transfer = new DataTransfer()
      for (const [type, value] of Object.entries(${JSON.stringify(data)})) transfer.setData(type, value)
      const lane = document.querySelector(${JSON.stringify(selector)}); const r = lane.getBoundingClientRect(); const x = r.left + r.width * ${fraction}, y = r.top + 8
      const overEvent = new DragEvent('dragover', { bubbles:true, cancelable:true, dataTransfer:transfer, clientX:x, clientY:y })
      lane.dispatchEvent(overEvent)
      lane.dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, dataTransfer:transfer, clientX:x, clientY:y }))
      return overEvent.defaultPrevented
    })()`)
    const original = 'https://media.tenor.com/abc/dance.gif'
    const imgres = `https://www.google.com/imgres?imgurl=${encodeURIComponent(original)}&imgrefurl=${encodeURIComponent('https://tenor.com/view/dance')}`
    const videosBeforeDrop = await clipsOn('.clip-video')
    const accepted = await browserDrop('.track-video[data-track="0"]', 0.6, { 'text/uri-list': imgres, 'text/html': '<img src="https://encrypted-tbn0.gstatic.com/images?q=tbn:abc">' })
    assert.ok(accepted, 'the timeline accepts a picture dragged from a browser')
    await waitFor(async () => (await clipsOn('.clip-video')).length === videosBeforeDrop.length + 1, 'the dropped GIF did not land on the timeline')
    assert.deepEqual(webFetches[0], { url: original, referrer: 'https://tenor.com/view/dance' }, 'the full-size original is fetched, not the thumbnail')
    const droppedClip = (await clipsOn('.clip-video')).find(clip => !videosBeforeDrop.some(other => other.start === clip.start && other.track === clip.track))
    assert.ok(droppedClip && droppedClip.track === 0, `the GIF lands on the track it was dropped on: ${JSON.stringify(droppedClip)}`)
    const dropTime = await js(`(() => { const lane = document.querySelector('.track-video[data-track="0"]').getBoundingClientRect(), content = document.querySelector('.timeline-content').getBoundingClientRect(); return (lane.left + lane.width * 0.6 - content.left) / content.width })()`) * await span()
    assert.ok(Math.abs(droppedClip.start - dropTime) < 0.75, `and where it was dropped: ${droppedClip.start} vs ${dropTime}`)
    // If the site refuses, the thumbnail's address is tried next.
    failWebFetch = original
    await browserDrop('.track-video[data-track="0"]', 0.05, { 'text/uri-list': imgres, 'text/html': '<img src="https://encrypted-tbn0.gstatic.com/images?q=tbn:abc">' })
    await waitFor(async () => (await clipsOn('.clip-video')).length === videosBeforeDrop.length + 2, 'a refused original did not fall back to the thumbnail')
    assert.deepEqual(webFetches.slice(1).map(fetched => fetched.url), [original, 'https://encrypted-tbn0.gstatic.com/images?q=tbn:abc'])
    failWebFetch = null
    // A plain link dropped anywhere asks what to do with it, like pasting one.
    await js(`(() => { const transfer = new DataTransfer(); transfer.setData('text/uri-list', 'https://youtu.be/dropped'); document.body.dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, dataTransfer:transfer })) })()`)
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'a dropped link did not open the link dialog')
    assert.ok((await js('document.querySelector(".link-modal").textContent')).includes('youtu'))
    await js(`document.querySelector('.link-modal [aria-label="Close"]').click()`)
    await waitFor(() => js('!document.querySelector(".link-modal")'), 'the link dialog did not close')
    // Undo both dropped GIFs so the rest of the run sees the timeline it expects.
    await click('[aria-label="Undo edit"]'); await click('[aria-label="Undo edit"]')
    await waitFor(async () => (await clipsOn('.clip-video')).length === videosBeforeDrop.length, 'undo did not remove the dropped GIFs')

    // With only sound left on the timeline, MP3 is the only format.
    if (!await count('.clip-audio')) {
      const musicIndex = await js(`Array.from(document.querySelectorAll('.media-asset')).findIndex(a => a.textContent.includes('music'))`)
      await poolDrop(musicIndex, '.track-audio')
      await waitFor(async () => await count('.clip-audio') > 0, 'music did not land on the timeline')
    }
    for (let guard = 0; await count('.clip-video, .clip-text'); guard++) {
      if (guard > 20) throw new Error('could not clear the visible clips')
      const box = await rect('.clip-video, .clip-text')
      await clickAt(box.x + Math.min(10, box.width / 2), box.y + box.height / 2)
      await key('Delete')
      await frames()
    }
    await waitFor(() => js(`Array.from(document.querySelectorAll('.export-panel .prop-segment button')).find(b => b.textContent === 'MP4').disabled`), 'MP4 is still offered for a sound-only timeline')
    assert.ok(await js(`Array.from(document.querySelectorAll('.export-panel .prop-segment button')).find(b => b.textContent === 'MP3').classList.contains('is-on')`))
    exported = null
    await js(`Array.from(document.querySelectorAll('.export-panel button')).find(button => /Export MP3/.test(button.textContent)).click()`)
    await waitFor(() => exported, 'sound-only export was not requested')
    assert.equal(exported.mode, 'audio')

    fs.writeFileSync(path.join(root, 'out/editor-ui.png'), (await contents.capturePage()).toPNG())
    // The light theme, one click away in the header, and remembered.
    await click('[aria-label="Light theme"]')
    await waitFor(() => js(`document.querySelector('.app-shell').dataset.theme === 'light' && localStorage.getItem('daxil-theme') === 'light'`), 'the light theme did not apply')
    await pause(400) // the colours fade over
    fs.writeFileSync(path.join(root, 'out/editor-ui-light.png'), (await contents.capturePage()).toPNG())
    console.log('UI PASS: rename, trim/undo/redo, split, cross-track drag, snapping, anchored zoom, marquee, audio tracks, pool delete cascade, slim inspector, export shape, size check, link import, quick GIF, canvas size, video preview, temporary downloads, link dialog (pool / convert), link naming, MP3 folder, conversion splash, clip properties (speed, gain), text overlays, canvas snapping, copy/paste, image clips, pasted pictures, browser drops, layer order, Layers panel, per-clip crop, zoom effect, rotation, corner/edge resize, sound-only MP3, timeline headroom, track cap')
    window.destroy()
    app.exit(0)
  } catch (error) {
    console.error(error)
    if (window) {
      fs.writeFileSync(path.join(root, 'out/editor-ui-failure.png'), (await window.webContents.capturePage()).toPNG())
      window.destroy()
    }
    app.exit(1)
  }
})
