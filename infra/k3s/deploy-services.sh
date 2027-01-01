#!/usr/bin/env bash
# ── Deploy Aweborn services on the VPS ───────────────────────────────
#
# Run ON the VPS as ubuntu. One path for CI and humans:
#
#   ~/aweborn/infra/k3s/deploy-services.sh sync-service genai-service
#   ~/aweborn/infra/k3s/deploy-services.sh all
#   ~/aweborn/infra/k3s/deploy-services.sh behind        # only what is behind origin/main
#   ~/aweborn/infra/k3s/deploy-services.sh plan          # say what is behind; deploy nothing
#   ~/aweborn/infra/k3s/deploy-services.sh verify <sha>  # fail if a service is behind <sha>
#
# Services: sync-service  genai-service  agent-runner  caddy
#
# CI (.github/workflows/deploy.yml) connects over an ephemeral Tailscale node
# with a deploy-only SSH key whose forced command is this script; the request
# arrives in $SSH_ORIGINAL_COMMAND and is checked against the forms above
# (anything else is rejected).
#
# What is behind is decided HERE, from the commit each service really runs
# (the tag of its image; for caddy an annotation written after a deploy), and
# not from one push's diff. A deploy run that was cancelled or failed therefore
# loses nothing: the next run finds the service behind and deploys it
# (2027-01-01: two pushes were never deployed and the runs after them were
# green; HANDOFF.md → CI server deploys).
#
# Per app service: sync repo to origin/main → build image :<sha> + :latest →
# smoke-test /health against throwaway storage → import into k3s → roll out
# :<sha> → soak → automatic rollback on failure. Caddy: validate Caddyfile →
# apply → restart only if config changed → HTTPS check → rollback on failure.
# First install (fresh box, no caddy-config yet): apply → wait for pods →
# wait for certs (warning only: they need DNS pointing at this box).
#
# Secrets are NEVER applied here (secrets.example.yaml is only a template).
# Stops at the first failing service; services after it are not deployed.
set -euo pipefail

REPO_DIR="${REPO_DIR:-$HOME/aweborn}"
NS="aweborn"
REGISTRY="ghcr.io/aweborn"
KUBECTL="sudo k3s kubectl"
ALL_SERVICES=(sync-service genai-service agent-runner caddy) # deploy order
KEEP_IMAGES=5

log()  { printf '\n\033[1;36m▶ %s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m✔ %s\033[0m\n' "$*"; }
die()  { printf '\n\033[1;31m✖ %s\033[0m\n' "$*" >&2; exit 1; }

