import { statfs } from 'node:fs/promises'

/** `low` is false when the disk could not be read: that shows on the page but is not emailed as low space. */
export async function controlPlaneDisk(): Promise<{ warning: string | null, low: boolean }> {
  try {
    const stats = await statfs(process.cwd())
    const totalBytes = Number(stats.blocks) * Number(stats.bsize)
    const freeBytes = Number(stats.bavail) * Number(stats.bsize)
    const freeRatio = totalBytes > 0 ? freeBytes / totalBytes : 1
    if (freeRatio < 0.15) {
      return { warning: `Control Plane host free disk is ${Math.round(freeRatio * 100)}%.`, low: true }
    }
    if (freeBytes < 2 * 1024 * 1024 * 1024) {
      return { warning: 'Control Plane host free disk is below 2 GB.', low: true }
    }
    return { warning: null, low: false }
  } catch {
    return { warning: 'Control Plane disk status is unavailable.', low: false }
  }
}
