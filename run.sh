#!/usr/bin/env bash
# Ashlar, one command:
#   ./run.sh          set everything up (first time) and start the app at http://localhost:5173
#   ./run.sh admin    create an administrator (or put ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env)
#   ./run.sh sample   add sample doctors and patients; ./run.sh sample --remove takes them out
#   ./run.sh test     run all checks
#   ./run.sh stop     stop the local database container (its data is kept)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
ENV_FILE=backend/.env

say() { printf '\033[1;35m> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }
setting() { sed -n "s/^$1=//p" "$ENV_FILE" | head -n 1; }

check_node() {
  command -v node >/dev/null || die "Node.js 22.9 or newer is required: https://nodejs.org"
  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 9) ? 0 : 1)' ||
    die "Node.js 22.9 or newer is required (found $(node -v))."
}

install_packages() {
  for dir in backend frontend; do
    if [ ! -f $dir/node_modules/.package-lock.json ] || [ $dir/package-lock.json -nt $dir/node_modules/.package-lock.json ]; then
      say "Installing $dir packages"
      (cd $dir && npm ci --no-fund --no-audit)
      touch $dir/node_modules/.package-lock.json
    fi
  done
}

create_env() {
  [ -f "$ENV_FILE" ] && return
  say "Creating $ENV_FILE with fresh random secrets"
  local random='process.stdout.write(require("crypto").randomBytes(32).toString(process.argv[1]))'
  (
    umask 077
    sed -e "s|^DB_PORT=.*|DB_PORT=3307|" \
      -e "s|^DB_PASSWORD=.*|DB_PASSWORD=$(node -e "$random" hex)|" \
      -e "s|^DB_ADMIN_USER=.*|DB_ADMIN_USER=root|" \
      -e "s|^DB_ADMIN_PASSWORD=.*|DB_ADMIN_PASSWORD=$(node -e "$random" hex)|" \
      -e "s|^DEV_DB_CONTAINER=.*|DEV_DB_CONTAINER=ashlar-db|" \
      -e "s|^DATA_ENCRYPTION_KEY=.*|DATA_ENCRYPTION_KEY=$(node -e "$random" base64)|" \
      backend/.env.example >"$ENV_FILE"
  )
}

start_database() {
  local name; name=$(setting DEV_DB_CONTAINER)
  [ -n "$name" ] || return 0 # you run the database yourself
  docker info >/dev/null 2>&1 || die "Docker is not running. Start it, or set DB_* to your own MySQL and empty DEV_DB_CONTAINER in $ENV_FILE."
  if docker container inspect "$name" >/dev/null 2>&1; then
    docker start "$name" >/dev/null
  else
    if docker volume inspect "$name-data" >/dev/null 2>&1; then
      say "Reusing the existing database volume $name-data"
    fi
    say "Starting a local MySQL container ($name)"
    MYSQL_ROOT_PASSWORD=$(setting DB_ADMIN_PASSWORD) docker run -d --name "$name" -e MYSQL_ROOT_PASSWORD \
      -p "127.0.0.1:$(setting DB_PORT):3306" -v "$name-data:/var/lib/mysql" mysql:8.4 >/dev/null
  fi
}

prepare() { check_node; create_env; install_packages; start_database; (cd backend && npm run --silent migrate); }

case "${1:-start}" in
  start)
    prepare
    (cd backend && npm run --silent create-admin -- --from-env) || true
    pids=()
    trap 'trap - EXIT; kill "${pids[@]}" 2>/dev/null || true; wait 2>/dev/null || true' EXIT
    trap 'exit 130' INT TERM
    (cd backend && exec node --watch --env-file=.env src/index.js) & pids+=($!)
    (cd frontend && exec node node_modules/vite/bin/vite.js --clearScreen false) & pids+=($!)
    say "Ashlar: http://localhost:5173    (Ctrl+C stops)"
    wait -n # if either half dies, stop the other one too
    ;;
  admin)
    prepare
    (cd backend && npm run --silent create-admin)
    ;;
  sample)
    prepare
    (cd backend && npm run --silent sample-people -- "${@:2}")
    ;;
  test)
    prepare
    say "Backend tests"
    (cd backend && export DB_NAME=ashlar_test && npm run --silent migrate && node --env-file=.env --test test/*.test.js)
    say "Backend tests, with documents kept in the database"
    (cd backend && export DB_NAME=ashlar_test FILE_STORE=database && node --env-file=.env --test test/*.test.js)
    say "Frontend: types, lint, unit tests, production build"
    (cd frontend && npm run --silent lint && npm test --silent && npm run --silent build)
    (cd frontend && npx playwright install firefox >/dev/null)
    # A fresh database and server for each browser: the journeys change what they find.
    for browser in chrome firefox; do
      say "Browser tests: $browser"
      (
        export DB_NAME=ashlar_e2e_test PORT=4100 APP_ORIGIN=http://localhost:5273 NODE_ENV=development REQUIRE_ADMIN_2FA=false
        ORIGIN_SECRET=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')
        UPLOAD_DIR=$(mktemp -d)
        export ORIGIN_SECRET UPLOAD_DIR
        cd backend
        node --env-file=.env test/fixtures/reset.js
        npm run --silent migrate
        node --env-file=.env test/fixtures/people.js
        ADMIN_EMAIL=e2e.admin@example.test ADMIN_PASSWORD=test-visit-2468 ADMIN_FIRST_NAME=Test ADMIN_LAST_NAME=Admin npm run --silent create-admin
        node --env-file=.env src/index.js & api=$!
        BACKEND_URL=http://127.0.0.1:4100 node ../frontend/e2e/server.mjs & web=$!
        trap 'kill $api $web 2>/dev/null; wait 2>/dev/null; rm -rf "$UPLOAD_DIR"' EXIT
        for _ in $(seq 40); do curl -sf http://localhost:5273/api/health >/dev/null && break; sleep 0.5; done
        cd ../frontend
        npx playwright test --project=$browser
      )
    done
    say "Known vulnerabilities"
    (cd backend && npm audit --omit=dev) && (cd frontend && npm audit --omit=dev)
    ;;
  stop)
    [ -f "$ENV_FILE" ] || exit 0
    name=$(setting DEV_DB_CONTAINER)
    [ -z "$name" ] || docker stop "$name" >/dev/null
    ;;
  *) sed -n '2,7p' "$0" | cut -c3-; exit 1 ;;
esac
