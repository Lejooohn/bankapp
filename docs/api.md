# BankApp API Documentation

## Monitoring Endpoints

### GET /api/backup/wal-status

Monitor PostgreSQL Write-Ahead Log (WAL) gap — critical for data persistence health.

**Authentication:** session (admin only)

**Response:**
```json
{
  "gapBytes": 524288,
  "gapMB": 0.5,
  "level": "ok",
  "checkedAt": "2026-10-02T18:30:45.123Z"
}
```

**Fields:**
- `gapBytes` — WAL gap in bytes (difference between current LSN and redo LSN)
- `gapMB` — WAL gap in megabytes (rounded to 2 decimals)
- `level` — Classification: `"ok"` (< 1 MB), `"warning"` (1-50 MB), `"critical"` (≥ 50 MB)
- `checkedAt` — ISO 8601 timestamp when the check was performed

**Thresholds:**
- **OK:** < 1 MB — Data is being flushed to disk normally
- **Warning:** 1-50 MB — Data accumulating in cache; monitor closely
- **Critical:** ≥ 50 MB — **Data stuck in RAM**, at risk of loss on crash

**Example:** Sep 2026 incident had WAL gap of 77.5 MB due to `vm.dirty_ratio=20` on Synology NAS.

**Background:** PostgreSQL's `fsync=on` setting writes to the OS buffer cache, not directly to disk. The kernel then decides when to physically write to storage based on system parameters like `vm.dirty_ratio`. If the WAL gap grows large, data may be lost if the system crashes before it reaches disk.

---

## Statement import

### POST /api/accounts/:id/import

Body: `csv` (content of the file, OFX included), `filename` (optional), `format` (`bankperfect` or `csv`, recognized when
absent), `mapping` (columns of a CSV, from 0), `ofx_account` (one of the returned accounts), `preview` (default `false`), `include_lines` and
`exclude_lines` (line numbers in the file, default empty).

- `preview: true` writes nothing. It returns `counts` and `rows`, each with its `line` and `status`: `new`,
  `duplicate` (already in the account), `pending` (confirms an unreconciled operation, same amount, up to 4 days
  apart), `possible` (same day and amount, other name) or `trashed`.
- A preview can answer with a question instead: `needs: "account"` with the `accounts` of the OFX file, or
  `needs: "mapping"` with the `header`, a `sample` and a proposed `mapping`. Without `preview` this is a `400`.
- `other_account: true` means the OFX file comes from another bank account than the last import.
- Otherwise the comparison is made again and the `new` rows are imported, minus `exclude_lines`, plus the rows of
  `include_lines` whatever their status. The `pending` rows left out of
  `include_lines` mark the operation they confirm. Returns `imported`, `matched`, `ignored`, `import_id`, `skipped` and
  `skipped_lines`.

A file that cannot be read without doubt is refused with `400` and nothing is written.

### GET /api/accounts/:id/imports

The last 10 imports: `id`, `filename`, `created_at`, `imported_count`, `matched_count`, `remaining` (added operations not
deleted since) and `undone_at`.

### POST /api/accounts/:id/imports/:importId/undo

Moves the operations added by the import to the trash and puts the confirmed ones back to unreconciled. Returns `removed`
and `unmatched`. `404` when the import is not the caller's or was already undone. The file can then be imported again.

---

## Admin Endpoints

### GET /api/admin/users

List all user accounts (admin only).

### PATCH /api/admin/users/:id

Rename a user account (admin only).

---

### GET /api/admin/access-logs?q=&errors=1&limit=
Admin only. The web server's access log, newest first: `{ available, entries }`. Each entry has `time`, `ip`, `user`,
`method`, `uri`, `protocol`, `status`, `bytes`, `duration` (seconds), `upstream`, `host`, `referer`, `agent`.
`q` filters on address, user, method, URI, status and browser; `errors=1` keeps statuses 400 and above; `limit`
is 500 by default, 2000 at most. `available` is false when no log file exists (development server).
nginx writes the file in the `access_logs` volume; the API rotates it past 10 MB and keeps one previous file.
The user name comes from the `X-Bankapp-User` response header, which nginx logs and removes. `uri` is the path as
the client asked for it, without the query string; headers, cookies and bodies are not logged.

### GET /api/admin/bans
Admin only. `{ available, bans: [{ ip, until }] }`: the addresses the web server currently refuses. `available` is
false when the web server cannot be reached (development server).

### POST /api/admin/bans
Admin only. Body `{ "ip": "203.0.113.7", "hours": 24 }` (1 to 720). Refused (400) for a local network address and
for the address the request comes from; 503 when the web server cannot be reached.

### DELETE /api/admin/bans/:ip
Admin only. Lifts the ban and forgets the address's earlier offences.

The API reaches the web server on `WEB_ADMIN_URL` (default `http://frontend:8081`), a port that is not published.

## Backup Endpoints

A full dump is designated by its name and its level, `category`: `daily`, `weekly`, `monthly`, `manual` or
`pre-restore` (the folder that holds it). A weekly and a monthly dump can have the same name.

### GET /api/backup/status

`{ status, backups, safetySnapshots, policy, nextRun, automatic }`. Admins get every full dump of every level, and
`automatic` (last daily dump and `state`: `ok`, `late` after 26 h, `none`). Other users only get the snapshots of
their own account (`?accountId=`). `policy` is read from the settings given to the backup sidecar
(`x-backup-policy` in `docker-compose.yml`); an unreadable setting is `null`.

### GET /api/backup/download/:filename?category=

