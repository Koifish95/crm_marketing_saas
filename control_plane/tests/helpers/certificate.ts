import { generateKeyPairSync, sign } from 'node:crypto'

function der(tag: number, ...parts: Buffer[]) {
  const body = Buffer.concat(parts)
  const length = body.length < 128
    ? Buffer.from([body.length])
    : Buffer.from([0x82, body.length >> 8, body.length & 0xff])
  return Buffer.concat([Buffer.from([tag]), length, body])
}

function utcTime(ms: number) {
  return der(0x17, Buffer.from(`${new Date(ms).toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`))
}

function pem(label: string, body: Buffer) {
  return `-----BEGIN ${label}-----\n${body.toString('base64').replace(/(.{64})/g, '$1\n').trimEnd()}\n-----END ${label}-----\n`
}

/** Self-signed certificate with any expiry. The openssl CLI cannot make an already expired one portably. */
export function selfSignedCertificate(hostname: string, expiresAt: number) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const ecdsaSha256 = der(0x30, Buffer.from('06082a8648ce3d040302', 'hex'))
  const name = der(0x30, der(0x31, der(0x30, Buffer.from('0603550403', 'hex'), der(0x0c, Buffer.from(hostname)))))
  const body = der(
    0x30,
    der(0x02, Buffer.from([1])),
    ecdsaSha256,
    name,
    der(0x30, utcTime(expiresAt - 90 * 24 * 60 * 60 * 1000), utcTime(expiresAt)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
  )
  const certificate = der(0x30, body, ecdsaSha256, der(0x03, Buffer.from([0]), sign('sha256', body, privateKey)))
  return {
    cert: pem('CERTIFICATE', certificate),
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  }
}
