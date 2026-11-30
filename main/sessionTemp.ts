import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

// Everything DAXIL makes while you edit (pasted and dropped pictures, link downloads, preview
// copies, preview renders, size checks, text overlays) lives in one folder per run inside the
// system temp folder, and that folder is deleted when DAXIL closes. Files you open from your own
// folders are only ever read, never copied here, moved or deleted.
export const TEMP_ROOT = path.join(os.tmpdir(), 'daxil')
export const RUN_NAME = `run-${process.pid}-${Date.now().toString(36)}`
export const RUN_DIR = path.join(TEMP_ROOT, RUN_NAME)

export type TempArea = 'downloads' | 'proxies' | 'pictures' | 'scratch'

/** This run's folder for one kind of temporary file, created on first use. */
export function tempDir(area: TempArea): string {
  const dir = path.join(RUN_DIR, area)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

/** True when the path is inside this run's temporary folder. */
export function isRunTemp(filePath: string): boolean {
  const relative = path.relative(RUN_DIR, path.resolve(filePath))
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
}

// Windows keeps a file locked briefly after a <video> lets go of it, so retry a few times.
export function removePath(target: string): boolean {
  try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); return true } catch { return false }
}

/** Deletes one area of this run's temporary folder (for example when the last window closes). */
export function discardArea(area: TempArea): void {
  removePath(path.join(RUN_DIR, area))
}

/** Deletes everything this run made. Called when DAXIL closes. */
export function discardRun(): void {
  removePath(RUN_DIR)
}

export function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  if (pid === process.pid) return true
  try { process.kill(pid, 0); return true } catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM' }
}

/** Removes run folders under `root` whose DAXIL is no longer running (it crashed, was killed, or the PC lost power). */
export function sweepDeadRuns(root: string, isAlive: (pid: number) => boolean = processAlive, keep = RUN_DIR): void {
  let entries: string[] = []
  try { entries = fs.readdirSync(root) } catch { return }
  for (const name of entries) {
    const match = /^run-(\d+)-/.exec(name)
    const dir = path.join(root, name)
    if (!match || dir === keep || isAlive(Number(match[1]))) continue
    removePath(dir)
  }
}

const LEGACY_MAX_AGE_MS = 12 * 60 * 60 * 1000

/**
 * Cleans up after earlier DAXIL versions, which kept pasted pictures in the app data folder and
 * scattered previews across the temp folder. Only names DAXIL itself created are touched; loose
 * temp files are left alone while they are recent, in case an older DAXIL is still running.
 */
export function sweepLegacy(userDataDir: string, tmp = os.tmpdir(), now = Date.now()): void {
  removePath(path.join(userDataDir, 'Pasted images'))
  for (const root of ['daxil-downloads', 'daxil-proxies']) {
    sweepDeadRuns(path.join(tmp, root))
    try { fs.rmdirSync(path.join(tmp, root)) } catch { /* not empty, or not there */ }
  }
  let entries: string[] = []
  try { entries = fs.readdirSync(tmp) } catch { return }
  for (const name of entries) {
    if (!/^(daxil-(preview|measure|text)-|daxil_(prev_)?palette_\d+\.png$|daxil_preview_\d+\.gif$)/.test(name)) continue
    const target = path.join(tmp, name)
    try { if (now - fs.statSync(target).mtimeMs > LEGACY_MAX_AGE_MS) removePath(target) } catch { /* gone */ }
  }
}

/** Total size and file count of a folder and everything in it. */
export function folderUsage(root: string): { bytes: number; files: number } {
  let bytes = 0, files = 0
  const walk = (dir: string) => {
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else { try { bytes += fs.statSync(full).size; files++ } catch { /* gone */ } }
    }
  }
  walk(root)
  return { bytes, files }
}