Download a full dump, decrypted (admin only).

### DELETE /api/backup/:filename?category=

Delete a full dump (admin only). Weekly and monthly dumps are refused: only their retention removes them.

### POST /api/accounts/:id/backup/restore

Body: `{ filename, category?, tables, destination, newAccountName? }`. Full dumps are admin only.

### POST /api/backup/manual/delete-bulk

Delete several manual backups (admin only). Body: `{ filenames: [...] }`, the names to delete from `manual/`;
scheduled dumps are never touched. Returns `{ deleted, failed }`.

---

## See Also
- `backend/src/services/wal-monitor.ts` — WAL gap monitoring implementation
- `backend/src/index.ts` (~3680) — Cron job that monitors WAL gap every 15 minutes

## Operations

### GET /api/accounts/:id/transactions

Newest first, as `{ data, total }`. `limit` (default 100, max 500) and `offset` page through the list.
`since` (`YYYY-MM-DD`) extends the page so it holds every operation from that day on, even beyond `limit`;
an invalid date is a `400`. The Operations page uses it to load the whole current year.

## Authentication: second factor (TOTP)

Opt-in per user. Without an enabled factor the login is unchanged: the password returns a session.

### POST /api/auth/login

Returns `{ user, theme, themeSchedule }` and sets the session cookie `bk_session`, **or**, when the factor is enabled and
the request has no valid device cookie, `{ mfa_required: true, mfa_token }` with no session.
`mfa_token` is valid for 5 minutes.

### POST /api/auth/mfa/verify

Body: `{ mfa_token, code, remember? }`. `code` is a 6-digit TOTP or a recovery code (case and
dashes are ignored). Returns the session on success. A challenge allows 5 attempts. Each TOTP
step is accepted once. With `remember: true` the response sets an `HttpOnly; Secure; SameSite=Strict`
cookie `bk_device` (path `/api/auth`, 20 days) that skips the second step on that browser.

### Settings (signed-in user)

| Method | Path | Body | Result |
|---|---|---|---|
| GET | `/api/auth/mfa` | — | `{ enabled, recovery_codes_remaining }` |
| POST | `/api/auth/mfa/enroll` | `{ password }` | `{ secret, otpauth }` (not yet enabled) |
| POST | `/api/auth/mfa/confirm` | `{ password, code }` | enables the factor, ends the user's other sessions; `{ recovery_codes }` shown once |
| DELETE | `/api/auth/mfa` | `{ password, code }` | disables it and clears trusted devices |

### Admin

`POST /api/admin/users/:id/mfa/reset` removes a user's factor, recovery codes and trusted devices.

Changing a password (self-service or admin reset) also removes the user's trusted devices.

### Sessions and requests

The session is the `bk_session` cookie (`HttpOnly; Secure; SameSite=Strict; Path=/api`, 8 hours).
`Authorization: Bearer <token>` is accepted too. A `POST`, `PUT`, `PATCH` or `DELETE` authenticated by the cookie
needs the header `X-Bankapp-Request: 1`, otherwise `403`.

Per user and per 5 minutes: 30 exports, 60 imports, 10 restores, 20 snapshots, 30 backup downloads, 10 full
backups. At most 10 event streams at once.

### Rate limits (authentication)

All in memory, per backend process: they reset when the backend restarts.

| Limit | Applies to | Window |
|---|---|---|
| 5 login requests per client address | `POST /api/auth/login` (every attempt counts) | 30 min |
| 5 failed passwords per client address and exact username | `POST /api/auth/login` | 30 min, cleared on success |
| 5 password checks per user | verify-password, change-password, second-factor enrolment, confirmation, disabling | 30 min |
| 30 second-factor verifications per client address | `POST /api/auth/mfa/verify` | 30 min |
| 10 wrong second-factor codes per user | `POST /api/auth/mfa/verify` | 30 min |
| 5 attempts per challenge; a challenge lasts 5 minutes; one open challenge per user | `POST /api/auth/mfa/verify` | — |

Rate-limited responses are `429`. Wrong passwords and wrong codes are `401` with the same message whether
or not the account exists. There is no account-wide lockout: a failure from one client never blocks another
client's correct login. Accounts without a second factor have no account-wide cap on password guessing.

### Response headers

- API: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Cross-Origin-Resource-Policy: same-origin`. No `X-Powered-By`.
- Web (nginx): the same headers plus a Content-Security-Policy that allows same-origin scripts only, no
  inline script, and nothing from another host (fonts are bundled).

---

## Admin Endpoints (second factor and passwords)

### POST /api/admin/users/:id/mfa/reset

Removes the user's second factor, recovery codes and trusted devices, and ends their open challenges.
Admin only. `404` if the user does not exist.

### PATCH /api/admin/users/:id/password

Sets a new password (admin only). Ends the user's sessions, trusted devices and open challenges.

---

## Account Backup Restore

### POST /api/accounts/:id/backup/restore

Restores selected data (`tables`) of a backup file into the account (`destination`: `current` or `new`).

- A **safety snapshot** (`bankapp-safety-…`) can be restored by its owner.
- A **full database dump** (`bankapp-YYYYMMDD-HHMMSS.sql.gz`) is **admin only** (`403` otherwise), because it
  holds every user's data. Only the requester's own rows are written.
- Each request stages the dump in its own schema, dropped at the end of the request.

---

## Removed endpoints

- `POST /api/settings/change-password` — removed. Use `POST /api/auth/change-password`.
- `POST /api/dev/clear-categories` — removed.
