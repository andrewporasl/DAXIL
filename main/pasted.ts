import * as fs from 'fs'
import * as path from 'path'

// A pasted screenshot or copied picture exists nowhere else, so it becomes a real file the project
// can point at, in this run's temp folder (deleted when DAXIL closes; see sessionTemp.ts).
const EXTENSIONS: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/bmp': '.bmp' }
const MAX_BYTES = 200 * 1024 * 1024

export function savePastedImage(dir: string, bytes: Uint8Array, type: string, now = new Date(), label = 'Pasted image'): string {
  const ext = EXTENSIONS[type]
  if (!ext) throw new Error('Only PNG, JPG, WebP, GIF and BMP pictures can be pasted.')
  if (!bytes?.length) throw new Error('The pasted picture is empty.')
  if (bytes.length > MAX_BYTES) throw new Error('The pasted picture is too large.')
  const two = (value: number) => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`
  fs.mkdirSync(dir, { recursive: true })
  for (let n = 1; ; n++) {
    const candidate = path.join(dir, `${label} ${stamp}${n > 1 ? ` (${n})` : ''}${ext}`)
    try { fs.writeFileSync(candidate, bytes, { flag: 'wx' }); return candidate } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}
