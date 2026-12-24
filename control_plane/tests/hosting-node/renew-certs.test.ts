import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { certificateAlerts } from '../../server/services/certificate-alerts'
import { selfSignedCertificate } from '../helpers/certificate'

const DAY = 24 * 60 * 60 * 1000
const gitBash = 'C:/Program Files/Git/bin/bash.exe'
// Plain `bash` on Windows can be WSL, which does not see these paths.
const bash = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash'

// Sourced through BASH_ENV, so the script can never reach a real docker.
const DOCKER_STAND_IN = `docker() {
  echo "$*" >>"$EDGE_ROOT/docker.log"
  case "$1 $*" in
    run*) printf '%s\\n' "$FAKE_CERTBOT_OUTPUT"; return "$FAKE_CERTBOT_EXIT" ;;
    inspect*) echo true ;;
    *"nginx -t") echo "nginx test output"; return "$FAKE_NGINX_TEST_EXIT" ;;
    *) return 0 ;;
  esac
}
`

let root = ''
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8')

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renew-certs-')).replaceAll('\\', '/')
  // A Windows checkout may have CRLF, which bash rejects.
  const script = readFileSync(join(process.cwd(), '..', 'deploy', 'edge', 'renew-certs.sh'), 'utf8').replaceAll('\r\n', '\n')
  writeFileSync(join(root, 'renew-certs.sh'), script)
  writeFileSync(join(root, 'docker-stand-in.sh'), DOCKER_STAND_IN)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function live(hostname: string, days: number) {
  const files = selfSignedCertificate(hostname, Date.now() + days * DAY)
  mkdirSync(join(root, 'letsencrypt', 'live', hostname), { recursive: true })
  writeFileSync(join(root, 'letsencrypt', 'live', hostname, 'fullchain.pem'), files.cert)
  writeFileSync(join(root, 'letsencrypt', 'live', hostname, 'privkey.pem'), files.key)
  return files
}

function run(input: { certbotExit?: number, output?: string, nginxTestExit?: number } = {}) {
  const result = spawnSync(bash, [`${root}/renew-certs.sh`], {
    encoding: 'utf8',
    env: {
      ...process.env,
      EDGE_ROOT: root,
      BASH_ENV: `${root}/docker-stand-in.sh`,
      FAKE_CERTBOT_EXIT: String(input.certbotExit ?? 0),
      FAKE_CERTBOT_OUTPUT: input.output ?? 'No renewals were attempted.',
      FAKE_NGINX_TEST_EXIT: String(input.nginxTestExit ?? 0),
    },
  })
  return { exit: result.status, docker: read('docker.log'), status: read('renew-status.txt') }
}

// Each run starts a few dozen processes, which is slow on a busy Windows machine.
describe('renew-certs.sh', { timeout: 30_000 }, () => {
  it('copies, reloads, and records success', () => {
    const files = live('ok.example.com', 60)
    const result = run()
    expect(result.exit).toBe(0)
    expect(result.status).toMatch(/^time=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\nresult=ok\noutput:\nNo renewals were attempted\./)
    expect(result.docker).toContain('nginx -s reload')
    expect(read('certs', 'ok.example.com', 'fullchain.pem')).toBe(files.cert)
    expect(certificateAlerts([], { edgeDir: root, publicEdge: true })).toEqual([])
  })

  it('still copies valid certificates and reloads when renewal fails, then exits with an error', () => {
    const files = live('ok.example.com', 60)
    live('old.example.com', -1)
    const secret = files.key.split('\n')[1]!
    const lines = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`).join('\n')
    const result = run({
      certbotExit: 1,
      output: `${lines}\n${files.key}Account ops@example.com could not renew old.example.com`,
    })
    expect(result.exit).toBe(1)
    expect(read('certs', 'ok.example.com', 'fullchain.pem')).toBe(files.cert)
    expect(read('certs', 'ok.example.com', 'privkey.pem')).toBe(files.key)
    expect(existsSync(join(root, 'certs', 'old.example.com'))).toBe(false)
    expect(result.docker).toContain('nginx -s reload')
    expect(result.status).toContain('result=failed')
    expect(result.status).toContain('could not renew old.example.com')
    expect(result.status).toContain('certbot renew failed.')
    expect(result.status).not.toContain('line 1\n')
    expect(result.status).not.toContain(secret)
    expect(result.status).not.toContain('PRIVATE KEY')
    expect(result.status).not.toContain('ops@example.com')
    expect(result.status.split('\n').length).toBeLessThan(26)
    expect(certificateAlerts([], { edgeDir: root, publicEdge: true })[0]!.message).toContain('Certificate renewal failed on')
  })

  it('does not load an nginx configuration that fails its test', () => {
    live('ok.example.com', 60)
    const result = run({ nginxTestExit: 1 })
    expect(result.exit).toBe(1)
    expect(result.docker).toContain('nginx -t')
    expect(result.docker).not.toContain('reload')
    expect(result.status).toContain('result=failed')
    expect(result.status).toContain('nginx test output')
  })
})
