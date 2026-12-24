import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function opensslBin() {
  if (process.env.OUTSIDE_CHECK_TEST_OPENSSL) return process.env.OUTSIDE_CHECK_TEST_OPENSSL
  const candidates = [
    'openssl',
    'C:\\Program Files\\Git\\usr\\bin\\openssl.exe',
  ]
  for (const bin of candidates) {
    const result = spawnSync(bin, ['version'], { encoding: 'utf8' })
    if (result.status === 0) return bin
  }
  throw new Error('openssl is required to make local HTTPS stand-ins.')
}

export function resolveOpenssl(bin) {
  if (bin !== 'openssl') return bin
  const lookup = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['openssl'], { encoding: 'utf8' })
  const found = (lookup.stdout || '').split(/\r?\n/).map(line => line.trim()).find(Boolean)
  return found || bin
}

function runOpenssl(bin, args, cwd) {
  const shell = process.platform === 'win32' && /\.cmd$/i.test(bin)
  const result = spawnSync(bin, args, { cwd, encoding: 'utf8', shell })
  if (result.status !== 0) {
    throw new Error(`openssl ${args[0]} failed: ${result.stderr || result.stdout}`)
  }
}

export function makeCerts(dir) {
  const bin = opensslBin()
  runOpenssl(bin, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '2', '-subj', '/CN=outside-check-ca'], dir)
  runOpenssl(bin, ['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'server.key', '-out', 'server.csr', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], dir)
  runOpenssl(bin, ['x509', '-req', '-in', 'server.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'server.pem', '-days', '2', '-copy_extensions', 'copy'], dir)
  runOpenssl(bin, ['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'expired.key', '-out', 'expired.csr', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], dir)
  // OpenSSL 3.0 x509 has no -not_before/-not_after; openssl ca -startdate/-enddate does.
  writeFileSync(join(dir, 'index.txt'), '')
  writeFileSync(join(dir, 'serial'), '01\n')
  writeFileSync(join(dir, 'ca.cnf'), `[ ca ]
default_ca = CA_default
[ CA_default ]
dir = .
database = ./index.txt
new_certs_dir = .
certificate = ./ca.pem
private_key = ./ca.key
serial = ./serial
default_md = sha256
policy = policy_any
copy_extensions = copy
unique_subject = no
[ policy_any ]
commonName = supplied
`)
  runOpenssl(bin, ['ca', '-batch', '-config', 'ca.cnf', '-in', 'expired.csr', '-out', 'expired.pem', '-startdate', '200101000000Z', '-enddate', '200102000000Z'], dir)
  return {
    ca: readFileSync(join(dir, 'ca.pem')),
    key: readFileSync(join(dir, 'server.key')),
    cert: readFileSync(join(dir, 'server.pem')),
    expiredKey: readFileSync(join(dir, 'expired.key')),
    expiredCert: readFileSync(join(dir, 'expired.pem')),
  }
}
