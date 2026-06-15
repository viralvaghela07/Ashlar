# Ashlar

Connects patients with verified doctors: appointments, emergency requests, medical records shared by consent, and digital prescriptions.

- `frontend/` - React, TypeScript, Vite. One app; patients, doctors and administrators each download only their part. Deploys to Vercel.
- `backend/` - Express API, MySQL, encrypted document storage. Deploys to Railway.

## Run it

Needs Node 22.9+ and Docker (for a local MySQL).

```bash
./run.sh               # first run creates the secrets and the database; then http://localhost:5173
./run.sh admin         # create an administrator, or fill in ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env and start
./run.sh sample        # 12 sample doctors (Indore, Pune, Delhi, Chennai) and 6 patients; --remove takes them out
./run.sh test          # everything below
./run.sh stop          # stop the database container
```

To use your own MySQL instead, edit `DB_*` in `backend/.env` and empty `DEV_DB_CONTAINER`. Every setting is described in `backend/.env.example`.

### What `./run.sh test` checks

- Backend: every access rule, against a real database.
- Frontend: types, lint (including accessibility rules), unit tests of the time, visit and schedule logic.
- Browser: the main journeys of all roles on the production build with Vercel's headers, in Chrome and Firefox set to another time zone, plus a WCAG 2.2 AA scan and a sideways-scroll check of every screen at desktop and 360 px. Needs Google Chrome.
- Known vulnerabilities in what is shipped.

CI (`.github/workflows/ci.yml`) runs the same.

## Deploy

```
browser ── https ──> Vercel: pages, and /api/* proxied with a secret header ──> Railway: API ──> MySQL (private network)
```

The browser only ever talks to the Vercel address. That keeps the session cookie first-party and `SameSite=Strict`, needs no CORS, and lets Railway refuse everyone who does not come through your site.

Make two secrets first and keep them in a password manager:

```bash
openssl rand -hex 32      # ORIGIN_SECRET
openssl rand -base64 32   # DATA_ENCRYPTION_KEY - if you lose it, documents cannot be read again
```

### 1. Railway (backend)

1. New project, add a **MySQL** database. Do not enable public access for it.
2. Add a service from this repository with **Root Directory** `/backend`. It builds from the `Dockerfile`.
3. Attach a **Volume** to the service at `/data`. Without it, uploaded documents disappear on every deploy.
4. Settings: healthcheck path `/api/health`; under Networking generate a public domain.
5. Variables (`MySQL` is the name of the database service):

| Variable | Value |
| --- | --- |
| `APP_ORIGIN` | `https://your-project.vercel.app` (exact production address, set after step 2 below) |
| `ORIGIN_SECRET`, `DATA_ENCRYPTION_KEY` | from above |
| `DB_HOST`, `DB_PORT`, `DB_NAME` | `${{MySQL.MYSQLHOST}}`, `${{MySQL.MYSQLPORT}}`, `${{MySQL.MYSQLDATABASE}}` |
| `DB_ADMIN_USER`, `DB_ADMIN_PASSWORD` | `${{MySQL.MYSQLUSER}}`, `${{MySQL.MYSQLPASSWORD}}` |
| `DB_USER`, `DB_PASSWORD` | `ashlar` and a new random password. The account is created for you |
| `RESEND_API_KEY`, `MAIL_FROM` | optional, for email. Railway blocks SMTP below the Pro plan, Resend works over HTTPS |

Each start migrates the database with the administrator account and then runs the app without it.

### 2. Vercel (frontend)

1. Import the repository with **Root Directory** `frontend`.
2. Environment variables: `BACKEND_URL` = `https://your-service.up.railway.app` (no trailing slash) and the same `ORIGIN_SECRET`. Do not prefix them with `VITE_`: that would publish them.
3. Deploy, then set `APP_ORIGIN` on Railway to the final address. Preview deployments can be viewed but not signed in to, because their address differs.

### Render instead of Railway

Ashlar needs MySQL. Render's managed database is Postgres, which does not work, so run MySQL there as a [private service](https://render.com/docs/deploy-mysql) (paid):

1. **MySQL**: new Private Service from a copy of `render-examples/mysql`, with a disk mounted at exactly `/var/lib/mysql` and `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD` set.
2. **Backend**: new Web Service from this repository, Root Directory `backend`, Docker, **same region and workspace**, a paid instance with a disk at `/data`, health check `/api/health`. Render's private network is closed to everything else, so a backend on Railway cannot reach this database.
3. Variables as in the table above, except: `DB_HOST` is the name in the MySQL service's Connect menu without the port (like `mysql-ab12`), `DB_PORT` `3306`, `DB_NAME` the `MYSQL_DATABASE`, `DB_ADMIN_USER` `root`, `DB_ADMIN_PASSWORD` the `MYSQL_ROOT_PASSWORD`. `DB_USER` must differ from `MYSQL_USER`.
4. In Vercel, `BACKEND_URL` is the backend's `https://....onrender.com` address.

Sample people: open the backend service's **Shell** and run `npm run sample-people`. They are listed like real doctors, so run `npm run sample-people -- --remove` before real patients use the site.

### Free: Render, TiDB Cloud and Vercel

