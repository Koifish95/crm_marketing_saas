#!/usr/bin/env bash
set -euo pipefail

# Deploy, inspect, or roll back the Nuxxion marketing site on this hosting node.
# Touches only the nuxxion-marketing container and its probe. Never customer
# containers, volumes, networks, or images. Never prune or compose down.
#
# Usage (as root, normally through `pnpm vps site-deploy` from the workstation):
#   deploy-marketing-site.sh deploy <commit-sha> [--without-intake]
#   deploy-marketing-site.sh status
#   deploy-marketing-site.sh rollback

ACTION=${1:?Usage: deploy-marketing-site.sh deploy|status|rollback}
SIC_ROOT=${SIC_ROOT:-/opt/sic/crm_marketing_saas}
BRANCH=${BRANCH:-working}
CONTAINER=nuxxion-marketing
CANDIDATE=nuxxion-marketing-candidate
ENV_FILE=${MARKETING_SITE_ENV:-/etc/sic/marketing-site.env}
CP_ENV=${CONTROL_PLANE_ENV:-/etc/sic/control-plane.env}
STATE_DIR=${MARKETING_SITE_STATE:-/var/lib/sic}
PREVIOUS_FILE="$STATE_DIR/nuxxion-marketing.previous"
REGISTRY=ghcr.io/koifish95/nuxxion-marketing
LOCAL_IMAGE=nuxxion-marketing
CONTAINER_PORT=5050
CONTROL_PLANE_PORT=52100
HEALTH_TRIES=${HEALTH_TRIES:-30}
HEALTH_SLEEP=${HEALTH_SLEEP:-2}

if [[ ${MARKETING_SITE_TEST:-} != 1 && ${EUID} -ne 0 ]]; then
  echo "Run as root." >&2
  exit 1
fi

step() { printf '\n== %s\n' "$*"; }