# ── The request: from the arguments, or from the deploy key's forced command ─
SYNCED=0
if [[ "${1:-}" == "--synced" ]]; then SYNCED=1; shift; fi
REQ=("$@")
if [[ ${#REQ[@]} -eq 0 && -n "${SSH_ORIGINAL_COMMAND:-}" ]]; then
  read -r -a REQ <<<"$SSH_ORIGINAL_COMMAND"
fi
USAGE="usage: deploy-services.sh <service...|all|behind> | plan | verify <sha>  (services: ${ALL_SERVICES[*]})"
[[ ${#REQ[@]} -gt 0 ]] || die "$USAGE"

# ── Stage 1: lock + sync repo, then re-exec the freshly pulled script ─
# The request is checked in stage 2, by the script as it is on origin/main, so
# a form added later is known the first time it is sent. It travels as
# arguments and is never evaluated.
if [[ $SYNCED -eq 0 ]]; then
  # One deploy at a time. fd 9 (and the lock) is inherited by the re-exec.
  exec 9>"${LOCK_FILE:-/tmp/aweborn-deploy.lock}"
  flock -n 9 || die "another deploy is running"

  # Always deploy exactly origin/main (a leaked deploy key can't deploy
  # anything else). Refuse if the VPS checkout has local changes.
  log "Syncing $REPO_DIR to origin/main"
  cd "$REPO_DIR"
  git fetch -q origin main
  if ! git diff --quiet || ! git diff --cached --quiet; then
    die "VPS checkout has uncommitted changes; refusing to deploy"
  fi
  git checkout -q main
  git merge -q --ff-only origin/main
  exec bash "$REPO_DIR/infra/k3s/deploy-services.sh" --synced "${REQ[@]}"
fi

cd "$REPO_DIR"

# ── Which services are behind ────────────────────────────────────────
# The files whose change means a service must be deployed again. This is the
# one list: the workflow asks this script and keeps no list of its own.
# (A change to this script alone deploys nothing.)
service_paths() {
  case "$1" in
    sync-service)  echo "server/sync-service shared infra/k3s/sync-service-deployment.yaml .dockerignore" ;;
    genai-service) echo "server/genai-service infra/k3s/genai-service-deployment.yaml" ;;
    agent-runner)  echo "server/agent-runner infra/k3s/agent-runner-deployment.yaml" ;;
    caddy)         echo "infra/k3s/caddy-ingress.yaml infra/k3s/caddy-pvc.yaml" ;;
  esac
}

# The commit a service runs, or nothing when it cannot be told. An app service:
# the tag of the image its Deployment asks for (a rollback puts the old tag
# back, so this stays true after a failed rollout). Caddy runs an upstream
# image, so deploy_caddy writes the commit on the DaemonSet instead.
DEPLOYED_ANNOTATION="aweborn.org/deployed-commit"
deployed_commit() {
  local v
  case "$1" in
    caddy)
      v="$($KUBECTL -n "$NS" get daemonset/caddy -o 'jsonpath={.metadata.annotations.aweborn\.org/deployed-commit}' 2>/dev/null || true)" ;;
    *)
      v="$($KUBECTL -n "$NS" get "deployment/$1" -o 'jsonpath={.spec.template.spec.containers[0].image}' 2>/dev/null || true)"
      [[ "$v" == "$REGISTRY/$1:"* ]] && v="${v##*:}" || v="" ;;
  esac
  [[ "$v" =~ ^[0-9a-f]{7,40}$ ]] && echo "$v" || true
}

# service_behind <service> <target commit>: sets WHY and returns 0 when the
# service does not yet run what <target> holds for it. It is up to date when
# the commit it runs already contains <target> (a later run deployed further),
# or when none of its files differ between the two.
service_behind() {
  local svc="$1" target="$2" have
  have="$(deployed_commit "$svc")"
  RUNS="${have:-unknown}"
  if [[ -z "$have" ]]; then WHY="the commit it runs cannot be told"; return 0; fi
  if ! git cat-file -e "$have^{commit}" 2>/dev/null; then WHY="it runs $have, which is not a commit of this repository"; return 0; fi
  if git merge-base --is-ancestor "$target" "$have"; then WHY=""; return 1; fi
  local -a paths; read -r -a paths <<<"$(service_paths "$svc")"
  local n; n="$(git diff --name-only "$have" "$target" -- "${paths[@]}" | wc -l | tr -d ' ')"
  if [[ "$n" -eq 0 ]]; then WHY=""; return 1; fi
  WHY="$n of its files differ between $have and ${target:0:12}"
  return 0
}

# Prints one line per service and sets BEHIND to those behind <target>.
survey() {
  local target svc
  target="$(git rev-parse "$1^{commit}")"
  BEHIND=()
  for svc in "${ALL_SERVICES[@]}"; do
    if service_behind "$svc" "$target"; then
      BEHIND+=("$svc")
      printf '  %-14s BEHIND      runs %s: %s\n' "$svc" "$RUNS" "$WHY"
    else
      printf '  %-14s up to date  runs %s\n' "$svc" "$RUNS"
    fi
  done
}

