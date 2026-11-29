import { MEDIA_EXTENSIONS } from './timeline.ts'

// Pictures that arrive as raw data (a screenshot, "Copy image" in a browser) rather than as a file.
export const PASTED_PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp']

export type PasteAction =
  | { kind: 'clips' }
  | { kind: 'link'; url: string }
  // paths: files copied in the file manager; pictures: indexes of pasted picture data to save first.
  | { kind: 'media'; paths: string[]; pictures: number[] }
  | null

// What Ctrl+V should do with the clipboard. Our own copied clips win only while our marker is still
// on the clipboard; anything copied since (a picture, files, a link) is newer and wins instead.
export function pasteAction(clipboard: { text: string; files: Array<{ path: string; type: string }> }, copied: { tag: string; marked: boolean } | null): PasteAction {
  const text = clipboard.text.trim()
  if (copied && copied.marked && text === copied.tag) return { kind: 'clips' }
  const paths = clipboard.files.filter(file => file.path && MEDIA_EXTENSIONS.test(file.path)).map(file => file.path)
  const pictures = clipboard.files.flatMap((file, index) => !file.path && PASTED_PICTURE_TYPES.includes(file.type) ? [index] : [])
  // "Copy image" puts the picture's address beside it as text; the picture is what was meant.
  if (paths.length || pictures.length) return { kind: 'media', paths, pictures }
  if (/^https?:\/\/\S+$/i.test(text)) return { kind: 'link', url: text }
  // Without our marker we can't tell what was copied last, so copied clips win over nothing.
  if (copied && !copied.marked && !text) return { kind: 'clips' }
  return null
}
