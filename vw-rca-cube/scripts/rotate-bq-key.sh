#!/usr/bin/env bash
# Replace the BigQuery service-account key used by the production Cube on 10.6.2.34 (the one the dashboard uses, :4002), safely.
#
#   # check the key file on THIS machine only (valid service-account JSON, which project and account); touches nothing:
#   vw-rca-cube/scripts/rotate-bq-key.sh <ssh-user> --check <key.json>
#   # test the key from inside Cube, back up the old key, install the new one, restart, verify, roll back on failure:
#   vw-rca-cube/scripts/rotate-bq-key.sh <ssh-user> <key.json>
#   # everything up to and including the BigQuery test from inside Cube, then stop (changes nothing on the server):
#   vw-rca-cube/scripts/rotate-bq-key.sh <ssh-user> --dry-run <key.json>
#   # skip the typed y/N confirmation:
#   vw-rca-cube/scripts/rotate-bq-key.sh <ssh-user> --yes <key.json>
#
# Where the key lives: BigQuery is reached only by the Cube container (CUBEJS_DB_BQ_KEY_FILE, a single file bind-mounted
# into the container). Convex, Vercel and the analytics engine never see it: they read BigQuery through Cube.
#
# Steps (stops at the first problem; nothing on the server changes before step 3):
#   1. Checks the key file locally and prints only the project and the account. The private key is never printed.
#   2. Finds the Cube container that publishes :4002, its key-file mount, and every other container that mounts the same file.
#   3. Tests the NEW key from inside that container against BigQuery (project, dataset and the orders table), changing nothing.
#   4. Backs up the old key to <dir>/bq-key-backups/<timestamp>.json (mode 600), then writes the new key into the mounted file.
#   5. Restarts those containers, waits for /readyz, and runs a query that really reads BigQuery (not a pre-aggregation).
#      If Cube does not come back or the query fails, restores the old key and restarts again.
# Afterwards: delete the OLD key in Google Cloud (IAM > Service accounts > Keys) once you are happy, and never commit the key file.
set -euo pipefail

usage="usage: rotate-bq-key.sh <ssh-user> [--check | --dry-run] [--yes] <key.json>"
SSH_USER="${1:?$usage}"; shift
CHECK=; DRY=; YES=
while [ $# -gt 1 ]; do
  case "$1" in
    --check) CHECK=1 ;;      # local checks only
    --dry-run) DRY=1 ;;      # also find the container and test the key from inside Cube, then stop before changing anything
    --yes) YES=1 ;;          # do not ask for the typed confirmation (for runs driven by a script or assistant)
    *) die_usage=1; echo "$usage" >&2; exit 2 ;;
  esac
  shift
done
KEY="${1:?$usage}"

HOST=10.6.2.34
PORT=4002
TS="$(date +%Y%m%d-%H%M%S)"
APP="$(git rev-parse --show-toplevel)/vw-rca-cube"

