#!/usr/bin/env bash
# Runs ON the VPS (ADR 0024). The deploy job copies it to the deploy dir next to docker-compose.yml, then
# sends the GHCR token as the only stdin line, read by the remote command first, so it never appears
# in `ps` (the host is shared):
#   printf '%s\n' "$GHCR_TOKEN" |
#     ssh host "read -r GHCR_TOKEN; export GHCR_TOKEN; bash /opt/lummi-staging/remote-deploy.sh <image-tag> <ghcr-owner> <ghcr-actor> </dev/null"
# Never pipe this script into `bash -s`: `docker compose run` reads stdin and swallows the rest of it.
set -euo pipefail

TAG="${1:?image tag}"
OWNER="${2:?ghcr owner}"
ACTOR="${3:?ghcr actor}"
DIR="${DEPLOY_DIR:-/opt/lummi-staging}"
cd "$DIR"
test -f .env || { echo "$DIR/.env is missing (see docs/run-guide.md)"; exit 1; }

# The new tag applies to this run only (shell variables beat env files); `.deploy.env`, which later
# manual commands read, is rewritten only after the new stack is up. A failed deploy leaves it alone.
export IMAGE_TAG="$TAG" GHCR_OWNER="$OWNER"
dc() { docker compose --env-file .env "$@"; }

# The job's own token, valid for this run only; nothing long-lived stays on the host.
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "$ACTOR" --password-stdin >/dev/null
unset GHCR_TOKEN
trap 'docker logout ghcr.io >/dev/null 2>&1 || true' EXIT

# An encrypted dump of the database right before the migrations, so a release whose migration damages
# data can be restored to the minute it went out (the daily backup can be up to a day old). Rolling back
# the images does not roll back the schema or the data; see docs/run-guide.md → Rollback.
# Same format and key as the daily backup (pg_dump -Fc piped into age, ADR 0025: no plaintext dump on
# disk), written by the deploy user into $DIR/predeploy. PREDEPLOY_DUMP=required (in .env) fails the
# deploy when the dump cannot be made; the default `auto` skips it with a warning when age or
# BACKUP_AGE_RECIPIENT is missing, but a dump that is attempted and fails always stops the deploy.
env_key() { sed -n "s/^$1=//p" .env | tail -n 1 | sed -e "s/^[\"']//" -e "s/[\"']\$//"; }
predeploy_dump() {
  local mode recipient keep file
  mode=${PREDEPLOY_DUMP:-$(env_key PREDEPLOY_DUMP)}
  mode=${mode:-auto}
  [ "$mode" = off ] && { echo "pre-deploy dump: off"; return 0; }
  recipient=$(env_key BACKUP_AGE_RECIPIENT)
  if [ "${recipient#age1}" = "$recipient" ] || ! command -v age >/dev/null 2>&1; then
    if [ "$mode" = required ]; then
      echo "pre-deploy dump required, but age is not installed or BACKUP_AGE_RECIPIENT is not an age1... key"
      exit 1
    fi
    echo "WARN: pre-deploy dump skipped (install age and set BACKUP_AGE_RECIPIENT in .env)"
    return 0
  fi
  install -d -m 700 predeploy
  rm -f -- predeploy/*.partial
  file="predeploy/lummi-$(date -u +%Y%m%dT%H%M%SZ)-before-$(printf '%s' "$TAG" | tr -c 'A-Za-z0-9._-' '_').dump.age"
  if ! dc exec -T postgres pg_dump -U lummi -d lummi -Fc -Z 6 </dev/null | age -r "$recipient" -o "$file.partial"; then
    rm -f -- "$file.partial"
    echo "pre-deploy dump failed: deploy stopped before the migrations"
    exit 1
  fi
  if [ "$(head -c 21 "$file.partial")" != 'age-encryption.org/v1' ] || [ "$(stat -c %s "$file.partial")" -le 4096 ]; then
    rm -f -- "$file.partial"
    echo "pre-deploy dump is not a plausible age file: deploy stopped before the migrations"
    exit 1
  fi
  mv -- "$file.partial" "$file"
  echo "pre-deploy dump: $DIR/$file ($(stat -c %s "$file") bytes)"
  keep=${PREDEPLOY_KEEP:-$(env_key PREDEPLOY_KEEP)}
  keep=${keep:-5}
  # newest first by the UTC stamp in the name; everything past the newest $keep goes
  find predeploy -maxdepth 1 -type f -name 'lummi-*.dump.age' -printf '%f\n' | sort -r |
    tail -n +"$((keep + 1))" | while read -r old; do rm -f -- "predeploy/$old"; done
}

dc pull
dc up -d --wait postgres redis
predeploy_dump
dc run --rm -T api node --import tsx ../../packages/db/src/migrate-cli.ts </dev/null
dc run --rm -T api node --import tsx src/cli/seed-staging.ts </dev/null
# The API sets the webhook and the menu button itself when it boots (BotService.start).
dc up -d --wait --remove-orphans
# The gram ledger's mg and the previous release's µl are brought back in line, and the TZ's
# densities set where still an estimate (ADR 0046); safe to repeat, and it matters after a rollback.
# It must not abort the deploy: the new containers already serve and `.deploy.env` below still has to
# name this release. A failure is loud, and the command is repeatable by hand.
if ! dc exec -T api node --import tsx ../../packages/db/src/resync-cli.ts </dev/null; then
  echo "WARNING: the gram-ledger resync failed; the release is deployed. Run it again by hand:" >&2
  echo "  dc exec -T api node --import tsx ../../packages/db/src/resync-cli.ts" >&2
fi

[ -f .deploy.env ] && cp .deploy.env .deploy.env.prev
printf 'IMAGE_TAG=%s\nGHCR_OWNER=%s\n' "$TAG" "$OWNER" > .deploy.env
dc ps

# Old lummi images go (only this project's, never the other projects' on the shared VPS); what runs
# and this deploy's tag stay. The previous tag stays too, for a quick roll back.
prev=$(sed -n 's/^IMAGE_TAG=//p' .deploy.env.prev 2>/dev/null || true)
inuse=$(docker ps --format '{{.Image}}')
# Staging (/opt/lummi-staging) and production (/opt/lummi) share the host and the image names: keep
# every tag either stack runs now or rolls back to, not only this one's.
keep=$(cat /opt/lummi*/.deploy.env /opt/lummi*/.deploy.env.prev 2>/dev/null | sed -n 's/^IMAGE_TAG=//p' | sort -u || true)
# `|| true` on the grep: no match must not fail the deploy under `set -euo pipefail`
{ docker images --format '{{.Repository}}:{{.Tag}}' | grep "^ghcr.io/${OWNER}/lummi-" || true; } |
  while read -r ref; do
    case "$ref" in *":$TAG"|*":${prev:-none}"|*":stage-1"|*":main") continue ;; esac
    printf '%s\n' "$inuse" | grep -qx "$ref" && continue
    printf '%s\n' "$keep" | grep -qx "${ref##*:}" && continue
    docker rmi "$ref" >/dev/null 2>&1 || true
  done
