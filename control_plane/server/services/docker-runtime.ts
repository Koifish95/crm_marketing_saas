import { execFile, spawnSync } from 'node:child_process'

const CONTAINER_NAME = /^[a-z0-9][a-z0-9-]{2,62}$/

/** For looking only: a Docker that hangs is given up on. */
const LOOK_TIMEOUT_MS = 10_000

export type RuntimeState = 'running' | 'stopped' | 'missing' | 'unknown'

export function assertRegisteredContainerName(name: string, registered: readonly string[]) {
  if (!CONTAINER_NAME.test(name) || !registered.includes(name)) {
    throw new Error(`Refusing Docker inspect for ${name}. Exact registered container names only.`)
  }
}

export function runtimeFromInspect(status: number, stdout: string, stderr: string): RuntimeState {
  const text = `${stdout}\n${stderr}`.toLowerCase()
  if (status !== 0 && (text.includes('no such object') || text.includes('no such container'))) {
    return 'missing'
  }
  if (status !== 0) {
    return 'unknown'
  }
  const running = stdout.trim().toLowerCase()
  if (running === 'true') {
    return 'running'
  }
  if (running === 'false') {
    return 'stopped'
  }
  return 'unknown'
}

/** Waits for Docker's answer: work that changes or copies data must not act on a guess. */
export function inspectRegisteredContainer(containerName: string, registered: readonly string[]): RuntimeState {
  assertRegisteredContainerName(containerName, registered)
  const result = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', containerName], {
    encoding: 'utf8',
    windowsHide: true,
  })
  return runtimeFromInspect(result.status ?? 1, result.stdout ?? '', result.stderr ?? '')
}

/** For looking: the Control Plane keeps answering while Docker does, because the alert check does this by itself. */
function inspectForLooking(containerName: string, registered: readonly string[], format: string) {
  assertRegisteredContainerName(containerName, registered)
  return new Promise<{ status: number, stdout: string, stderr: string }>((resolve) => {
    execFile('docker', ['inspect', '-f', format, containerName], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: LOOK_TIMEOUT_MS,
    }, (error, stdout, stderr) => resolve({ status: error ? 1 : 0, stdout, stderr }))
  })
}

export async function observeRegisteredContainer(containerName: string, registered: readonly string[]): Promise<RuntimeState> {
  const result = await inspectForLooking(containerName, registered, '{{.State.Running}}')
  return runtimeFromInspect(result.status, result.stdout, result.stderr)
}

/**
 * When a stopped container was stopped on purpose, or null if Docker cannot tell. Docker starts a crashed
 * container again when its restart policy is always or unless-stopped, so one that stays exited was stopped
 * by someone. An error means that Docker tried to start it and could not.
 */
export function requestedStopFromInspect(stdout: string) {
  const [status, policy, finishedAt = '', ...error] = stdout.trim().split('|')
  const stoppedAt = Date.parse(finishedAt)
  if (status !== 'exited' || !['always', 'unless-stopped'].includes(policy || '') || error.join('|') || Number.isNaN(stoppedAt)) {
    return null
  }
  return new Date(stoppedAt).toISOString()
}

export async function observeRequestedStop(containerName: string, registered: readonly string[]) {
  const format = '{{.State.Status}}|{{.HostConfig.RestartPolicy.Name}}|{{.State.FinishedAt}}|{{.State.Error}}'
  const result = await inspectForLooking(containerName, registered, format)
  return result.status === 0 ? requestedStopFromInspect(result.stdout) : null
}

export async function observeRegisteredImage(containerName: string, registered: readonly string[]) {
  const result = await inspectForLooking(containerName, registered, '{{.Image}} {{.Config.Image}}')
  if (result.status !== 0) {
    return null
  }
  const [imageId, imageName] = result.stdout.trim().split(/\s+/, 2)
  if (!imageId) {
    return null
  }
  return { imageId, imageName: imageName || '' }
}
