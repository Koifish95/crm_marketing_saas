/**
 * Loaded with `node --import` before the Sales server of a screens run. It refuses every
 * connection that leaves this machine, so no email, mailbox or web request can go out,
 * whatever the settings say. fetch, SMTP and IMAP all open their sockets through net.Socket.
 * Every refused attempt is written to SCREENS_OUTBOUND_LOG; the runner fails when there is one.
 */
import { appendFileSync } from 'node:fs'
import net from 'node:net'
import process from 'node:process'

const LOCAL = new Set(['localhost', '127.0.0.1', '::1'])
const log = line => appendFileSync(process.env.SCREENS_OUTBOUND_LOG, `${line}\n`)
const connect = net.Socket.prototype.connect

net.Socket.prototype.connect = function guardedConnect(...args) {
  // net.connect() passes its already normalized arguments as one array.
  const [first, second] = Array.isArray(args[0]) ? args[0] : args
  const options = first && typeof first === 'object' ? first : { port: first, host: typeof second === 'string' ? second : undefined }
  const host = options.host || 'localhost'
  if (options.path || LOCAL.has(host)) {
    return connect.apply(this, args)
  }
  log(`blocked ${host}:${options.port}`)
  process.nextTick(() => this.destroy(new Error(`Blocked: a screens run may not connect to ${host}:${options.port}.`)))
  return this
}

log('guard on')

// The runner holds the other end of this channel. If it dies, the server must not stay behind.
process.on('disconnect', () => process.exit(0))
