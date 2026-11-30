// Drive the built app in an offscreen Electron window with footage made from the stills in
// scripts/showcase-media, and save the README screenshots to resources/showcase.
// Run with `npm run screenshots`. Paths on screen use a made-up home folder, never yours.
const { app, BrowserWindow, ipcMain, protocol } = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Readable } = require('node:stream')
const { spawnSync } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const outDir = path.join(root, 'resources', 'showcase')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'daxil-shots-'))
const ffmpeg = require('ffmpeg-static')
const WIDTH = 1440
const HEIGHT = 900

app.setPath('userData', path.join(work, 'profile'))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
protocol.registerSchemesAsPrivileged([{ scheme: 'safe-file', privileges: { secure: true, standard: true, stream: true, supportFetchAPI: true, corsEnabled: true } }])

function render(name, source, seconds, extra = []) {
  const file = path.join(work, name)
  const made = spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', source, '-t', String(seconds), ...extra, file], { encoding: 'utf8' })
  assert.equal(made.status, 0, made.stderr)
  return file
}

// A slow push-in over a still, like a drone or gimbal shot. The still is upscaled first so the
// zoom moves in sub-pixel steps instead of jittering.
function kenBurns(name, still, seconds, width, height, { zoom = 0.0005, pan = 'center' } = {}) {
  const file = path.join(work, name)
  const frames = seconds * 30
  const x = pan === 'left' ? `(iw-iw/zoom)*on/${frames}` : pan === 'right' ? `(iw-iw/zoom)*(1-on/${frames})` : 'iw/2-(iw/zoom/2)'
  const filter = `scale=${width * 3}:${height * 3}:force_original_aspect_ratio=increase,crop=${width * 3}:${height * 3},zoompan=z='min(zoom+${zoom},1.25)':x='${x}':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=30,format=yuv420p`
  const made = spawnSync(ffmpeg, ['-y', '-loop', '1', '-i', still, '-vf', filter, '-t', String(seconds), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', '30', file], { encoding: 'utf8' })
  assert.equal(made.status, 0, made.stderr)
  return file
}

function thumbnails(file, seconds, count) {
  const frames = []
  for (let i = 0; i < count; i++) {
    const at = (i + 0.5) / count * seconds
    const frame = spawnSync(ffmpeg, ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', 'scale=160:-2', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-'], { encoding: null }).stdout
    frames.push('data:image/jpeg;base64,' + frame.toString('base64'))
  }
  return frames
}

app.whenReady().then(async () => {
  let window
  try {
    fs.mkdirSync(outDir, { recursive: true })
    const stills = path.join(root, 'scripts', 'showcase-media')
    const still = name => { const file = path.join(stills, name); assert.ok(fs.existsSync(file), `missing ${file}`); return file }
    const main = kenBurns('coast.mp4', still('coast.jpg'), 14, 1280, 720, { zoom: 0.0004 })
    const pip = kenBurns('night city.mp4', still('city.jpg'), 14, 1280, 720, { zoom: 0.0003, pan: 'left' })
    const second = kenBurns('desert road.mp4', still('desert.jpg'), 8, 1280, 720, { zoom: 0.0006 })
    const lake = kenBurns('alpine lake.mp4', still('lake.jpg'), 10, 1280, 720, { zoom: 0.0003, pan: 'right' })
    const cafe = kenBurns('latte art.mp4', still('cafe.jpg'), 8, 720, 1280, { zoom: 0.0005 })
    // A soft major chord that swells in and out, so the waveform looks like music rather than a test tone.
    const audio = render('ambient pad.wav', "aevalsrc='(0.16*sin(2*PI*220*t)+0.11*sin(2*PI*277.18*t)+0.09*sin(2*PI*329.63*t)+0.05*sin(2*PI*440*t))*(0.6+0.4*sin(2*PI*0.25*t))':s=44100:d=14", 14)
    const files = { [main]: { d: 14, w: 1280, h: 720, a: 'none' }, [pip]: { d: 14, w: 1280, h: 720, a: 'none' }, [second]: { d: 8, w: 1280, h: 720, a: 'none' }, [lake]: { d: 10, w: 1280, h: 720, a: 'none' }, [cafe]: { d: 8, w: 720, h: 1280, a: 'none' }, [audio]: { d: 14, w: 0, h: 0, a: 'pcm_s16le' } }
    const thumbs = { [main]: thumbnails(main, 14, 16), [pip]: thumbnails(pip, 14, 16), [second]: thumbnails(second, 8, 1), [lake]: thumbnails(lake, 10, 1), [cafe]: thumbnails(cafe, 8, 1) }
    // What the screenshots show as the user's folders: a made-up account, not whoever runs this.
    const home = 'C:\\Users\\you'
    const shown = (...parts) => path.win32.join(home, ...parts)

    let imports = 0
    ipcMain.handle('dialog:open-media', () => ++imports === 1 ? [main] : [pip, audio, second, lake, cafe])
    ipcMain.handle('dialog:open-file', () => main)
    ipcMain.handle('settings:get', () => ({ defaultOutputDir: shown('Videos'), convertOutputDir: shown('Videos', 'DAXIL'), ffmpegPath: 'auto', ffprobePath: 'auto', ytDlpPath: 'auto' }))
    ipcMain.handle('ffprobe:metadata', (_, file) => {
      const info = files[file]
      return { filePath: file, fileName: path.basename(file), durationSeconds: info.d, width: info.w, height: info.h, format: info.w ? 'mp4' : 'wav', videoCodec: info.w ? 'h264' : 'none', audioCodec: info.a, videoBitrate: 2_400_000, audioBitrate: 0, totalBitrate: 2_400_000, fileSizeBytes: fs.statSync(file).size, fps: 30 }
    })
    ipcMain.handle('ffmpeg:thumbnails', (_, file) => thumbs[file] ?? [])
    ipcMain.handle('ffmpeg:measure', () => 8_400_000)
    const appData = shown('AppData', 'Roaming', 'DAXIL')
    const temp = shown('AppData', 'Local', 'Temp')
    // The same locations main/ipc.ts reports, under the made-up home folder.
    ipcMain.handle('app:storage', () => [
      { key: 'exports', label: 'Your exports', path: shown('Videos'), note: 'Your videos. Never deleted by DAXIL.', exists: true },
      { key: 'conversions', label: 'Converted links', path: shown('Videos', 'DAXIL'), note: 'Files from "Convert and save". Never deleted by DAXIL.', exists: true },
      { key: 'mp3', label: 'MP3 saves', path: shown('Music'), note: 'MP3s from "Convert and save". Never deleted by DAXIL.', exists: true },
      { key: 'temp', label: 'Temporary files', path: path.win32.join(temp, 'daxil-run'), note: 'Pasted and dropped pictures, link downloads, previews and size checks. Deleted when DAXIL closes · 4 files, 38.4 MB right now', exists: true },
      { key: 'settings', label: 'Settings file', path: path.win32.join(appData, 'config.json'), note: 'Your preferences', exists: true },
      { key: 'ytdlp', label: 'yt-dlp', path: path.win32.join(appData, 'bin', 'yt-dlp.exe'), note: 'Link downloader', exists: true },
      { key: 'ffmpeg', label: 'FFmpeg', path: shown('AppData', 'Local', 'Programs', 'DAXIL', 'resources', 'ffmpeg', 'ffmpeg.exe'), note: 'Video encoder', exists: true },
      { key: 'ffprobe', label: 'FFprobe', path: shown('AppData', 'Local', 'Programs', 'DAXIL', 'resources', 'ffmpeg', 'ffprobe.exe'), note: 'Reads media info', exists: true },
      { key: 'appdata', label: 'App data', path: appData, note: 'Settings, yt-dlp and cache. Delete this after uninstalling to remove everything.', exists: true }
    ])
    ipcMain.handle('dialog:save-export', () => shown('Videos', 'coast_export.mp4'))
    ipcMain.handle('convert:output-path', (_, mode, name) => shown('Videos', 'DAXIL', `${name}${mode === 'gif' ? '.gif' : mode === 'audio' ? '.mp3' : '.mp4'}`))
    ipcMain.handle('ffmpeg:run', (event, options) => { setTimeout(() => event.sender.send('ffmpeg:progress', { type: 'complete', outputPath: options.outputPath, outputSizeBytes: 3_150_000 }), 300) })
    let releaseDownload
    ipcMain.handle('download:start', async event => {
      // Stream fake progress so the link box can be photographed mid-download.
      for (let percent = 0; percent <= 100; percent += 4) {
        event.sender.send('download:progress', { phase: 'media', percent, message: 'Downloading…' })
        await new Promise(resolve => setTimeout(resolve, percent === 64 ? 1 : 40))
        if (percent === 64) await new Promise(resolve => { releaseDownload = resolve })
      }
      return { filePath: second, title: 'desert road' }
    })
    ipcMain.handle('download:cancel', () => {})
    // Updates: quiet until the Settings shot, which shows a newer version waiting.
    const version = require(path.join(root, 'package.json')).version
    const nextVersion = version.replace(/(\d+)$/, patch => String(Number(patch) + 1))
    ipcMain.handle('update:status', () => ({ state: 'none', mode: 'auto', current: version }))
    ipcMain.handle('update:check', () => ({ state: 'none', mode: 'auto', current: version }))
    // Seeking needs byte ranges, like the real handler in main/index.ts provides.
    protocol.handle('safe-file', request => {
      const file = new URL(request.url).searchParams.get('path')
      const size = fs.statSync(file).size
      const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') || '')
      const start = range && range[1] ? Number(range[1]) : 0
      const end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
      const headers = { 'Content-Type': file.endsWith('.wav') ? 'audio/wav' : 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Access-Control-Allow-Origin': '*' }
      if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
      return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: range ? 206 : 200, headers })
    })

    window = new BrowserWindow({ width: WIDTH, height: HEIGHT, useContentSize: true, show: false, webPreferences: { preload: path.join(root, 'out/preload/preload.js'), sandbox: false, backgroundThrottling: false, offscreen: true } })
    const contents = window.webContents
    const js = script => contents.executeJavaScript(script, true)
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
    const waitFor = async (condition, message) => {
      const deadline = Date.now() + 10000
      while (Date.now() < deadline) { if (await condition()) return; await pause(40) }
      throw new Error(message)
    }
    const click = selector => js(`document.querySelector(${JSON.stringify(selector)}).click()`)
    const rect = selector => js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })()`)
    const settle = async () => { await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 120))))') }
    // CDP renders the clip at the requested scale, so crops stay crisp without a huge window.
    const shoot = async (name, selector, scale) => {
      await settle()
      let clip = { x: 0, y: 0, width: WIDTH, height: HEIGHT, scale }
      if (selector) {
        const r = await rect(selector)
        const pad = 6
        clip = { x: r.x - pad, y: r.y - pad, width: r.width + pad * 2, height: r.height + pad * 2, scale }
      }
      const { data } = await contents.debugger.sendCommand('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: false })
      fs.writeFileSync(path.join(outDir, name), Buffer.from(data, 'base64'))
      console.log(`wrote ${name} (${Math.round(clip.width * scale)}×${Math.round(clip.height * scale)})`)
    }
    const setInput = (selector, value) => js(`(() => { const input = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    const poolDrop = async (index, selector, fraction) => {
      await js(`document.querySelectorAll('.media-asset')[${index}].dispatchEvent(new MouseEvent('click', { bubbles: true }))`)
      await js(`window.dragData = new DataTransfer(); document.querySelectorAll('.media-asset')[${index}].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: window.dragData }))`)
      await js(`(() => { const lane = document.querySelector(${JSON.stringify(selector)}); const r = lane.getBoundingClientRect(); const x = r.left + r.width * ${fraction}; lane.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: window.dragData, clientX: x, clientY: r.top + 10 })); lane.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.dragData, clientX: x, clientY: r.top + 10 })) })()`)
    }
    const seek = async fraction => {
      const r = await rect('.timeline-ruler')
      const x = r.x + r.width * fraction, y = r.y + 8
      await contents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 })
      await contents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
      await pause(150)
    }
    const mouse = (type, x, y, buttons = 0) => contents.debugger.sendCommand('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 })
    const key = (k, mods = {}) => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true, ...${JSON.stringify(mods)} })); true`)
    const setTextValue = (selector, value, proto = 'HTMLTextAreaElement', event = 'input') => js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(${proto}.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true })) })()`)
    const submitLink = () => js(`document.querySelector('.link-box-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); true`)

    await window.loadFile(path.join(root, 'out/renderer/index.html'))
    contents.debugger.attach('1.3')
    await pause(300)

    // Empty state first.
    await shoot('empty.png', null, 1.1)

    // Load the project and build a two-track edit with audio.
    await click('[aria-label="Import media"]')
    await waitFor(() => js('document.querySelectorAll(".clip-video").length === 1 && document.querySelector("video") && document.querySelector("video").readyState >= 2'), 'main clip did not load')
    await click('[aria-label="Import media"]')
    await waitFor(() => js('document.querySelectorAll(".media-asset").length === 6'), 'pool did not fill')
    await poolDrop(3, '.track-video[data-track="0"]', 0.66)        // desert road → V1 after the coast
    await poolDrop(2, '.track-audio[data-track="0"]', 0.02)       // ambient pad → A1
    await poolDrop(1, '.track-video[data-track="1"]', 0.12)       // night city → V2, picture-in-picture
    await waitFor(() => js(`document.querySelectorAll('.track-video[data-track="1"] .clip-video').length === 1`), 'stack failed')
    await seek(0.3)
    await waitFor(() => js('document.querySelectorAll(".layer:not(.is-full)").length === 1'), 'overlay not visible')
    // A title on T1, so the editor shot shows text over the stack.
    await js('document.activeElement && document.activeElement.blur(); true')
    await key('t')
    await waitFor(() => js('Boolean(document.querySelector(".text-strip-content"))'), 'text clip was not added')
    await setTextValue('.text-strip-content', 'Golden Hour')
    await setTextValue('.text-strip-font', 'serif', 'HTMLSelectElement', 'change')
    await js(`Array.from(document.querySelectorAll('.text-strip .tool-segment button')).find(b => b.textContent === 'Shadow').click()`)
    await js('document.activeElement && document.activeElement.blur(); true')
    await waitFor(() => js('document.querySelectorAll(".layer-text").length === 1'), 'title not drawn')
    // Stretch the title across the first clip.
    const titleClip = await rect('.clip-text .clip-trim.end')
    await mouse('mouseMoved', titleClip.x + 3, titleClip.y + titleClip.height / 2)
    await mouse('mousePressed', titleClip.x + 3, titleClip.y + titleClip.height / 2, 1)
    for (let step = 1; step <= 6; step++) { await mouse('mouseMoved', titleClip.x + 3 + step * 40, titleClip.y + titleClip.height / 2, 1); await pause(16) }
    await mouse('mouseReleased', titleClip.x + 243, titleClip.y + titleClip.height / 2)
    await shoot('text-overlay.png', '.panel-preview', 1.5)
    // Select the stacked clip so the inspector shows its transform.
    await js(`document.querySelector('.layer:not(.is-full)').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 })); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`)
    await waitFor(() => js('Boolean(document.querySelector(".layer-frame.is-selected:not(.is-full)"))'), 'overlay not selected')
    await js(`document.querySelectorAll('.media-asset').forEach(a => a.classList.remove('is-selected'))`)
    await shoot('editor.png', null, 1.1)
    await shoot('timeline-stack.png', '.panel-timeline', 1.5)

    // Snapping: drag the picture-in-picture layer onto the centre lines and photograph the guide mid-drag.
    // Select it first: the selected layer draws above the others.
    await js(`document.querySelector('.layer:not(.is-full)').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 })); document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))`)
    await waitFor(() => js('Boolean(document.querySelector(".layer-frame.is-selected:not(.is-full)"))'), 'PiP layer not selected')
    const layer = await rect('.layer-frame.is-selected:not(.is-full)')
    const frame = await rect('.frame-mask')
    const lx = layer.x + layer.width / 2, ly = layer.y + layer.height / 2
    const toX = lx + (frame.x + frame.width / 2 - layer.x) + 3, toY = ly + (frame.y + frame.height / 2 - ly) + 2
    await mouse('mouseMoved', lx, ly)
    await mouse('mousePressed', lx, ly, 1)
    for (let step = 1; step <= 10; step++) { await mouse('mouseMoved', lx + (toX - lx) * step / 10, ly + (toY - ly) * step / 10, 1); await pause(16) }
    await waitFor(() => js('document.querySelectorAll(".canvas-guide").length === 2'), `snap guides did not show: ${JSON.stringify({ layer, frame, to: [toX, toY] })}`)
    await shoot('snap-guides.png', '.video-preview-frame', 1.5)
    await mouse('mouseReleased', toX, toY)
    await key('z', { ctrlKey: true })

    // Clip properties for the selected picture-in-picture clip, with its own speed and a gain boost.
    await waitFor(() => js('Boolean(document.querySelector(".clip-properties"))'), 'clip properties did not show')
    await js(`Array.from(document.querySelectorAll('[aria-label="Clip speed"] button')).find(b => b.textContent === '1.5×').click()`)
    await waitFor(() => js('document.querySelectorAll(".clip-speed").length === 1'), 'speed badge did not show')
    await shoot('clip-properties.png', '.inspector-section', 2)
    await key('z', { ctrlKey: true })

    // Layers: what's on screen at the playhead, top first.
    await js(`Array.from(document.querySelectorAll('.inspector-section')).find(section => section.textContent.startsWith('Layers')).id = 'shot-layers'; true`)
    await shoot('layers.png', '#shot-layers', 2)

    // Crop one cut: C opens the crop box over the selected clip; C again crops just that clip.
    const coastClip = await rect('.track-video[data-track="0"] .clip-video')
    await mouse('mousePressed', coastClip.x + 30, coastClip.y + coastClip.height / 2, 1)
    await mouse('mouseReleased', coastClip.x + 30, coastClip.y + coastClip.height / 2)
    await js('document.activeElement && document.activeElement.blur(); true')
    await key('c')
    await waitFor(() => js('Boolean(document.querySelector(".crop-box"))'), 'crop box did not open')
    await js(`Array.from(document.querySelectorAll('.tool-segment button')).find(button => button.textContent === '9:16').click()`)
    await shoot('crop-clip.png', '.panel-preview', 1.5)
    await key('c')
    await waitFor(() => js('Boolean(document.querySelector(".clip-flag"))'), 'the cut was not cropped')
    await key('z', { ctrlKey: true })
    await waitFor(() => js('Boolean(document.querySelector(".crop-box"))'), 'undo did not bring the crop box back')
    const cropTool = `Array.from(document.querySelectorAll('.tool-button')).find(button => button.textContent === 'Crop')`
    await js(`${cropTool}.classList.contains('is-on') || ${cropTool}.click(); true`)
    await waitFor(() => js(`Boolean(Array.from(document.querySelectorAll('.tool-chip')).find(button => button.textContent === 'Reset'))`), 'crop strip did not open')
    await js(`Array.from(document.querySelectorAll('.tool-chip')).find(button => button.textContent === 'Reset').click()`)
    await js(`${cropTool}.classList.contains('is-on') && ${cropTool}.click(); true`)
    await waitFor(() => js('!document.querySelector(".crop-box")'), 'crop did not reset')

    // Zoom: Z on the coast clip, then a box drawn over the beach.
    await key('z')
    await waitFor(() => js('Boolean(document.querySelector(".zoom-overlay"))'), 'zoom tool did not open')
    await settle()
    const area = await rect('.zoom-overlay')
    const zx = fx => area.x + area.width * fx, zy = fy => area.y + area.height * fy
    await mouse('mouseMoved', zx(0.18), zy(0.4))
    await mouse('mousePressed', zx(0.18), zy(0.4), 1)
    for (let step = 1; step <= 8; step++) { await mouse('mouseMoved', zx(0.18 + 0.42 * step / 8), zy(0.4 + 0.3 * step / 8), 1); await pause(16) }
    await mouse('mouseReleased', zx(0.6), zy(0.7))
    await waitFor(() => js('Boolean(document.querySelector(".zoom-box"))'), 'zoom box was not drawn')
    await shoot('zoom.png', '.panel-preview', 1.5)
    await js(`Array.from(document.querySelectorAll('.tool-chip')).find(button => button.textContent === 'Done').click()`)
    await key('z', { ctrlKey: true })

    // Inspector: Compression + Export.
    const compress = level => js(`Array.from(document.querySelectorAll('[aria-label="Compression"] button')).find(button => button.textContent === '${level}').click()`)
    await compress('50%')
    await shoot('inspector.png', '.inspector', 2)
    await compress('Off')
    await js(`document.querySelector('.panel-inspector').scrollTop = 99999`)
    await shoot('inspector-deliver.png', '.panel-inspector', 2)
    await js(`document.querySelector('.panel-inspector').scrollTop = 0`)

    // Link import, mid-download.
    await setInput('.link-box-input', 'https://x.com/someone/status/1842204331043168516')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-modal"))'), 'link dialog did not open')
    await shoot('link-choice.png', '.link-modal', 2)
    await js(`document.querySelector('.link-modal button.link-choice').click()`)
    await waitFor(() => js('document.querySelector(".link-box-progress") && document.querySelector(".link-box-progress").textContent.includes("64%")'), 'download progress did not show')
    await shoot('link-import.png', '.panel-media', 2)
    await waitFor(() => typeof releaseDownload === 'function', 'download did not pause')
    releaseDownload(); releaseDownload = null
    await waitFor(() => js('document.querySelectorAll(".clip-video").length === 4 && !document.querySelector(".link-box-progress")'), 'downloaded clip was not added')

    // Convert a link straight to a GIF.
    await setInput('.link-box-input', 'https://youtu.be/example')
    await submitLink()
    await waitFor(() => js('Boolean(document.querySelector(".link-choice-go"))'), 'link dialog did not open')
    await js(`Array.from(document.querySelectorAll('.link-choice-formats button')).find(button => button.textContent.includes('GIF')).click()`)
    await click('.link-choice-go')
    await waitFor(() => js('Boolean(document.querySelector(".link-name-save"))'), 'GIF name step did not open')
    await click('.link-name-save')
    await waitFor(() => js('document.querySelector(".link-box-progress") && document.querySelector(".link-box-progress").textContent.includes("64%")'), 'second download did not progress')
    await waitFor(() => typeof releaseDownload === 'function', 'download did not pause')
    releaseDownload(); releaseDownload = null
    await waitFor(() => js('Boolean(document.querySelector(".converted-modal"))'), 'conversion splash did not appear')
    await pause(250)
    await shoot('quick-gif.png', '.converted-modal', 2)
    await js(`Array.from(document.querySelectorAll('.converted-actions button')).find(button => button.textContent === 'Done').click()`)

    // The light theme.
    await click('[aria-label="Light theme"]')
    await pause(400)
    await shoot('theme-light.png', null, 0.5)
    await click('[aria-label="Dark theme"]')
    await pause(400)

    // Settings: where everything is stored.
    await click('[aria-label="Settings"]')
    await js(`Array.from(document.querySelectorAll('.settings-tabs button')).find(b => b.textContent === 'Storage').click()`)
    await waitFor(() => js('document.querySelectorAll(".storage-row").length === 5'), 'storage list did not load')
    await shoot('settings-storage.png', '.storage-list', 2)
    await js(`Array.from(document.querySelectorAll('.settings-tabs button')).find(b => b.textContent === 'General').click()`)
    contents.send('update:status', { state: 'available', mode: 'auto', current: version, version: nextVersion })
    await waitFor(() => js('Boolean(document.querySelector(".update-field .btn-primary"))'), 'update section did not show the new version')
    await shoot('settings-updates.png', '.settings-window', 2)
    await click('[aria-label="Close settings"]')

    console.log(`SCREENSHOTS OK → ${outDir}`)
    window.destroy()
    app.exit(0)
  } catch (error) {
    console.error(error)
    if (window) fs.writeFileSync(path.join(root, 'out/screenshot-failure.png'), (await window.webContents.capturePage()).toPNG())
    window?.destroy()
    app.exit(1)
  }
})
