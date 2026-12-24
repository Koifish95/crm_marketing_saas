import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const SCRIPT = join(here, '..', 'deploy', 'hosting-node', 'deploy-marketing-site.sh')
const SHA = 'aaaaaaaaaaaabbbbbbbbbbbbccccccccccccdddd'
const SHORT = SHA.slice(0, 12)
const SECRET = 'super-secret-intake-key-do-not-print'

function bashBin() {
  if (process.platform === 'win32') {
    const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe'
    if (existsSync(gitBash)) return gitBash
  }
  return 'bash'
}

function unixPath(value) {
  if (process.platform !== 'win32') return value
  return value.replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`).replaceAll('\\', '/')
}

function writeExec(path, contents) {
  writeFileSync(path, contents.replaceAll('\r\n', '\n'))
  try {
    chmodSync(path, 0o755)
  } catch {
    // Windows uses the bash shebang through Git bash.
  }
}

function sandbox(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'nuxxion-site-'))
  const bin = join(root, 'bin')
  const state = join(root, 'state')
  const etc = join(root, 'etc')
  mkdirSync(bin)
  mkdirSync(state)
  mkdirSync(join(state, 'containers'))
  mkdirSync(etc)
  mkdirSync(join(root, 'repo'))

  writeExec(join(bin, 'docker'), `#!/usr/bin/env bash
set -euo pipefail
STATE=\${DOCKER_FAKE_STATE:?}
mkdir -p "\$STATE/containers" "\$STATE/images" "\$STATE/release"
printf '%s\\n' "\$*" >> "\$STATE/log"
cmd=\$1
shift
key() { printf '%s' "\$1" | tr '/:' '__'; }
case \$cmd in
  pull)
    ref=\$1
    if [[ \${PULL_FAIL:-} == 1 ]]; then exit 1; fi
    printf '%s\\n' "\${ref##*:}" > "\$STATE/release/\$(key "\$ref")"
    printf '%s\\n' "\$ref" > "\$STATE/images/\$(key "\$ref")"
    exit 0
    ;;
  build)
    tag=""
    while [[ \$# -gt 0 ]]; do
      if [[ \$1 == -t ]]; then tag=\$2; shift 2; continue; fi
      shift
    done
    printf '%s\\n' "\${tag##*:}" > "\$STATE/release/\$(key "\$tag")"
    printf '%s\\n' "\$tag" > "\$STATE/images/\$(key "\$tag")"
    exit 0
    ;;
  inspect)
    fmt=""
    name=""
    while [[ \$# -gt 0 ]]; do
      if [[ \$1 == -f ]]; then fmt=\$2; shift 2; continue; fi
      name=\$1
      shift
    done
    file="\$STATE/containers/\$name"
    [[ -f \$file ]] || exit 1
    image=\$(sed -n '1p' "\$file")
    port=\$(sed -n '2p' "\$file")
    running=\$(sed -n '3p' "\$file")
    case \$fmt in
      *State.Running*) printf '%s\\n' "\$running" ;;
      *Config.Image*) printf '%s\\n' "\$image" ;;
      *Image*) printf '%s\\n' "\$image" ;;
      *) printf '%s\\n' "\$name" ;;
    esac
    exit 0
    ;;
  image)
    [[ \$1 == inspect ]] || exit 1
    shift
    fmt=""
    ref=""
    while [[ \$# -gt 0 ]]; do
      if [[ \$1 == -f ]]; then fmt=\$2; shift 2; continue; fi
      ref=\$1
      shift
    done
    rel="\$STATE/release/\$(key "\$ref")"
    if [[ -f \$rel ]]; then
      printf 'RELEASE_ID=%s\\n' "\$(cat "\$rel")"
    else
      printf 'RELEASE_ID=%s\\n' "\${ref##*:}"
    fi
    exit 0
    ;;
  run)
    name=""
    port=""
    image=""
    while [[ \$# -gt 0 ]]; do
      case \$1 in
        --name) name=\$2; shift 2 ;;
        -p)
          port=\${2#127.0.0.1:}
          port=\${port%%:*}
          shift 2
          ;;
        --restart|--env-file) shift 2 ;;
        -d) shift ;;
        *) image=\$1; shift ;;
      esac
    done
    if [[ \${FAIL_RUN_NAME:-} == "\$name" ]]; then exit 1; fi
    if [[ \${FAIL_RUN_IMAGE:-} == "\$image" && \$name == nuxxion-marketing ]]; then exit 1; fi
    printf '%s\\n%s\\ntrue\\n' "\$image" "\$port" > "\$STATE/containers/\$name"
    printf 'started\\n'
    exit 0
    ;;
  rm)
    name=\${@: -1}
    rm -f "\$STATE/containers/\$name"
    exit 0
    ;;
  *)
    echo "unexpected docker \$cmd" >&2
    exit 1
    ;;
