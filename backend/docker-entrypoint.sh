#!/bin/sh
set -eu
as_node() { exec setpriv --reuid=node --regid=node --init-groups --no-new-privs --inh-caps=-all "$@"; }

mkdir -p "$UPLOAD_DIR"
chown -R node:node "$UPLOAD_DIR"
chmod 700 "$UPLOAD_DIR"

(as_node node scripts/migrate.js)

# The administrator from ADMIN_EMAIL and ADMIN_PASSWORD, once. A mistake there must not keep the site down.
(as_node node scripts/create-admin.js --from-env) || true

# The web process never sees these passwords.
unset DB_ADMIN_USER DB_ADMIN_PASSWORD ADMIN_PASSWORD SAMPLE_PASSWORD
as_node node src/index.js
