# Device Portal — Linux Deployment Guide

## Prerequisites

| Software    | Version    | Purpose                          |
|-------------|------------|----------------------------------|
| Node.js     | 18 LTS+    | Backend API & build tools        |
| npm         | 9+         | Node package management          |
| Python      | 3.10+      | CSV ingestion service            |
| PostgreSQL  | 14+        | Database                         |
| PM2         | 5+         | Process management (optional)    |
| Nginx       | 1.24+      | Reverse proxy (recommended)      |

---

## 1. Clone & Prepare

```bash
git clone <repo-url> /opt/device-portal
cd /opt/device-portal
```

---

## 2. PostgreSQL Setup

```bash
# Create database
sudo -u postgres psql -c "CREATE DATABASE \"device-inventory\";"

# Run schema migration
sudo -u postgres psql -d "device-inventory" -f backend/migrations/schema.sql
```

---

## 3. Backend Setup

```bash
cd backend

# Install dependencies
npm ci --omit=dev

# Create environment file
cp .env.example .env

# Edit .env — set real values:
#   DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD
#   JWT_SECRET  (generate with: node -e "console.log(require('crypto').randomBytes(64).toString('hex'))")
#   CORS_ORIGIN (e.g. http://your-domain.com)
nano .env

# Run schema migration via script
npm run migrate

# Seed initial admin user (admin / Admin@1234)
npm run seed
# >>> Change the admin password immediately after first login <<<
```

For existing installations, run `npm run migrate` from `backend` before deploying
the updated application. This also applies `add_working_status.sql`; re-running
it is safe. The `working_status` column accepts only `Good`, `Bad`, or `Unknown`
and defaults existing and new devices to `Unknown` (not yet assessed). It is
independent of utilization. POC and ADMIN users can change it in Device Details;
VIEWER users can view and filter it in Device Explorer. Changes are audit-logged.
Existing CSV ingestion leaves this field unchanged on updates and uses the
database default for new devices; working status is managed in the portal.

`npm run migrate` also applies `add_locked_fields.sql`, which adds a
`locked_fields` column to `devices`. Whenever a POC/ADMIN edits `current_user`,
`location_site`, `placement_type`, `usage_purpose`, or `device_repurpose` from
Device Details, that field name is recorded in `locked_fields` for that device.
Both CSV ingestion paths (`backend` `/upload-csv` and the Python
`data-ingestion` service) check `locked_fields` and skip those fields on
re-import instead of overwriting the manually-edited value — re-ingesting a
CSV will no longer silently revert an edit made in the portal. Editing the
field again later keeps it locked; nothing currently clears a lock except
another edit to the same field.

---

## 4. Python Ingestion Service Setup

```bash
cd ../data-ingestion

# Create virtual environment
python3 -m venv venv
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Create environment file
cp .env.example .env
nano .env   # same DB credentials as backend

deactivate
```

---

## 5. Frontend Build

```bash
cd ../frontend

npm ci

# Create environment file
cp .env.example .env
# Set REACT_APP_API_URL to the backend API URL accessible from the browser
# For same-host deployment behind Nginx: REACT_APP_API_URL=/api
nano .env

# Build production bundle
npm run build
```

The built files will be in `frontend/build/`. The Node backend serves them
automatically when `NODE_ENV=production`.

---

## 6. Start Services

### Option A: PM2 (recommended)

```bash
cd /opt/device-portal

# Install PM2 globally
npm install -g pm2

# Activate Python venv for the ingestion worker
# PM2 will call gunicorn directly so make sure it's on PATH:
export PATH="/opt/device-portal/data-ingestion/venv/bin:$PATH"

# Create logs directory
mkdir -p logs

# Start all services
pm2 start ecosystem.config.js

# Save process list so it survives reboot
pm2 save
pm2 startup   # follow printed instructions to enable on boot
```

### Option B: Manual / systemd

**Backend API:**
```bash
cd /opt/device-portal/backend
NODE_ENV=production node server.js
```

**Ingestion Service:**
```bash
cd /opt/device-portal/data-ingestion
source venv/bin/activate
gunicorn --bind 0.0.0.0:5001 --workers 2 --timeout 120 app:app
```

You can create systemd unit files for each service to start on boot.

---

## 7. Nginx Reverse Proxy (recommended)

Create `/etc/nginx/sites-available/device-portal`:

```nginx
server {
    listen 80;
    server_name your-domain.com;

    # Frontend + backend API on the same origin
    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Ingestion service
    location /ingest {
        proxy_pass http://127.0.0.1:5001;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        client_max_body_size 50M;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/device-portal /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

When using Nginx as a reverse proxy, update the frontend `.env` before
building:

```
REACT_APP_API_URL=/api
```

And update the CSVIngestion component's upload URL to use the proxied
`/ingest` path instead of `http://localhost:5001/ingest`.

---

## 8. Backups

`npm run backup` (from `backend`) creates, under `/opt/DevicePortal/backups`
(override with `BACKUP_DIR`):