env_value() {
  local file=$1 key=$2
  [[ -f $file ]] || return 0
  local line
  line=$(grep -E "^[[:space:]]*${key}=" "$file" | tail -n1 || true)
  [[ -n $line ]] || return 0
  local value=${line#*=}
  value=${value%$'\r'}
  if [[ $value == \"*\" ]]; then
    value=${value#\"}
    value=${value%\"}
  elif [[ $value == \'*\' ]]; then
    value=${value#\'}
    value=${value%\'}
  fi
  printf '%s' "$value"
}

site_port() {
  local raw
  raw=$(env_value "$CP_ENV" MARKETING_SITE_PORT)
  local port=${raw:-52050}
  if [[ ! $port =~ ^[0-9]+$ ]] || (( port < 1 || port > 65535 )); then
    echo "MARKETING_SITE_PORT ${raw:-$port} is not a valid TCP port." >&2
    exit 1
  fi
  if (( port == CONTROL_PLANE_PORT )); then
    echo "MARKETING_SITE_PORT cannot be the Control Plane port ${CONTROL_PLANE_PORT}." >&2
    exit 1
  fi
  if (( port >= 52200 && port <= 52299 )); then
    echo "MARKETING_SITE_PORT ${port} is inside the customer range 52200–52299." >&2
    exit 1
  fi
  printf '%s' "$port"
}

spare_port() {
  local port=$1
  local spare=$((port + 1))
  if (( spare == CONTROL_PLANE_PORT || (spare >= 52200 && spare <= 52299) || spare > 65535 )); then
    spare=$((port - 1))
  fi
  if (( spare == CONTROL_PLANE_PORT || (spare >= 52200 && spare <= 52299) || spare < 1 )); then
    echo "No spare loopback port is available beside ${port}." >&2
    exit 1
  fi
  printf '%s' "$spare"
}

require_env_file() {
  if [[ ! -f $ENV_FILE ]]; then
    echo "Missing ${ENV_FILE}. Copy deploy/hosting-node/env.marketing-site.example to that path and fill it in." >&2
    exit 1
  fi
  local mode
  mode=$(stat -c '%a' "$ENV_FILE")
  if [[ $mode != 600 ]]; then
    echo "${ENV_FILE} must be mode 0600 (currently ${mode})." >&2
    exit 1
  fi
}

intake_ready() {
  local url key
  url=$(env_value "$ENV_FILE" NUXT_LEAD_INTAKE_URL)
  key=$(env_value "$ENV_FILE" NUXT_LEAD_INTAKE_KEY)
  [[ -n ${url//[[:space:]]/} && -n ${key//[[:space:]]/} ]]
}

marketing_hostnames() {
  env_value "$CP_ENV" MARKETING_SITE_HOSTNAMES
}

health_ok() {
  local port=$1
  local body code
  body=$(mktemp)
  code=$(curl -s -o "$body" -m 5 -w '%{http_code}' "http://127.0.0.1:${port}/api/health" || true)
  if [[ $code == 200 ]] && grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' "$body"; then
    cat "$body"
    rm -f "$body"
    return 0
  fi
  rm -f "$body"
  return 1
}

wait_health() {
  local port=$1
  local _
  for _ in $(seq 1 "$HEALTH_TRIES"); do
    if health_ok "$port" >/dev/null; then
      return 0
    fi
    sleep "$HEALTH_SLEEP"
  done
  return 1
}

remove_named() {
  local name=$1
  if docker inspect "$name" >/dev/null 2>&1; then
    docker rm -f "$name" >/dev/null
  fi
}

run_site() {
  local name=$1 image=$2 host_port=$3
  docker run -d \
    --name "$name" \
    --restart unless-stopped \
    -p "127.0.0.1:${host_port}:${CONTAINER_PORT}" \
    --env-file "$ENV_FILE" \
    "$image" >/dev/null
}

image_release_id() {
  local ref=$1
  docker image inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$ref" \
    | awk -F= '/^RELEASE_ID=/{print substr($0, 12); exit}'
}

cleanup_worktree() {
  local work=${MARKETING_BUILD_WORK:-}
  [[ -n $work ]] || return 0
  git -C "$SIC_ROOT" worktree remove --force "$work" >/dev/null 2>&1 || true
  rm -rf "$work"
  MARKETING_BUILD_WORK=
}

resolve_image() {
  local sha=$1
  local short=${sha:0:12}
  local pulled="${REGISTRY}:${short}"
  if docker pull "$pulled" >/dev/null 2>&1; then
    local baked
    baked=$(image_release_id "$pulled")
    if [[ $baked == "$short" || $baked == "$sha" ]]; then
      echo "Pulled ${pulled}." >&2
      printf '%s' "$pulled"
      return 0
    fi
    echo "Registry image ${pulled} carries RELEASE_ID ${baked:-none}, not ${short}. Building on this host." >&2
  else
    echo "No CI image for ${short}, or the registry refused the pull. Building on this host." >&2
  fi

  MARKETING_BUILD_WORK=$(mktemp -d "${TMPDIR:-/tmp}/nuxxion-marketing-build.XXXXXX")
  rmdir "$MARKETING_BUILD_WORK"
  trap cleanup_worktree EXIT
  git -C "$SIC_ROOT" worktree add --detach "$MARKETING_BUILD_WORK" "$sha" >/dev/null
  if ! docker build -t "${LOCAL_IMAGE}:${short}" -f "$MARKETING_BUILD_WORK/marketing_site/Dockerfile" --build-arg "RELEASE_ID=${short}" "$MARKETING_BUILD_WORK" >&2; then
    cleanup_worktree
    trap - EXIT
    echo "Host build of ${LOCAL_IMAGE}:${short} failed." >&2
    exit 1
  fi
  cleanup_worktree
  trap - EXIT
  printf '%s' "${LOCAL_IMAGE}:${short}"
}

current_image() {
  if docker inspect "$CONTAINER" >/dev/null 2>&1; then
    docker inspect -f '{{.Image}}' "$CONTAINER"
  fi
}

save_previous() {
  local image=$1
  mkdir -p "$STATE_DIR"
  printf '%s\n' "$image" > "$PREVIOUS_FILE"
  chmod 0600 "$PREVIOUS_FILE"
}

# Call once the new container answers. A failed swap, or the same image again, keeps the rollback target there was.
remember_previous() {
  local image=$1
  if [[ -n $image && $image != "$(current_image)" ]]; then
    save_previous "$image"
  fi
}

restore_site() {
  local image=$1 port=$2
  remove_named "$CONTAINER"
  if [[ -z $image ]]; then
    echo "No previous image is available to restore." >&2
    return 1
  fi
  if ! run_site "$CONTAINER" "$image" "$port"; then
    echo "Could not start the previous image." >&2
    return 1
  fi
  if wait_health "$port"; then
    echo "Restored the previous image." >&2
    return 0
  fi
  echo "Previous image also failed to answer. Check: docker logs ${CONTAINER}" >&2
  return 1
}

sync_edge() {
  local hostnames body code
  hostnames=$(marketing_hostnames)
  if [[ -z ${hostnames//[[:space:],]/} ]]; then
    echo "MARKETING_SITE_HOSTNAMES is blank in ${CP_ENV}. The site is not on the public edge." >&2
    return 1
  fi

  body=$(mktemp)
  code=$(curl -s -o "$body" -m 180 -w '%{http_code}' \
    -X POST "http://127.0.0.1:${CONTROL_PLANE_PORT}/api/production-edge/sync" || true)
  if [[ $code != 200 ]]; then
    echo "Site container is up, but the Control Plane edge sync returned HTTP ${code:-none}." >&2
    echo "Set MARKETING_SITE_HOSTNAMES in ${CP_ENV}, restart sic-control-plane, then POST http://127.0.0.1:${CONTROL_PLANE_PORT}/api/production-edge/sync" >&2
    rm -f "$body"
    return 1
  fi
  if ! grep -Eq '"reloaded"[[:space:]]*:[[:space:]]*true' "$body"; then
    echo "Production edge did not reload nginx." >&2
    cat "$body" >&2
    rm -f "$body"
    return 1
  fi
  if grep -Eq '"status"[[:space:]]*:[[:space:]]*"failed"' "$body"; then
    echo "Production edge certificate setup failed." >&2
    cat "$body" >&2
    rm -f "$body"
    return 1
  fi
  # The first name, written the way the Control Plane reports it: lowercase, without a trailing dot.
  local canonical
  canonical=$(awk -F, '{ for (i = 1; i <= NF; i++) { gsub(/^[ \t]+|[ \t]+$/, "", $i); if ($i != "") { print tolower($i); exit } } }' <<< "$hostnames")
  canonical=${canonical%.}
  if [[ -n $canonical ]] && ! grep -Fq "\"hostname\":\"${canonical}\",\"role\":\"marketing-canonical\"" "$body"; then
    echo "Production edge sync did not report the marketing hostname ${canonical}." >&2
    cat "$body" >&2
    rm -f "$body"
    return 1
  fi
  if grep -Eq '"role":"marketing-[a-z]+","certificate":\{"status":"skipped"' "$body"; then
    echo "The site container is up, but a marketing hostname has no certificate, so visitors get a 503." >&2
    echo "Set EDGE_AUTO_CERT=true in ${CP_ENV} and restart sic-control-plane, or install the certificate. Then deploy again." >&2
    cat "$body" >&2
    rm -f "$body"
    return 1
  fi
  rm -f "$body"
  echo "Production edge regenerated."
  return 0
}

cmd_status() {
  local port
  port=$(site_port)
  echo "container=${CONTAINER}"
  if ! docker inspect "$CONTAINER" >/dev/null 2>&1; then
    echo "running=no"
    echo "answers=no"
    echo "The marketing site container is not present."
    return 3
  fi
  local running image
  running=$(docker inspect -f '{{.State.Running}}' "$CONTAINER")
  image=$(docker inspect -f '{{.Config.Image}}' "$CONTAINER")
  echo "running=${running}"
  echo "image=${image}"
  if [[ $running != true ]]; then
    echo "answers=no"
    return 3
  fi
  local body
  if body=$(health_ok "$port"); then
    echo "answers=yes"
    echo "health=${body}"
    echo "commit=$(printf '%s' "$body" | sed -n 's/.*"releaseId":"\([^"]*\)".*/\1/p')"
    return 0
  fi
  echo "answers=no"
  echo "commit=$(image_release_id "$image")"
  return 3
}

cmd_deploy() {
  local sha=${1:-}
  local without_intake=${2:-}
  if [[ ! $sha =~ ^[0-9a-f]{7,40}$ ]]; then
    echo "Expected a commit sha, got: ${sha}" >&2
    exit 1
  fi
  require_env_file
  if ! intake_ready && [[ $without_intake != --without-intake ]]; then
    echo "Lead intake URL or key is blank. The form would thank visitors and drop their request. Pass --without-intake to deploy anyway." >&2
    exit 1
  fi

  step "Fetch origin/${BRANCH}"
  git -C "$SIC_ROOT" fetch --quiet origin "$BRANCH"
  local target
  target=$(git -C "$SIC_ROOT" rev-parse --verify "${sha}^{commit}")
  if ! git -C "$SIC_ROOT" merge-base --is-ancestor "$target" "origin/${BRANCH}"; then
    echo "${target} is not on origin/${BRANCH}. Push it first." >&2
    exit 1
  fi
  echo "target ${target}"

  local port spare previous image
  port=$(site_port)
  spare=$(spare_port "$port")
  previous=$(current_image || true)

  step "Resolve image"
  image=$(resolve_image "$target")

  step "Check the new image on 127.0.0.1:${spare}"
  remove_named "$CANDIDATE"
  if ! docker run -d \
    --name "$CANDIDATE" \
    --restart no \
    -p "127.0.0.1:${spare}:${CONTAINER_PORT}" \
    --env-file "$ENV_FILE" \
    "$image" >/dev/null; then
    echo "The new image did not start on the spare port. Leaving the running site unchanged." >&2
    exit 1
  fi
  if ! wait_health "$spare"; then
    remove_named "$CANDIDATE"
    echo "The new image did not answer 200 on /api/health. Leaving the running site unchanged." >&2
    exit 1
  fi
  remove_named "$CANDIDATE"

  step "Swap ${CONTAINER} onto 127.0.0.1:${port}"
  remove_named "$CONTAINER"
  if ! run_site "$CONTAINER" "$image" "$port" || ! wait_health "$port"; then
    echo "The swapped container did not answer 200. Returning to the previous image." >&2
    restore_site "$previous" "$port" || true
    exit 1
  fi
  remember_previous "$previous"
  echo "nuxxion-marketing is answering on 127.0.0.1:${port} from ${target:0:12}."
  if ! sync_edge; then
    exit 1
  fi
}

cmd_rollback() {
  require_env_file
  if [[ ! -f $PREVIOUS_FILE ]]; then
    echo "No previous marketing-site image is recorded." >&2
    exit 1
  fi
  local previous port spare
  previous=$(tr -d '[:space:]' < "$PREVIOUS_FILE")
  if [[ -z $previous ]]; then
    echo "No previous marketing-site image is recorded." >&2
    exit 1
  fi
  port=$(site_port)
  spare=$(spare_port "$port")
  local current
  current=$(current_image || true)

  step "Check the previous image on 127.0.0.1:${spare}"
  remove_named "$CANDIDATE"
  if ! docker run -d \
    --name "$CANDIDATE" \
    --restart no \
    -p "127.0.0.1:${spare}:${CONTAINER_PORT}" \
    --env-file "$ENV_FILE" \
    "$previous" >/dev/null; then
    echo "The previous image did not start on the spare port. Leaving the running site unchanged." >&2
    exit 1
  fi
  if ! wait_health "$spare"; then
    remove_named "$CANDIDATE"
    echo "The previous image did not answer 200. Leaving the running site unchanged." >&2
    exit 1
  fi
  remove_named "$CANDIDATE"

  step "Return ${CONTAINER} to the previous image"
  remove_named "$CONTAINER"
  if ! run_site "$CONTAINER" "$previous" "$port" || ! wait_health "$port"; then
    echo "Rollback container did not answer 200." >&2
    restore_site "$current" "$port" || true
    exit 1
  fi
  remember_previous "$current"
  echo "nuxxion-marketing is back on the previous image."
}

case $ACTION in
  deploy)
    cmd_deploy "${2:-}" "${3:-}"
    ;;
  status)
    cmd_status
    ;;
  rollback)
    cmd_rollback
    ;;
  *)
    echo "Unknown action ${ACTION}. Use deploy, status, or rollback." >&2
    exit 1
    ;;
esac
