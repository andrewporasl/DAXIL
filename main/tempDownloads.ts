import * as fs from 'fs'
import * as path from 'path'
import { RUN_DIR, folderUsage, removePath } from './sessionTemp.ts'

// Link downloads are scratch media: they live in this run's temp folder and are deleted when the
// user discards them, when their window closes, or when the app quits. Only files this module
// handed out are ever deleted.
const sessionDir = path.join(RUN_DIR, 'downloads')
const owned = new Map<number, Set<string>>() // webContents id → downloaded files

export function downloadDirFor(ownerId: number): string {
  const dir = path.join(sessionDir, `w${ownerId}`)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function trackDownload(ownerId: number, filePath: string): void {
  if (!owned.has(ownerId)) owned.set(ownerId, new Set())
  owned.get(ownerId)!.add(path.normalize(filePath))
}

// Windows keeps a file locked briefly after a <video> lets go of it, so retry a few times.
function remove(filePath: string): boolean {
  try { fs.rmSync(filePath, { force: true, maxRetries: 5, retryDelay: 100 }); return true } catch { return false }
}

/** Deletes the given files if (and only if) this owner downloaded them. Returns how many were deleted. */
export function discardDownloads(ownerId: number, filePaths: string[]): number {
  const files = owned.get(ownerId)
  if (!files) return 0
  let count = 0
  for (const raw of filePaths) {
    const filePath = path.normalize(raw)
    if (files.delete(filePath) && remove(filePath)) count++
  }
  return count
}

export function discardAllFor(ownerId: number): void {
  const files = owned.get(ownerId)
  if (files) for (const filePath of files) remove(filePath)
  owned.delete(ownerId)
  removePath(path.join(sessionDir, `w${ownerId}`))
}

export function discardEverything(): void {
  for (const id of [...owned.keys()]) discardAllFor(id)
  removePath(sessionDir)
}

/** Total size and file count of this run's link downloads. */
export function downloadsUsage(): { bytes: number; files: number } {
  return folderUsage(sessionDir)
}
