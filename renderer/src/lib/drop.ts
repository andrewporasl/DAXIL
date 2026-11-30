import { MEDIA_EXTENSIONS, MEDIA_MIME } from './timeline.ts'
import { PASTED_PICTURE_TYPES } from './paste.ts'

// What arrived in a drop, read out of the DataTransfer while the drop event lasts.
export type DropData = { files: Array<{ path: string; type: string }>; uriList: string; html: string; text: string }

export type DropStep =
  // paths: real files to import; pictures: indexes of files to keep from their bytes (no usable path).
  | { kind: 'files'; paths: string[]; pictures: number[] }
  // A picture to download: a web address or a data: URL.
  | { kind: 'picture'; url: string; referrer?: string }
  // A plain link (a YouTube page, a post): asks to edit or convert it, like pasting one.
  | { kind: 'link'; url: string }

// Drags from outside DAXIL: files from the file manager, or pictures and links from a browser.
// Our own media-pool drags carry MEDIA_MIME, and may carry a thumbnail's address beside it.
export const isOutsideDrag = (types: readonly string[]): boolean =>
  !types.includes(MEDIA_MIME) && types.some(type => type === 'Files' || type === 'text/uri-list')

const isWeb = (url: string) => /^https?:\/\//i.test(url)
const isDataPicture = (url: string) => /^data:image\//i.test(url)
const decodeEntities = (text: string) => text.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const PICTURE_ADDRESS = /\.(gif|png|jpe?g|webp|bmp)$/i

// A Google Images result links to Google's /imgres page, which names the full-size original;
// the picture on the results page is only Google's small, still thumbnail (even of a GIF).
function googleOriginal(url: string): { url: string; referrer?: string } | null {
  try {
    const parsed = new URL(url)
    if (!/(^|\.)google\.[a-z.]+$/i.test(parsed.hostname) || parsed.pathname !== '/imgres') return null
    const original = parsed.searchParams.get('imgurl') ?? ''
    const page = parsed.searchParams.get('imgrefurl') ?? undefined
    return isWeb(original) ? { url: original, referrer: page && isWeb(page) ? page : undefined } : null
  } catch { return null }
}

// The order to try a drop's contents in, best first. A browser dragging a picture offers its address
// (in the HTML), the link around it (in the URI list) and often the picture's own bytes as a file.
export function dropPlan(data: DropData): DropStep[] {
  const uris = data.uriList.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  if (!uris.length && isWeb(data.text.trim()) && !/\s/.test(data.text.trim())) uris.push(data.text.trim())
  const hrefs = [...data.html.matchAll(/<a\b[^>]*?\shref\s*=\s*(["'])(.*?)\1/gi)].map(match => decodeEntities(match[2]))
  const sources = [...data.html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/gi)].map(match => decodeEntities(match[2].trim()))
    .filter(src => isWeb(src) || isDataPicture(src))

  const steps: DropStep[] = []
  const add = (step: DropStep) => { if (!steps.some(other => JSON.stringify(other) === JSON.stringify(step))) steps.push(step) }

  const original = [...uris, ...hrefs].map(googleOriginal).find(Boolean)
  if (original) add({ kind: 'picture', ...original })

  const paths = data.files.filter(file => file.path && MEDIA_EXTENSIONS.test(file.path)).map(file => file.path)
  const pictures = data.files.flatMap((file, index) => (!file.path || !MEDIA_EXTENSIONS.test(file.path)) && PASTED_PICTURE_TYPES.includes(file.type) ? [index] : [])
  const filesStep: DropStep | null = paths.length || pictures.length ? { kind: 'files', paths, pictures } : null
  // A browser's copy of a WebP is often a GIF the site re-encoded for it, which would arrive still;
  // the address, asked for as a GIF, is tried first then.
  const onlyWebp = filesStep && paths.every(file => /\.webp$/i.test(file)) && pictures.every(index => data.files[index].type === 'image/webp')
  const webSource = sources.find(isWeb)
  if (filesStep && !(onlyWebp && webSource)) add(filesStep)
  for (const src of sources) add({ kind: 'picture', url: src })
  if (filesStep) add(filesStep)
  for (const uri of uris) if (isWeb(uri) && PICTURE_ADDRESS.test(uri.split(/[?#]/)[0])) add({ kind: 'picture', url: uri })

  // Nothing picture-like: a link dragged from the address bar or a page.
  if (!steps.length) { const link = uris.find(isWeb); if (link) add({ kind: 'link', url: link }) }
  // Files of a kind DAXIL can't use still go to the importer, which says so.
  if (!steps.length && data.files.some(file => file.path)) add({ kind: 'files', paths: data.files.map(file => file.path).filter(Boolean), pictures: [] })
  return steps
}

// A DataTransfer empties once its event is over, so everything is copied out straight away.
export function readDrop(transfer: DataTransfer, pathFor: (file: File) => string): { files: File[]; data: DropData } {
  const files = Array.from(transfer.files)
  return {
    files,
    data: { files: files.map(file => ({ path: pathFor(file) || '', type: file.type })), uriList: transfer.getData('text/uri-list'), html: transfer.getData('text/html'), text: transfer.getData('text/plain') }
  }
}

// "Copy image" in a browser puts a still snapshot of a GIF on the clipboard, with the picture's
// address beside it in the HTML. When that address is a GIF, the animated original is fetched instead.
export function copiedGifAddress(html: string): string | null {
  const sources = [...html.matchAll(/<img\b[^>]*?\ssrc\s*=\s*(["'])(.*?)\1/gi)].map(match => decodeEntities(match[2].trim()))
  return sources.find(src => isWeb(src) && /\.gif$/i.test(src.split(/[?#]/)[0])) ?? null
}