# ── Check the request ────────────────────────────────────────────────
case "${REQ[0]}" in
  plan)
    # For CI: what a deploy of "behind" would do now. The last line is read by
    # the workflow ("services=" followed by nothing means nothing is behind).
    [[ ${#REQ[@]} -eq 1 ]] || die "$USAGE"
    echo "Services against origin/main ($(git rev-parse --short=12 HEAD)):"
    survey HEAD
    echo "services=${BEHIND[*]}"
    exit 0 ;;
  verify)
    # For CI, after a deploy: fails when a service is still behind the commit
    # the run was started for. A service that already runs something newer
    # passes, so a run overtaken by a later push does not fail here.
    [[ ${#REQ[@]} -eq 2 && "${REQ[1]}" =~ ^[0-9a-f]{7,40}$ ]] || die "$USAGE"
    git cat-file -e "${REQ[1]}^{commit}" 2>/dev/null || die "verify: ${REQ[1]} is not a commit on this server's checkout"
    git merge-base --is-ancestor "${REQ[1]}" HEAD || die "verify: ${REQ[1]} is not on main"
    echo "Services against ${REQ[1]:0:12}:"
    survey "${REQ[1]}"
    [[ ${#BEHIND[@]} -eq 0 ]] || die "behind ${REQ[1]:0:12} after the deploy: ${BEHIND[*]}"
    ok "every service runs what ${REQ[1]:0:12} holds for it"
    exit 0 ;;
esac

SERVICES=()
if [[ "${REQ[0]}" == "behind" ]]; then
  [[ ${#REQ[@]} -eq 1 ]] || die "$USAGE"
  echo "Services against origin/main ($(git rev-parse --short=12 HEAD)):"
  survey HEAD
  SERVICES=("${BEHIND[@]}")
  if [[ ${#SERVICES[@]} -eq 0 ]]; then ok "nothing is behind; nothing to deploy"; exit 0; fi
else
  for r in "${REQ[@]}"; do
    [[ "$r" == "all" ]] && continue
    printf '%s\n' "${ALL_SERVICES[@]}" | grep -qxF -- "$r" || die "unknown service: '$r'"
  done
  for s in "${ALL_SERVICES[@]}"; do
    for r in "${REQ[@]}"; do
      if [[ "$r" == "all" || "$r" == "$s" ]]; then SERVICES+=("$s"); break; fi
    done
  done
fi

SHA="$(git rev-parse --short=12 HEAD)"
echo "Deploying $SHA ($(git log -1 --format=%s)): ${SERVICES[*]}"
$KUBECTL apply -f infra/k3s/namespace.yaml >/dev/null

# ── App services (Deployment + image) ────────────────────────────────
service_config() {
  MANIFEST="infra/k3s/$1-deployment.yaml"
  SMOKE_ENV=()
  case "$1" in
    sync-service)
      DOCKERFILE=server/sync-service/Dockerfile; CONTEXT=.   # needs shared/
      PORT=1234; ENTRY=dist/server/sync-service/src/index.js
      SMOKE_ENV=(-e DB_PATH=/tmp/smoke.db) ;;
    genai-service)
      DOCKERFILE=server/genai-service/Dockerfile; CONTEXT=server/genai-service
      PORT=3001; ENTRY=dist/index.js ;;
    agent-runner)
      DOCKERFILE=server/agent-runner/Dockerfile; CONTEXT=server/agent-runner
      PORT=3002; ENTRY=dist/index.js
      SMOKE_ENV=(-e DATA_DIR=/tmp) ;;
  esac
}

deploy_app() {
  local svc="$1" image="$REGISTRY/$1"
  service_config "$svc"

  log "[$svc] Building $image:$SHA"
  sudo docker build -q -f "$DOCKERFILE" -t "$image:$SHA" -t "$image:latest" "$CONTEXT" >/dev/null

  log "[$svc] Smoke test (/health, throwaway storage)"
  local out
  out="$(sudo docker run --rm "${SMOKE_ENV[@]}" -e PORT="$PORT" \
      -e SMOKE_ENTRY="$ENTRY" -e SMOKE_PORT="$PORT" \
      --entrypoint sh "$image:$SHA" -c '
    node "$SMOKE_ENTRY" & pid=$!
    for i in 1 2 3 4 5 6 7 8 9 10; do
      sleep 1
      if r=$(wget -qO- "http://127.0.0.1:$SMOKE_PORT/health" 2>/dev/null); then
        echo "$r"; kill $pid; wait $pid 2>/dev/null; exit 0
      fi
      kill -0 $pid 2>/dev/null || exit 1
    done
    exit 1' 2>&1)" || { echo "$out" >&2; die "[$svc] smoke test failed; production untouched"; }
  echo "$out" | grep -q '"status":"ok"' || die "[$svc] unexpected /health response: $out"
  ok "health ok"

  log "[$svc] Importing into k3s"
  sudo docker save "$image:$SHA" | sudo k3s ctr images import - >/dev/null

  local prev
  prev="$($KUBECTL -n "$NS" get "deployment/$svc" -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true)"
  log "[$svc] Rolling out ${prev:-<none>} → $image:$SHA"
  # apply can't flip a live RollingUpdate Deployment to Recreate (the defaulted
  # rollingUpdate block is rejected), so switch the strategy first.
  if grep -q 'type: Recreate' "$MANIFEST" && [[ -n "$prev" ]] &&
     [[ "$($KUBECTL -n "$NS" get "deployment/$svc" -o jsonpath='{.spec.strategy.type}')" != "Recreate" ]]; then
    $KUBECTL -n "$NS" patch "deployment/$svc" --type=json \
      -p '[{"op":"remove","path":"/spec/strategy/rollingUpdate"},{"op":"replace","path":"/spec/strategy/type","value":"Recreate"}]'
  fi
  sed "s#image: $image:latest#image: $image:$SHA#" "$MANIFEST" | $KUBECTL apply -f -
  if [[ "$prev" == "$image:$SHA" ]]; then
    $KUBECTL -n "$NS" rollout restart "deployment/$svc" # same commit: force restart
  fi

  rollback_app() {
    printf '\n\033[1;31m✖ [%s] %s — rolling back\033[0m\n' "$svc" "$1" >&2
    $KUBECTL -n "$NS" logs "deployment/$svc" -c "$svc" --tail=30 >&2 || true
    $KUBECTL -n "$NS" rollout undo "deployment/$svc" || true
    $KUBECTL -n "$NS" rollout status "deployment/$svc" --timeout=120s || true
    exit 1
  }
  $KUBECTL -n "$NS" rollout status "deployment/$svc" --timeout=180s || rollback_app "rollout did not become ready"

  log "[$svc] Soak (15s)"
  sleep 15
  # Every live (non-terminating) pod must be ready with zero restarts.
  local bad
  bad="$($KUBECTL -n "$NS" get pods -l "app=$svc" -o jsonpath='{range .items[*]}{.metadata.deletionTimestamp}{"|"}{.status.containerStatuses[0].ready}{"|"}{.status.containerStatuses[0].restartCount}{"\n"}{end}' \
    | awk -F'|' '$1=="" && !($2=="true" && $3=="0")')"
  [[ -z "$bad" ]] || rollback_app "pod unhealthy after rollout ($bad)"
  $KUBECTL -n "$NS" logs "deployment/$svc" -c "$svc" --tail=3 || true

  # Keep the most recent $KEEP_IMAGES builds (rollback targets).
  sudo docker images "$image" --format '{{.Tag}} {{.CreatedAt}}' \
    | grep -v '^latest ' | sort -k2 -r | awk -v keep="$KEEP_IMAGES" 'NR>keep {print $1}' \
    | while read -r tag; do
        sudo docker rmi -f "$image:$tag" >/dev/null 2>&1 || true
        sudo k3s ctr images rm "$image:$tag" >/dev/null 2>&1 || true
      done

  ok "[$svc] deployed $SHA"
}

# ── Caddy (config only; image is upstream caddy:2-alpine) ────────────
deploy_caddy() {
  local tmp; tmp="$(mktemp -d)"
  log "[caddy] Validating Caddyfile"
  python3 - "$tmp/Caddyfile" <<'PY'
import sys, yaml
docs = [d for d in yaml.safe_load_all(open("infra/k3s/caddy-ingress.yaml")) if d]
cm = next(d for d in docs if d.get("kind") == "ConfigMap")
open(sys.argv[1], "w").write(cm["data"]["Caddyfile"])
PY
  sudo docker run --rm -v "$tmp/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2-alpine \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile \
    || die "[caddy] Caddyfile invalid; production untouched"

  local before after fresh=0
  # Fresh box (bootstrap): no caddy-config yet. Guard the read: under
  # pipefail a failing kubectl here used to kill the bootstrap silently
  # (found by infra/test-dr-restore.sh, 2026-10-11).
  $KUBECTL -n "$NS" get cm caddy-config >/dev/null 2>&1 || fresh=1
  before="$( { $KUBECTL -n "$NS" get cm caddy-config -o jsonpath='{.data.Caddyfile}' 2>/dev/null || true; } | sha256sum)"
  $KUBECTL -n "$NS" get cm caddy-config -o yaml > "$tmp/prev-cm.yaml" 2>/dev/null || true

  log "[caddy] Applying manifests"
  $KUBECTL apply -f infra/k3s/caddy-pvc.yaml
  $KUBECTL apply -f infra/k3s/caddy-ingress.yaml
  after="$($KUBECTL -n "$NS" get cm caddy-config -o jsonpath='{.data.Caddyfile}' | sha256sum)"

  https_ok() {   # $1 = tries, 3s apart
    local i
    for (( i = 0; i < $1; i++ )); do
      curl -sf --max-time 5 --resolve sync.aweborn.org:443:127.0.0.1 https://sync.aweborn.org/health >/dev/null && return 0
      sleep 3
    done
    return 1
  }

  if [[ $fresh -eq 1 ]]; then
    # First install: pods start with this config; nothing to roll back to.
    log "[caddy] First install; waiting for pods + TLS certificates"
    $KUBECTL -n "$NS" rollout status daemonset/caddy --timeout=180s || die "[caddy] pods did not start"
    if https_ok 40; then
      ok "[caddy] HTTPS ok"
    else
      # Certificates need DNS pointing at this box (true after a rebuild once
      # the static IP has moved; never true on a throwaway test box). Not
      # fatal: the rest of the box is up, and Caddy keeps retrying.
      printf '\n\033[1;33m! [caddy] no HTTPS yet: certificates pending (DNS must point at this box). Caddy keeps retrying; check: curl https://sync.aweborn.org/health\033[0m\n' >&2
    fi
  elif [[ "$before" == "$after" ]]; then
    ok "[caddy] config unchanged; no restart"
  else
    # The Caddyfile is mounted via subPath, so changes need a pod restart.
    log "[caddy] Config changed; restarting"
    $KUBECTL -n "$NS" rollout restart daemonset/caddy
    local healthy=0
    if $KUBECTL -n "$NS" rollout status daemonset/caddy --timeout=120s; then
      https_ok 10 && healthy=1
    fi
    if [[ $healthy -ne 1 ]]; then
      printf '\n\033[1;31m✖ [caddy] HTTPS check failed — restoring previous config\033[0m\n' >&2
      [[ -s "$tmp/prev-cm.yaml" ]] && $KUBECTL apply -f "$tmp/prev-cm.yaml" || true
      $KUBECTL -n "$NS" rollout restart daemonset/caddy || true
      $KUBECTL -n "$NS" rollout status daemonset/caddy --timeout=120s || true
      exit 1
    fi
  fi
  rm -rf "$tmp"
  # What "plan" and "verify" read. On the object, not its pod template, so it
  # restarts nothing; kubectl apply leaves it alone.
  $KUBECTL -n "$NS" annotate daemonset/caddy "$DEPLOYED_ANNOTATION=$SHA" --overwrite >/dev/null
  ok "[caddy] deployed $SHA"
}

for svc in "${SERVICES[@]}"; do
  case "$svc" in
    caddy) deploy_caddy ;;
    *)     deploy_app "$svc" ;;
  esac
done

printf '\n\033[1;32m✔ Deployed %s: %s\033[0m\n' "$SHA" "${SERVICES[*]}"
