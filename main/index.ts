import { app, BrowserWindow, ipcMain, protocol, session } from 'electron'
import * as path from 'path'
import * as fs from 'fs'
import { checkUpdatesOnStartup, registerIpcHandlers } from './ipc'
import { initUpdater } from './updater'
import { discardAllFor, discardEverything } from './tempDownloads'
import { discardProxies } from './previewProxy'
import { TEMP_ROOT, discardArea, discardRun, sweepDeadRuns, sweepLegacy } from './sessionTemp'

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  const map: Record<string, string> = {
    '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo', '.mkv': 'video/x-matroska',
    '.webm': 'video/webm', '.wmv': 'video/x-ms-wmv',
    '.flv': 'video/x-flv', '.ts': 'video/mp2t',
    '.mp3': 'audio/mpeg', '.aac': 'audio/aac', '.wav': 'audio/wav',
    '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp', '.gif': 'image/gif'
  }
  return map[ext] ?? 'application/octet-stream'
}

function enqueueStreamChunk(controller: ReadableStreamDefaultController<Uint8Array>, chunk: string | Buffer): void {
  controller.enqueue(new Uint8Array(Buffer.from(chunk)))
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'safe-file', privileges: { secure: true, standard: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
])

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'DAXIL',
    backgroundColor: '#10131a',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.setMenuBarVisibility(false)
  // A link or picture dropped where nothing handles it must never navigate the window away from the editor.
  win.webContents.on('will-navigate', (event, url) => { if (url.split('#')[0] !== win.webContents.getURL().split('#')[0]) event.preventDefault() })
  // Show once the first frame (already in the saved theme) is painted, not the blank window.
  win.once('ready-to-show', () => win.show())
  // Closing a window ends its project, so its link downloads go with it.
  const ownerId = win.webContents.id
  win.on('closed', () => discardAllFor(ownerId))

  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'])
    win.webContents.openDevTools({ mode: 'detach' })
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  protocol.handle('safe-file', async (request) => {
    try {
      const parsed = new URL(request.url)
      const requestedPath = parsed.searchParams.get('path')
      let filePath = requestedPath
        ? requestedPath
        : decodeURIComponent(`${parsed.host}${parsed.pathname}`)

      // Electron may reinterpret absolute POSIX paths as URL hosts for custom schemes.
      if (!requestedPath && process.platform !== 'win32') filePath = `/${filePath.replace(/^\/+/, '')}`

      // On Windows, URL pathname adds a leading / before drive letters (e.g. /C:/...).
      if (process.platform === 'win32') filePath = filePath.replace(/^\/([A-Za-z]:)/, '$1')

      filePath = path.normalize(filePath)
      const stat = fs.statSync(filePath)
      const total = stat.size
      const mimeType = getMimeType(filePath)
      const rangeHeader = request.headers.get('range')

      if (rangeHeader) {
        const match = rangeHeader.match(/bytes=(\d+)-(\d*)/)
        if (match) {
          const start = parseInt(match[1], 10)
          const end = match[2] ? parseInt(match[2], 10) : total - 1
          const chunkSize = end - start + 1
          const nodeStream = fs.createReadStream(filePath, { start, end })
          const webStream = new ReadableStream({
            start(controller) {
              nodeStream.on('data', (chunk) => enqueueStreamChunk(controller, chunk))
              nodeStream.on('end', () => controller.close())
              nodeStream.on('error', (err) => controller.error(err))
            },
            cancel() { nodeStream.destroy() }
          })
          return new Response(webStream, {
            status: 206,
            headers: {
              'Content-Range': `bytes ${start}-${end}/${total}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': String(chunkSize),
              'Content-Type': mimeType,
              // Lets the preview route sound through Web Audio for clip boosts (see renderer/src/lib/audioGain.ts).
              'Access-Control-Allow-Origin': '*'
            }
          })
        }
      }

      const nodeStream = fs.createReadStream(filePath)
      const webStream = new ReadableStream({
        start(controller) {
          nodeStream.on('data', (chunk) => enqueueStreamChunk(controller, chunk))
          nodeStream.on('end', () => controller.close())
          nodeStream.on('error', (err) => controller.error(err))
        },
        cancel() { nodeStream.destroy() }
      })
      return new Response(webStream, {
        status: 200,
        headers: {
          'Accept-Ranges': 'bytes',
          'Content-Length': String(total),
          'Content-Type': mimeType,
          'Access-Control-Allow-Origin': '*'
        }
      })
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })

  registerIpcHandlers()
  initUpdater(checkUpdatesOnStartup)
  // Leftovers from runs that crashed or were killed, and from older versions.
  sweepDeadRuns(TEMP_ROOT)
  sweepLegacy(app.getPath('userData'))
  ipcMain.handle('window:new', () => {
    createWindow()
  })
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Nothing made while editing outlives DAXIL: pasted and dropped pictures, link downloads, preview
// copies and renders all live in this run's temp folder, and web pictures fetched for a drop may sit
// in Chromium's HTTP cache. The cache is cleared before windows close; files go once they have.
let cacheCleared = false
app.on('before-quit', event => {
  if (cacheCleared) return
  event.preventDefault()
  const timeout = new Promise(resolve => setTimeout(resolve, 3000))
  void Promise.race([session.defaultSession.clearCache(), timeout]).catch(() => {}).finally(() => {
    cacheCleared = true
    app.quit()
  })
})

app.on('will-quit', () => { discardEverything(); discardProxies(); discardRun() })

app.on('window-all-closed', () => {
  // With no project open, nothing still needs the pictures, previews or copies (macOS keeps the app running).
  discardProxies()
  discardArea('pictures')
  discardArea('scratch')
  if (process.platform !== 'darwin') app.quit()
})
