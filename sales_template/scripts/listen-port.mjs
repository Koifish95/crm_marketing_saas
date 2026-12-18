import net from 'node:net'

export const PREFERRED_PORT = 5040
export const FALLBACK_PORTS = [5041, 5042, 5043, 5044, 5045]
export const FORBIDDEN_PORT = 3000
export const FORBIDDEN_PORTS = [3000, 5000, 5010, 5020, 5030]

export function isForbiddenPort(port) {
  return FORBIDDEN_PORTS.includes(Number(port))
}

function tryListen(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', (error) => {
      resolve(error && 'code' in error && error.code === 'EADDRINUSE' ? false : true)
    })
    server.listen({ port, host, exclusive: true, ipv6Only: host === '::1' }, () => {
      server.close(() => resolve(true))
    })
  })
}

export async function isPortAvailable(port) {
  if (isForbiddenPort(port)) {
    return false
  }
  const ipv4 = await tryListen(port, '127.0.0.1')
  const ipv6 = await tryListen(port, '::1')
  return ipv4 && ipv6
}

/**
 * The preferred port, or the first free fallback. It never stops the program using a port: that program
 * may be a Windows service, another worktree's server or anything else this script did not start.
 */
export async function chooseListenPort(isAvailable = isPortAvailable) {
  if (await isAvailable(PREFERRED_PORT)) {
    return PREFERRED_PORT
  }
  for (const port of FALLBACK_PORTS) {
    if (isForbiddenPort(port)) {
      continue
    }
    if (await isAvailable(port)) {
      console.warn(`Port ${PREFERRED_PORT} is in use by another program, which was left running. Using http://localhost:${port}/ instead.`)
      return port
    }
  }
  throw new Error(
    `Ports ${[PREFERRED_PORT, ...FALLBACK_PORTS].join(', ')} are all in use. Close one of those programs and try again. Ports ${FORBIDDEN_PORTS.join(', ')} are never used.`,
  )
}