For showing the app, not for real patients' records. Render's own free database is deleted after 30 days, and free servers lose their files at every restart, so the data and the documents live in [TiDB Cloud Starter](https://docs.pingcap.com/tidbcloud/select-cluster-tier/) (MySQL-compatible, 5 GB free). The backend tests pass on TiDB 8.5.

1. **TiDB Cloud**: create a Starter instance (MySQL-compatible) near your Render region, leave the spending limit at 0, press Connect and generate a password. Note the host and the user, like `4Fxy12ab.root`.
2. **Render**: New, Web Service, this repository, Root Directory `backend`, Docker, instance type Free, health check `/api/health`. Variables:

| Variable | Value |
| --- | --- |
| `APP_ORIGIN`, `ORIGIN_SECRET`, `DATA_ENCRYPTION_KEY` | as above |
| `DB_HOST`, `DB_PORT`, `DB_NAME` | the TiDB host, `4000`, `ashlar` |
| `DB_SSL` | `true` |
| `DB_ADMIN_USER`, `DB_ADMIN_PASSWORD` | `4Fxy12ab.root` and its password |
| `DB_USER` | `4Fxy12ab.ashlar`: the same prefix, then `ashlar` |
| `DB_PASSWORD` | new, with small and capital letters, digits and a symbol: `echo "$(openssl rand -hex 20)Aa1!"` |
| `FILE_STORE` | `database` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | your administrator |

3. **Vercel**: as above.
4. **Sample people**: free servers have no shell, so run the script on your computer. Put `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_SSL`, `DB_USER`, `DB_PASSWORD` and `SAMPLE_PASSWORD` in `backend/.env.cloud` (git ignores it), then `cd backend && node --env-file=.env.cloud scripts/sample-people.js`.

What free means: the server sleeps after 15 quiet minutes and takes about a minute to wake (the app says so), email needs `RESEND_API_KEY` because SMTP is blocked, and backups are kept for one day.

### 3. First administrator and check

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` on the backend service and deploy. Once you can sign in, delete `ADMIN_PASSWORD` there. Or run `npm run create-admin` in the service's shell.

Then:

- `https://your-service.up.railway.app/api/health` says `ok`, and `/api/doctors` on that address says `Not available.`
- Sign in, set up the second step, and open Access log. **Your own public IP should be listed.** If everyone shows the same address, rate limits are shared between all visitors; fix the header choice in `backend/src/lib/edge.js` before launch.
- Turn on backups for the MySQL service and the volume. Store `DATA_ENCRYPTION_KEY` separately from them.

## Security

- **Sessions**: random token in an `HttpOnly`, `Secure`, `SameSite=Strict`, `__Host-` cookie; only its hash is stored. 30 minutes idle, 12 hours maximum. Revoked on logout, password change and account closure. Nothing about the user is kept in browser storage.
- **Sign-in**: bcrypt, 12+ character passwords, rate limits per account and address, optional two-factor login for everyone. **Administrators must use it in production.** Lost phone and recovery codes: `npm run reset-2fa -- person@example.com`.
- **Medical data**: visible to the patient, and to a verified doctor the patient approved for a visit. Patients can take access back. **Administrators cannot open records, prescriptions or the reason for a visit.** Every opening by a doctor is written to a log the app cannot edit.
- **Public without signing in**: verified doctors' name, specialty, qualifications, clinic, fee, photo, free times and reviews (reviewers unnamed). Nothing else.
- **Encryption**: documents, Aadhaar numbers and two-factor secrets are stored with AES-256-GCM. Other fields (names, conditions, notes) rely on the host's disk encryption.
- **Documents**: checked by content (PDF/JPEG, 10 MB), random names, served only after a permission check.
- **Database**: the app's account cannot change the schema and can only append to the audit log. All queries are prepared statements.
- **Browser**: strict CSP without inline code, nothing loaded from other companies, Trusted Types, HSTS, no framing, origin + header checks on every write.
- **Container**: the process runs unprivileged, without the database administrator's password.

### Threats considered

| Threat | Answer | What remains |
| --- | --- | --- |
| Someone poses as a doctor | Not listed and cannot ask for records until an administrator accepted the documents | The administrator has to compare the licence with the medical council's register |
| A doctor browses patients out of curiosity | Records need a booked visit and the patient's yes; openings are logged | After a yes, the doctor can copy what they see |
| A nosy administrator | No access to medical content, second step required, actions logged | Whoever runs the servers and holds the encryption key can read documents |
| Fake reviews | Only after a completed visit, one per visit | A doctor could book themselves with a second account |
| Stolen password or open laptop | Second step, 30-minute timeout, password asked again for sensitive changes | The second step is optional for patients and doctors |
| Scraping the directory | Rate limits; no contact details in it | The directory is public by design |
| Stolen database backup | Documents, identity numbers and second-step secrets are encrypted with a key that is not in it | Names, conditions and notes are readable |

Known limits: no check that an email address belongs to the person; password reset needs email configured; no native notifications; one backend instance (rate limits are in memory, and Railway volumes do not allow replicas). Ashlar takes no payments.

## Upgrading from the Spring Boot version

1. Back up the old database. Point `DB_*` at it (with `DB_ADMIN_*`) and run `npm run migrate` in `backend/`.
2. Put the old uploaded files in `UPLOAD_DIR/legacy`, and set `LEGACY_UPLOAD_DIRS` to that folder (on Railway `/data/uploads/legacy`).
3. Run `npm run encrypt-existing` to encrypt old documents and Aadhaar numbers.
4. The old version let anyone register as an administrator and exposed password hashes: check `SELECT email FROM users WHERE role = 'admin'` and ask users to change their passwords.