| Path | Contents | Use |
|------|----------|-----|
| `db/device-inventory_<timestamp>.dump` | Full PostgreSQL backup: devices, audit log, users, schema | Disaster recovery |
| `devices/devices_<timestamp>.xlsx` | Readable devices table with headers and filters | Browsing in Excel |
| `devices/devices_latest.xlsx` | Copy of the newest workbook | Stable name for sharing later |

Requires the PostgreSQL client tools (`pg_dump`, `pg_restore`) on the server, at
the same major version as, or newer than, the database server. Each dump is
verified with `pg_restore --list` before it is kept. Files are only readable by the
user running the job. Backups older than `BACKUP_RETENTION_DAYS` (default 30) are
deleted, but the newest 7 of each kind are always kept. The job exits non-zero if
either part fails.

Run it nightly at 02:00 with cron, as the user that runs the portal:

```bash
mkdir -p /opt/DevicePortal/logs
crontab -e
# 0 2 * * * cd /opt/DevicePortal/backend && /usr/bin/node scripts/backup.js >> /opt/DevicePortal/logs/backup.log 2>&1
```

Use the full path from `which node`. Check `backup.log` after the first run.

Restore a full backup into a new, empty database (test this regularly):

```bash
createdb -h localhost -U postgres device-inventory-restore
pg_restore -h localhost -U postgres -d device-inventory-restore --no-owner /opt/DevicePortal/backups/db/<file>.dump
```

These backups are on the same server as the database. Copy them elsewhere
(such as the planned SharePoint folder) to protect against server or disk loss.

---

## 9. Environment Variable Reference

### Backend (.env)

| Variable       | Required | Default            | Description                              |
|----------------|----------|--------------------|------------------------------------------|
| DB_HOST        | Yes      | —                  | PostgreSQL host                          |
| DB_PORT        | No       | 5432               | PostgreSQL port                          |
| DB_NAME        | Yes      | —                  | Database name                            |
| DB_USER        | Yes      | —                  | Database user                            |
| DB_PASSWORD    | Yes      | —                  | Database password                        |
| PORT           | No       | 5000               | Backend HTTP port                        |
| NODE_ENV       | No       | development        | `production` or `development`            |
| JWT_SECRET     | Yes      | —                  | Random secret for signing JWTs           |
| JWT_EXPIRES_IN | No       | 8h                 | Token lifetime                           |
| CORS_ORIGIN    | No       | http://localhost:3000 | Comma-separated allowed origins       |
| BCRYPT_ROUNDS  | No       | 12                 | Bcrypt cost factor                       |
| BACKUP_DIR     | No       | `<project root>/backups` | Where backups are written          |
| BACKUP_RETENTION_DAYS | No | 30                | Days to keep backups (newest 7 always kept) |

### Ingestion Service (.env)

| Variable       | Required | Default            | Description                              |
|----------------|----------|--------------------|------------------------------------------|
| DB_HOST        | No       | localhost          | PostgreSQL host                          |
| DB_PORT        | No       | 5432               | PostgreSQL port                          |
| DB_NAME        | No       | device-inventory   | Database name                            |
| DB_USER        | No       | postgres           | Database user                            |
| DB_PASSWORD    | No       | (empty)            | Database password                        |
| FLASK_PORT     | No       | 5001               | Flask HTTP port                          |
| FLASK_DEBUG    | No       | false              | Enable Flask debug mode                  |
| CORS_ORIGIN    | No       | http://localhost:3000 | Allowed origins                       |

### Frontend (.env)

| Variable                | Required | Default                     |
|-------------------------|----------|-----------------------------|
| REACT_APP_API_URL       | No       | http://localhost:5000/api   |
| REACT_APP_INGESTION_URL | No       | http://localhost:5001/ingest|

---

## 10. Ports Summary

| Service             | Default Port | Configurable Via       |
|---------------------|-------------|------------------------|
| Node.js Backend     | 5000        | `PORT` in backend/.env |
| Flask Ingestion     | 5001        | `FLASK_PORT` in data-ingestion/.env |
| React Dev Server    | 3000        | (dev only)             |
| PostgreSQL          | 5432        | `DB_PORT`              |

---

## 11. User Roles

| Role   | Login Required | View | Edit Devices | Upload CSV | Manage Users |
|--------|---------------|------|-------------|-----------|-------------|
| VIEWER | No            | Yes  | No          | No        | No          |
| POC    | Yes           | Yes  | Yes*        | Yes       | No          |
| ADMIN  | Yes           | Yes  | Yes*        | Yes       | Yes         |

*POC/ADMIN can edit `current_user`, `team_name`, `usage_purpose`,
`placement_type`, `location_site`, `device_repurpose`. They cannot edit
`primary_owner` (set only via CSV ingestion).

---

## Troubleshooting

- **"Missing required environment variable"** — ensure `backend/.env` has all
  required values (DB_HOST, DB_NAME, DB_USER, DB_PASSWORD, JWT_SECRET).
- **CORS errors** — set `CORS_ORIGIN` to match the URL in the browser address bar.
- **Token expired on page refresh** — the token is stored in localStorage/sessionStorage;
  if it expires the user is redirected to login.
- **Database connection refused** — verify PostgreSQL is running and credentials are
  correct. Check `pg_hba.conf` allows connections from the app host.