step() { printf '\n==> %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }
mkdir -p "$HOME/.ssh"
SSH_OPTS=(-o ControlMaster=auto -o "ControlPath=$HOME/.ssh/cm-%C" -o ControlPersist=15m)
rsh() { ssh "${SSH_OPTS[@]}" "$SSH_USER@$HOST" "$@"; }

# ---------------------------------------------------------------------------------------------------------
step "1. Checking $KEY on this machine"
[ -f "$KEY" ] || die "no such file: $KEY"
INFO="$(node -e '
const fs = require("fs"); let k;
try { k = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch (e) { console.error("not valid JSON"); process.exit(1); }
const miss = ["type", "project_id", "client_email", "private_key"].filter(f => !k[f]);
if (miss.length) { console.error("missing fields: " + miss.join(", ")); process.exit(1); }
if (k.type !== "service_account") { console.error("type is " + k.type + ", expected service_account"); process.exit(1); }
if (!/BEGIN PRIVATE KEY/.test(k.private_key)) { console.error("private_key does not look like a PEM key"); process.exit(1); }
console.log(k.project_id + " " + k.client_email);
' "$KEY")" || die "$KEY is not a usable service-account key file (see above)"
KEY_PROJECT="${INFO%% *}"; KEY_ACCOUNT="${INFO#* }"
echo "    valid service-account key"
echo "    key project : $KEY_PROJECT"
echo "    account     : $KEY_ACCOUNT"
if top="$(git -C "$(dirname "$KEY")" rev-parse --show-toplevel 2>/dev/null)"; then
  git -C "$top" check-ignore -q "$KEY" 2>/dev/null || echo "    WARNING: $KEY is inside a git checkout and not git-ignored; keep it out of commits"
fi
[ -z "$CHECK" ] || { echo; echo "Check only: nothing was changed."; exit 0; }

# ---------------------------------------------------------------------------------------------------------
step "2. Finding the Cube on $HOST:$PORT (you may be asked for the server password once)"
CONTAINER="$(rsh "docker ps --filter publish=$PORT --format '{{.Names}}'")"
[ -n "$CONTAINER" ] || die "no running container publishes port $PORT on $HOST"
[ "$(printf '%s\n' "$CONTAINER" | grep -c .)" = 1 ] || die "more than one container publishes $PORT: $CONTAINER"
ENVS="$(rsh "docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' $CONTAINER")"
KEY_DEST="$(printf '%s\n' "$ENVS" | sed -n 's/^CUBEJS_DB_BQ_KEY_FILE=//p')"
[ -n "$KEY_DEST" ] || die "$CONTAINER has no CUBEJS_DB_BQ_KEY_FILE: it takes the key inline (CUBEJS_DB_BQ_CREDENTIALS) from its compose file.
       That has to be changed by hand with the server admin; nothing was changed."
BQ_PROJECT="$(printf '%s\n' "$ENVS" | sed -n 's/^CUBEJS_DB_BQ_PROJECT_ID=//p')"
BQ_DATASET="$(printf '%s\n' "$ENVS" | sed -n 's/^BQ_DATASET=//p' | tr -d '`')"   # e.g. vibrant-lab-datamodels.business_intelligence
SRC="$(rsh "docker inspect -f '{{range .Mounts}}{{if eq .Destination \"$KEY_DEST\"}}{{.Source}}{{end}}{{end}}' $CONTAINER")"
[ -n "$SRC" ] || die "$CONTAINER does not bind-mount $KEY_DEST; nothing was changed"
rsh "test -f $SRC" || die "$SRC is not a file on $HOST (a directory mount?); nothing was changed"
SHARED="$(rsh "docker ps -q | xargs -r docker inspect -f '{{.Name}} {{range .Mounts}}{{.Source}} {{end}}'" | awk -v s="$SRC" '{for (i=2;i<=NF;i++) if ($i==s) {sub("^/","",$1); print $1}}')"
echo "    container   : $CONTAINER"
echo "    key file    : $SRC (mounted at $KEY_DEST)"
echo "    query project: ${BQ_PROJECT:-unknown}   dataset: ${BQ_DATASET:-unknown}"
# Only the containers in the production Cube's own compose project are restarted. Others that mount the same file are reported and
# left running: they pick up the new key the next time they restart.
LABEL='{{index .Config.Labels "com.docker.compose.project"}}'
PROJECT_LABEL="$(rsh "docker inspect -f '$LABEL' $CONTAINER")"
RESTART_SET=""; OTHERS=""
for c in $SHARED; do
  p="$(rsh "docker inspect -f '$LABEL' $c")"
  if [ -n "$PROJECT_LABEL" ] && [ "$p" = "$PROJECT_LABEL" ]; then RESTART_SET="$RESTART_SET $c"; else OTHERS="$OTHERS $c"; fi
done
RESTART_SET="${RESTART_SET# }"; OTHERS="${OTHERS# }"
[ -n "$RESTART_SET" ] || RESTART_SET="$CONTAINER"
echo "    containers using this key file: $(printf '%s ' $SHARED)"
echo "    will be restarted             : $RESTART_SET"
[ -z "$OTHERS" ] || echo "    share the file, NOT restarted : $OTHERS (they use the new key the next time they restart)"
[ "$KEY_PROJECT" = "${BQ_PROJECT:-$KEY_PROJECT}" ] || echo "    note: the key belongs to project $KEY_PROJECT while Cube queries project $BQ_PROJECT (fine if the account has access to it)"
rsh "curl -sf -o /dev/null http://localhost:$PORT/readyz" || die "Cube on $HOST:$PORT is not healthy right now; not touching its key"

# ---------------------------------------------------------------------------------------------------------
step "3. Testing the NEW key from inside $CONTAINER against BigQuery (nothing changes yet)"
scp "${SSH_OPTS[@]}" -q "$KEY" "$SSH_USER@$HOST:/tmp/bqkey.$TS"
rsh "chmod 600 /tmp/bqkey.$TS && docker cp /tmp/bqkey.$TS $CONTAINER:/tmp/bqkey-test.json"
TEST="$(rsh "docker exec -i -w /cube -e BQP=${BQ_PROJECT:-$KEY_PROJECT} -e BQD=${BQ_DATASET:-} $CONTAINER node -" <<'JS'
const load = () => { for (const p of ['@google-cloud/bigquery', '@cubejs-backend/bigquery-driver/node_modules/@google-cloud/bigquery']) { try { return require(p); } catch (e) {} } throw new Error('@google-cloud/bigquery is not installed in this Cube image'); };
const { BigQuery } = load();
const projectId = process.env.BQP, [dsProject, dsName] = (process.env.BQD || '').includes('.') ? process.env.BQD.split('.') : [projectId, process.env.BQD];
const bq = new BigQuery({ projectId, keyFilename: '/tmp/bqkey-test.json' });
(async () => {
  const [one] = await bq.query({ query: 'SELECT 1 AS ok' });
  if (!one.length) throw new Error('SELECT 1 returned nothing');
  console.log('    query as the new key works (project ' + projectId + ')');
  // Every table the Cube model reads (cube/model-vibrant/cubes/*.yml), so a key that reads some but not all is caught before the swap.
  const tables = [[dsName || 'business_intelligence', 'customer_rfm_segmented_orders_bq'], [dsName || 'business_intelligence', 'customers_bq'],
    [dsName || 'business_intelligence', 'fact_orders_tests_enriched_bq'], [dsName || 'business_intelligence', 'bq_customer_journey_final'],
    [dsName || 'business_intelligence', 'bi_hubspot_contacts'], ['commission', 'summary']];
  let bad = 0;
  for (const [ds, t] of tables) {
    try {
      const [meta] = await bq.dataset(ds, { projectId: dsProject }).table(t).getMetadata();
      console.log('    can read ' + ds + '.' + t + ' (' + meta.numRows + ' rows)');
    } catch (e) { bad++; console.log('    CANNOT read ' + ds + '.' + t + ': ' + (e.message || e)); }
  }
  if (bad) throw new Error(bad + ' of ' + tables.length + ' tables the Cube model reads are not readable with this key');
})().catch(e => { console.error('    FAILED: ' + (e.message || e)); process.exit(1); });
JS
)" || { printf '%s\n' "$TEST"; rsh "rm -f /tmp/bqkey.$TS; docker exec $CONTAINER rm -f /tmp/bqkey-test.json" || true; die "the new key does not work from inside Cube (see above); nothing was changed"; }
rsh "docker exec $CONTAINER rm -f /tmp/bqkey-test.json" || true
printf '%s\n' "$TEST"

if [ -n "$DRY" ]; then rsh "rm -f /tmp/bqkey.$TS" || true; echo; echo "Dry run: the new key works from inside Cube. Nothing was changed on the server."; exit 0; fi
if [ -z "$YES" ]; then
  read -rp "    Replace $SRC on $HOST with this key and restart: $RESTART_SET? [y/N] " a
  [ "$a" = y ] || { rsh "rm -f /tmp/bqkey.$TS" || true; die "stopped; nothing was changed"; }
fi

# ---------------------------------------------------------------------------------------------------------
BACKUP_DIR="$(dirname "$SRC")/bq-key-backups"
step "4. Backing up the old key to $BACKUP_DIR/$TS.json and installing the new one"
rsh "mkdir -p $BACKUP_DIR && chmod 700 $BACKUP_DIR && cp -p $SRC $BACKUP_DIR/$TS.json && chmod 600 $BACKUP_DIR/$TS.json"
# Write into the existing file (not a new file) so its owner, mode and the bind-mount inode stay as they were.
rsh "cat /tmp/bqkey.$TS > $SRC && rm -f /tmp/bqkey.$TS"
ROLLBACK="ssh $SSH_USER@$HOST 'cat $BACKUP_DIR/$TS.json > $SRC && docker restart $RESTART_SET'"
echo "    installed. Undo: $ROLLBACK"

# ---------------------------------------------------------------------------------------------------------
restore() {
  step "$1: restoring the old key"
  rsh "cat $BACKUP_DIR/$TS.json > $SRC && docker restart $RESTART_SET >/dev/null"
  die "rolled back to the old key. Logs: ssh $SSH_USER@$HOST 'docker logs --since 5m $CONTAINER'"
}
step "5. Restarting $RESTART_SET (Cube is unavailable for ~10-30 s)"
rsh "docker restart $RESTART_SET >/dev/null"
ok=
for _ in $(seq 1 60); do
  if rsh "curl -sf -o /dev/null http://localhost:$PORT/readyz"; then ok=1; break; fi
  sleep 3
done
[ -n "$ok" ] || restore "Cube did not come back"
echo "    Cube is ready; running a query that reads BigQuery (not a pre-aggregation)"
(cd "$APP" && node --env-file=.env.engine.local --import tsx scripts/cube-bq-smoke.ts) || restore "the BigQuery smoke query failed"

echo
echo "Done. Cube is running on the new key and a live BigQuery query works."
echo "Next:      delete the OLD key in Google Cloud once you are happy (IAM > Service accounts > $KEY_ACCOUNT > Keys)."
echo "Check:     cd vw-rca-cube && node --env-file=.env.engine.local --import tsx scripts/fz-scores-check.ts"
echo "Rollback:  $ROLLBACK"
