# Security operations

What the app does is described in the README ("Security"). This file is what an operator has to do.

## Upgrading to 1.6.0

- **Everyone is signed out once.** Sessions moved to a cookie.
- **HTTPS is required** (or `localhost`): the cookie is `Secure`. To keep plain HTTP on a trusted network, set
  `COOKIE_SECURE=false` in `.env`, knowing the session can then be read on that network.
- **Back up first, and know that going back is not free.** Passwords are rehashed with Argon2id at the next
  sign-in and second-factor secrets are rewritten at the next accepted code. An earlier version reads neither:
  after a rollback, restore the backup taken before the deployment, or reset those passwords and factors.
- The stack now has a second network (`db`), so `up -d` recreates the database container. The data volume is
  untouched.

## Secrets

| Secret | Used for | Rotation |
|---|---|---|
| `POSTGRES_PASSWORD` | database superuser (backups, administration) | `ALTER ROLE bankapp PASSWORD '…'`, then `.env`, then `up -d` |
| `APP_DB_PASSWORD` | the application's database role | change `.env`, run `scripts/create-app-role.sh`, restart the backend |
| `ENCRYPTION_KEY` | backups at rest; second-factor secrets when no dedicated key is set | see below |
| `TOTP_ENCRYPTION_KEY` | second-factor secrets (optional) | see below |

Keep both keys outside the server, apart from the backups.

**`ENCRYPTION_KEY` cannot be swapped in place**: existing backups stay encrypted with the old one. Keep the old
key for as long as you keep those files (`scripts/decrypt-backup.mjs`). If second-factor secrets depend on it (no
`TOTP_ENCRYPTION_KEY`), reset the second factor of each user after the change.

**`TOTP_ENCRYPTION_KEY`** can be added at any time: secrets written before stay readable and move to it at the next
accepted code. Changing or removing it afterwards requires an administrator to reset the second factors.

**If a secret may have leaked**, change it, then end all sessions:
`docker exec <db> psql -U bankapp -d bankapp -c 'DELETE FROM sessions; DELETE FROM trusted_devices;'`

## Database role without superuser rights

The default connection uses the `bankapp` superuser. To give the application its own role, follow the steps at the
top of `scripts/create-app-role.sh`. It changes table ownership, not data, and can be undone by removing
`APP_DB_USER` and `APP_DB_PASSWORD` from `.env`. After `scripts/restore.sh`, the script is run again on its own when
`APP_DB_USER` is set.

## Dependencies and images

CI (`.github/workflows/ci.yml`) runs tests, builds, `npm audit` (fails on high), a committed-secret check and an
image scan (fails on a fixable critical finding). Dependabot proposes updates weekly; major versions are reviewed
by hand. To accept a finding temporarily, record it here with its reason and a review date.
