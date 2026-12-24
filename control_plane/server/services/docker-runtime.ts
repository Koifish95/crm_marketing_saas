import { spawnSync } from 'node:child_process'

const CONTAINER_NAME = /^[a-z0-9][a-z0-9-]{2,62}$/

/** For looking only: the alert check inspects every 5 minutes, and a hung Docker must not block the Control Plane. */
export const INSPECT_TIMEOUT_MS = 10_000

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

/** Without `timeout` it waits for Docker's answer. Work that changes or copies data must not act on a guess. */
export function inspectRegisteredContainer(containerName: string, registered: readonly string[], timeout?: number): RuntimeState {
  assertRegisteredContainerName(containerName, registered)
  const result = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', containerName], {
    encoding: 'utf8',
    windowsHide: true,
    timeout,
  })
  return runtimeFromInspect(result.status ?? 1, result.stdout ?? '', result.stderr ?? '')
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

export function inspectRequestedStop(containerName: string, registered: readonly string[]) {
  assertRegisteredContainerName(containerName, registered)
  const format = '{{.State.Status}}|{{.HostConfig.RestartPolicy.Name}}|{{.State.FinishedAt}}|{{.State.Error}}'
  const result = spawnSync('docker', ['inspect', '-f', format, containerName], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: INSPECT_TIMEOUT_MS,
  })
  return result.status === 0 ? requestedStopFromInspect(result.stdout || '') : null
}

export function inspectRegisteredImage(containerName: string, registered: readonly string[]) {
  assertRegisteredContainerName(containerName, registered)
  const result = spawnSync('docker', ['inspect', '-f', '{{.Image}} {{.Config.Image}}', containerName], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: INSPECT_TIMEOUT_MS,
  })
  if (result.status !== 0) {
    return null
  }
  const [imageId, imageName] = (result.stdout || '').trim().split(/\s+/, 2)
  if (!imageId) {
    return null
  }
  return { imageId, imageName: imageName || '' }
}