esac
`)

  writeExec(join(bin, 'git'), `#!/usr/bin/env bash
set -euo pipefail
if [[ \$1 == -C ]]; then shift 2; fi
cmd=\$1
shift
case \$cmd in
  fetch) exit 0 ;;
  rev-parse) printf '%s\\n' '${SHA}'; exit 0 ;;
  merge-base)
    if [[ \${MERGE_BASE_FAIL:-} == 1 ]]; then exit 1; fi
    exit 0
    ;;
  worktree)
    if [[ \$1 == add ]]; then
      dest=\${@: -2:1}
      mkdir -p "\$dest/marketing_site"
      printf 'FROM scratch\\n' > "\$dest/marketing_site/Dockerfile"
      exit 0
    fi
    if [[ \$1 == remove ]]; then
      dest=\${@: -1}
      rm -rf "\$dest"
      exit 0
    fi
    exit 0
    ;;
  *) exit 0 ;;
esac
`)

  writeExec(join(bin, 'curl'), `#!/usr/bin/env bash
set -euo pipefail
STATE=\${DOCKER_FAKE_STATE:?}
out=""
url=""
write_code=0
while [[ \$# -gt 0 ]]; do
  case \$1 in
    -o) out=\$2; shift 2 ;;
    -w) write_code=1; shift 2 ;;
    -m|-X) shift 2 ;;
    -s) shift ;;
    http*) url=\$1; shift ;;
    *) shift ;;
  esac
