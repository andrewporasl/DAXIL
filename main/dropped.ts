import * as fs from 'fs'
import * as path from 'path'
import { savePastedImage } from './pasted.ts'

// Pictures dragged in from a web browser arrive as an address, not a file: an image on a web page,
// a Google Images result, or the picture itself inlined as a data: URL. They are downloaded here,
// in the main process (no CORS), checked to really be a picture, and kept like a pasted one.
const MAX_BYTES = 200 * 1024 * 1024
const TIMEOUT_MS = 30_000
// GIF first: some hosts (GIPHY, Tenor) turn a .gif address into WebP or MP4 for browsers that
// accept them, and an animated WebP would arrive as a still.
const ACCEPT = 'image/gif,image/png,image/jpeg,image/bmp;q=0.9,image/webp;q=0.5,*/*;q=0.1'

// What a picture is by its first bytes; servers often label files wrongly (or not at all).
export function sniffPicture(bytes: Uint8Array): string | null {
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value)
  const ascii = (offset: number, text: string) => [...text].every((char, index) => bytes[offset + index] === char.charCodeAt(0))
  if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'image/gif'
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  if (ascii(0, 'BM') && bytes.length > 14) return 'image/bmp'
  return null
}

export function decodeDataUrl(url: string): Uint8Array {
  const match = /^data:([^,]*?),(.*)$/s.exec(url)
  if (!match) throw new Error('That picture address is broken.')
  const base64 = /;base64$/i.test(match[1])
  const body = base64 ? Buffer.from(match[2].replace(/\s+/g, ''), 'base64') : Buffer.from(decodeURIComponent(match[2]), 'latin1')
  return new Uint8Array(body)
}

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal; redirect: 'follow' }) => Promise<Response>

export async function fetchPicture(url: string, fetchImpl: Fetch, options: { referrer?: string; maxBytes?: number; timeoutMs?: number } = {}): Promise<{ bytes: Uint8Array; type: string }> {
  const maxBytes = options.maxBytes ?? MAX_BYTES
  let bytes: Uint8Array
  if (/^data:/i.test(url)) {
    if (url.length > maxBytes * 1.4) throw new Error('That picture is too large.')
    bytes = decodeDataUrl(url)
  } else {
    let parsed: URL
    try { parsed = new URL(url) } catch { throw new Error('That picture address is broken.') }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Only pictures from the web can be dropped in.')
    const headers: Record<string, string> = { Accept: ACCEPT }
    if (options.referrer && /^https?:\/\//i.test(options.referrer)) headers.Referer = options.referrer
    const signal = AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS)
    // The timeout covers the whole download, so a stalled body fails as well as a stalled answer.
    const failed = (error: unknown) => new Error((error as Error)?.name === 'TimeoutError' ? 'The picture took too long to download.' : 'The picture could not be downloaded. Check your connection.')
    let response: Response
    try { response = await fetchImpl(parsed.href, { headers, signal, redirect: 'follow' }) } catch (error) { throw failed(error) }
    if (!response.ok) throw new Error(`The site refused the picture (HTTP ${response.status}). Save it and drop the file in instead.`)
    if (Number(response.headers.get('content-length')) > maxBytes) throw new Error('That picture is too large.')
    try { bytes = await readLimited(response, maxBytes) } catch (error) {
      if (error instanceof TooLarge) throw new Error('That picture is too large.')
      throw failed(error)
    }
  }
  if (!bytes.length) throw new Error('The dropped picture is empty.')
  const type = sniffPicture(bytes)
  if (!type) throw new Error("That address isn't a picture DAXIL can use (PNG, JPG, WebP, GIF or BMP).")
  return { bytes, type }
}

class TooLarge extends Error {}

async function readLimited(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array(await response.arrayBuffer())
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > maxBytes) { void reader.cancel().catch(() => {}); throw new TooLarge() }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}

export async function saveDroppedPicture(dir: string, url: string, fetchImpl: Fetch, referrer?: string): Promise<string> {
  const { bytes, type } = await fetchPicture(url, fetchImpl, { referrer })
  return savePastedImage(dir, bytes, type, new Date(), 'Web image')
}

// A browser hands over a dragged picture as a temporary file it may delete soon after the drop,
// so files from the temp folder are copied into DAXIL's own folder for this run (removed when DAXIL
// closes). Anything else, and anything already in that folder, is used where it is.
export function keepDroppedFiles(dir: string, files: string[], tempDir: string): string[] {
  const real = (file: string) => { try { return fs.realpathSync.native(file) } catch { return path.resolve(file) } }
  const temp = real(tempDir).toLowerCase() + path.sep
  const own = real(dir).toLowerCase() + path.sep
  return files.map(file => {
    const source = real(file)
    if (source.toLowerCase().startsWith(own)) return file
    // Only pictures: a browser's drag copy is one, and a big video in the temp folder isn't worth copying.
    if (!source.toLowerCase().startsWith(temp) || !/\.(gif|png|jpe?g|jfif|webp|bmp)$/i.test(source) || !fs.statSync(source).isFile()) return file
    fs.mkdirSync(dir, { recursive: true })
    const ext = path.extname(source), stem = path.basename(source, ext) || 'Dropped image'
    for (let n = 1; ; n++) {
      const target = path.join(dir, `${stem}${n > 1 ? ` (${n})` : ''}${ext}`)
      try { fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL); return target } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  })
}