done
if [[ \$url == *"/api/health"* ]]; then
  port=\${url#*127.0.0.1:}
  port=\${port%%/*}
  healthy=0
  body='{"ok":false}'
  code=503
  for file in "\$STATE/containers/"*; do
    [[ -f \$file ]] || continue
    cport=\$(sed -n '2p' "\$file")
    image=\$(sed -n '1p' "\$file")
    if [[ \$cport == "\$port" ]]; then
      if [[ \${FAIL_HEALTH_IMAGE:-} == "\$image" || \${FAIL_HEALTH_PORT:-} == "\$port" ]]; then
        healthy=0
      else
        healthy=1
        rel=\${image##*:}
        body='{"ok":true,"releaseId":"'"\$rel"'"}'
        code=200
      fi
    fi
  done
  if [[ -n \$out ]]; then printf '%s' "\$body" > "\$out"; else printf '%s' "\$body"; fi
  if [[ \$write_code == 1 ]]; then printf '%s' "\$code"; fi
  exit 0
fi
if [[ \$url == *"/api/production-edge/sync"* ]]; then
  code=\${SYNC_CODE:-200}
  body=\${SYNC_BODY:-'{"edge":{"written":true,"reloaded":true,"relaunched":false,"hostnames":[{"hostname":"nuxxion.com","role":"marketing-canonical","certificate":{"status":"present"}}]}}'}
  if [[ -n \$out ]]; then printf '%s' "\$body" > "\$out"; else printf '%s' "\$body"; fi
  if [[ \$write_code == 1 ]]; then printf '%s' "\$code"; fi
  exit 0
fi
exit 1
`)

  writeExec(join(bin, 'sleep'), `#!/usr/bin/env bash
exit 0
`)

  writeExec(join(bin, 'stat'), `#!/usr/bin/env bash
set -euo pipefail
if [[ \${1:-} == -c && \${2:-} == %a ]]; then
  printf '%s\\n' "\${STAT_MODE:-600}"
  exit 0
fi
exec /usr/bin/stat "$@"
`)

  const envFile = join(etc, 'marketing-site.env')
  const cpEnv = join(etc, 'control-plane.env')
  writeFileSync(envFile, overrides.envFile ?? `NUXT_LEAD_INTAKE_URL=https://sales.example/intake\nNUXT_LEAD_INTAKE_KEY=${SECRET}\n`)
  writeFileSync(cpEnv, overrides.cpEnv ?? 'MARKETING_SITE_HOSTNAMES=nuxxion.com,www.nuxxion.com\nMARKETING_SITE_PORT=52050\n')
  spawnSync(bashBin(), ['-lc', `chmod 755 '${unixPath(bin)}'/*; chmod 600 '${unixPath(envFile)}'`], { encoding: 'utf8' })

  return { root, bin, state, envFile, cpEnv }
}

function runSite(box, args, extraEnv = {}) {
  const env = {
    ...process.env,
    MARKETING_SITE_TEST: '1',
    MARKETING_SITE_ENV: unixPath(box.envFile),
    CONTROL_PLANE_ENV: unixPath(box.cpEnv),
    MARKETING_SITE_STATE: unixPath(box.state),
    SIC_ROOT: unixPath(join(box.root, 'repo')),
    DOCKER_FAKE_STATE: unixPath(box.state),
    HEALTH_TRIES: '2',
    HEALTH_SLEEP: '0',
    ...extraEnv,
  }
  const quoted = [unixPath(SCRIPT), ...args].map(value => `'${String(value).replaceAll("'", `'\\''`)}'`).join(' ')
  const result = spawnSync(bashBin(), ['-lc', `export PATH='${unixPath(box.bin)}':"$PATH"; bash ${quoted}`], {
    encoding: 'utf8',
    env,
  })
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    output: `${result.stdout || ''}${result.stderr || ''}`,
  }
}

function dockerLog(box) {
  const path = join(box.state, 'log')
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}

test('site-deploy asks first unless --yes', () => {
  const src = readFileSync(join(here, 'vps.mjs'), 'utf8')
  assert.match(src, /case 'site-deploy':[\s\S]*if \(!yes && !\(await confirm/)
  assert.match(src, /--without-intake/)
})

test('deploy refuses blank intake and never prints the key', () => {
  const box = sandbox({
    envFile: `NUXT_LEAD_INTAKE_URL=\nNUXT_LEAD_INTAKE_KEY=${SECRET}\n`,
  })
  const refused = runSite(box, ['deploy', SHA])
  assert.equal(refused.status, 1)
  assert.match(refused.output, /Lead intake URL or key is blank/)
  assert.doesNotMatch(refused.output, new RegExp(SECRET))
})

test('deploy --without-intake proceeds when intake is blank', () => {
  const box = sandbox({
    envFile: 'NUXT_LEAD_INTAKE_URL=\nNUXT_LEAD_INTAKE_KEY=\n',
  })
  const result = runSite(box, ['deploy', SHA, '--without-intake'])
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /nuxxion-marketing is answering/)
  assert.match(dockerLog(box), /pull ghcr.io\/koifish95\/nuxxion-marketing:aaaaaaaaaaaa/)
})

test('deploy falls back to a host build when the registry has no image', () => {
  const box = sandbox()
  const result = runSite(box, ['deploy', SHA], { PULL_FAIL: '1' })
  assert.equal(result.status, 0, result.output)
  assert.match(result.output, /Building on this host/)
  assert.match(dockerLog(box), /build -t nuxxion-marketing:aaaaaaaaaaaa/)
})

test('candidate health failure leaves the running site unchanged', () => {
  const box = sandbox()
  writeFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'nuxxion-marketing:oldoldoldold\n52050\ntrue\n')
  const result = runSite(box, ['deploy', SHA], { FAIL_HEALTH_PORT: '52051' })
  assert.equal(result.status, 1)
  assert.match(result.output, /Leaving the running site unchanged/)
  assert.equal(readFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'utf8').split('\n')[0], 'nuxxion-marketing:oldoldoldold')
})

test('deploy refuses a commit that is not on origin/working', () => {
  const box = sandbox()
  const result = runSite(box, ['deploy', SHA], { MERGE_BASE_FAIL: '1' })
  assert.equal(result.status, 1)
  assert.match(result.output, /is not on origin\/working/)
  assert.equal(dockerLog(box).includes('pull '), false)
})

test('deploy refuses marketing-site.env that is not mode 0600', () => {
  const box = sandbox()
  const result = runSite(box, ['deploy', SHA], { STAT_MODE: '644' })
  assert.equal(result.status, 1)
  assert.match(result.output, /must be mode 0600 \(currently 644\)/)
  assert.equal(dockerLog(box).includes('pull '), false)
})

test('replacement start failure restores the previous image', () => {
  const box = sandbox()
  writeFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'nuxxion-marketing:oldoldoldold\n52050\ntrue\n')
  writeFileSync(join(box.state, 'nuxxion-marketing.previous'), 'nuxxion-marketing:olderolder00\n')
  const result = runSite(box, ['deploy', SHA], { FAIL_RUN_IMAGE: 'ghcr.io/koifish95/nuxxion-marketing:aaaaaaaaaaaa' })
  assert.equal(result.status, 1)
  assert.match(result.output, /Returning to the previous image/)
  const restored = readFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'utf8')
  assert.match(restored, /nuxxion-marketing:oldoldoldold/)
  assert.equal(readFileSync(join(box.state, 'nuxxion-marketing.previous'), 'utf8').trim(), 'nuxxion-marketing:olderolder00')
})

test('replacement health failure after swap restores the previous image', () => {
  const box = sandbox()
  writeFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'nuxxion-marketing:oldoldoldold\n52050\ntrue\n')
  writeFileSync(join(box.state, 'nuxxion-marketing.previous'), 'nuxxion-marketing:olderolder00\n')
  const result = runSite(box, ['deploy', SHA], { FAIL_HEALTH_PORT: '52050' })
  assert.equal(result.status, 1)
  assert.match(result.output, /The swapped container did not answer 200/)
  assert.match(result.output, /Returning to the previous image/)
  const restored = readFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'utf8')
  assert.match(restored, /nuxxion-marketing:oldoldoldold/)
  assert.equal(readFileSync(join(box.state, 'nuxxion-marketing.previous'), 'utf8').trim(), 'nuxxion-marketing:olderolder00')
  assert.equal(existsSync(join(box.state, 'containers', 'nuxxion-marketing-candidate')), false)
})

test('the rollback target is the image before the last change, also after the same commit is deployed again', () => {
  const box = sandbox()
  const target = () => readFileSync(join(box.state, 'nuxxion-marketing.previous'), 'utf8').trim()
  writeFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'nuxxion-marketing:oldoldoldold\n52050\ntrue\n')
  for (let run = 0; run < 2; run += 1) {
    const result = runSite(box, ['deploy', SHA])
    assert.equal(result.status, 0, result.output)
    assert.equal(target(), 'nuxxion-marketing:oldoldoldold')
  }
})

test('deploy fails when edge sync does not reload nginx', () => {
  const box = sandbox()
  const result = runSite(box, ['deploy', SHA], {
    SYNC_BODY: '{"edge":{"written":true,"reloaded":false,"reason":"nginx reload failed","hostnames":[{"hostname":"nuxxion.com"}]}}',
  })
  assert.equal(result.status, 1)
  assert.match(result.output, /did not reload nginx/)
})

test('deploy fails when a marketing hostname has no certificate', () => {
  const entry = (hostname, role, status) => ({ hostname, role, certificate: { status } })
  const body = (...hostnames) => JSON.stringify({ edge: { written: true, reloaded: true, relaunched: false, hostnames } })
  for (const [canonical, alias] of [['skipped', 'present'], ['present', 'skipped']]) {
    const result = runSite(sandbox(), ['deploy', SHA], {
      SYNC_BODY: body(entry('nuxxion.com', 'marketing-canonical', canonical), entry('www.nuxxion.com', 'marketing-alias', alias)),
    })
    assert.equal(result.status, 1)
    assert.match(result.output, /has no certificate, so visitors get a 503/)
  }
  // A customer site without a certificate is not this command's business.
  const other = runSite(sandbox(), ['deploy', SHA], {
    SYNC_BODY: body(entry('academy.example.com', 'environment', 'skipped'), entry('nuxxion.com', 'marketing-canonical', 'present')),
  })
  assert.equal(other.status, 0, other.output)
})

test('deploy accepts a site name written with capitals, spaces or a trailing dot', () => {
  for (const names of ['Nuxxion.com,www.nuxxion.com', ' nuxxion.com. , www.nuxxion.com', ',NUXXION.COM']) {
    const result = runSite(sandbox({ cpEnv: `MARKETING_SITE_HOSTNAMES=${names}\nMARKETING_SITE_PORT=52050\n` }), ['deploy', SHA])
    assert.equal(result.status, 0, result.output)
  }
})

test('deploy fails when edge sync reports only a customer name under the same domain', () => {
  const result = runSite(sandbox(), ['deploy', SHA], {
    SYNC_BODY: '{"edge":{"written":true,"reloaded":true,"hostnames":[{"hostname":"academy.nuxxion.com","role":"environment","certificate":{"status":"present"}}]}}',
  })
  assert.equal(result.status, 1)
  assert.match(result.output, /did not report the marketing hostname nuxxion\.com/)
})

test('deploy fails when marketing hostnames are blank', () => {
  const box = sandbox({ cpEnv: 'MARKETING_SITE_HOSTNAMES=\nMARKETING_SITE_PORT=52050\n' })
  const result = runSite(box, ['deploy', SHA])
  assert.equal(result.status, 1)
  assert.match(result.output, /MARKETING_SITE_HOSTNAMES is blank/)
})

test('status reports the running commit and rollback returns to the previous image', () => {
  const box = sandbox()
  const deployed = runSite(box, ['deploy', SHA])
  assert.equal(deployed.status, 0, deployed.output)
  writeFileSync(join(box.state, 'nuxxion-marketing.previous'), 'nuxxion-marketing:oldoldoldold\n')
  writeFileSync(join(box.state, 'release', 'nuxxion-marketing_oldoldoldold'), 'oldoldoldold\n')
  const status = runSite(box, ['status'])
  assert.equal(status.status, 0, status.output)
  assert.match(status.output, /answers=yes/)
  assert.match(status.output, /commit=aaaaaaaaaaaa/)
  const rolled = runSite(box, ['rollback'])
  assert.equal(rolled.status, 0, rolled.output)
  const live = readFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'utf8')
  assert.match(live, /nuxxion-marketing:oldoldoldold/)
})

test('site commands never prune, compose down, or touch customer containers', () => {
  const box = sandbox()
  writeFileSync(join(box.state, 'containers', 'nuxxion-marketing'), 'nuxxion-marketing:oldoldoldold\n52050\ntrue\n')
  writeFileSync(join(box.state, 'nuxxion-marketing.previous'), 'nuxxion-marketing:prevprevprev\n')
  const deployed = runSite(box, ['deploy', SHA])
  assert.equal(deployed.status, 0, deployed.output)
  const status = runSite(box, ['status'])
  assert.equal(status.status, 0, status.output)
  writeFileSync(join(box.state, 'nuxxion-marketing.previous'), 'nuxxion-marketing:prevprevprev\n')
  const rolled = runSite(box, ['rollback'])
  assert.equal(rolled.status, 0, rolled.output)
  const log = dockerLog(box)
  assert.doesNotMatch(log, /\bprune\b/)
  assert.doesNotMatch(log, /\bdown\b/)
  assert.doesNotMatch(log, /lab-|customer|5220/)
})
