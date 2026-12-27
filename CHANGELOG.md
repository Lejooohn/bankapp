# Changelog

All notable changes to BankApp. The format follows [Keep a Changelog](https://keepachangelog.com/)
and the version follows [SemVer](https://semver.org/) (see `docs/versioning.md`).

## [Unreleased]

## [1.6.0] - 2026-12-27

A security release. Read this before upgrading from 1.5.0 or earlier.

### Before upgrading

- **Make a backup first** (`bash scripts/backup.sh`). Passwords and second-factor secrets are converted as people sign in, and earlier versions cannot read them: going back means restoring that backup.
- **HTTPS is now required**, except on `localhost`. To keep opening the app over plain HTTP on a network you trust, set `COOKIE_SECURE=false` in `.env`.
- **Everyone is signed out once.**
- **The database container is recreated** (it moves to a network of its own). Its data volume is untouched.
- **Scripts calling the API:** login no longer returns a token in the body; it sets the `bk_session` cookie, whose value can also be sent as `Authorization: Bearer`.
- The API now refuses to start without a valid `ENCRYPTION_KEY` or with the example database password.

### Dependencies

- Frontend moved off the Svelte syntax deprecated by Svelte 5 (callback props, attachments, class objects, declaration tags), with no visible change; CI now refuses it.
- Minor updates of 14 packages (among them Svelte, Vite, ApexCharts, pdfkit, TypeScript 7.1) and of the CI Node setup; `@types/bcryptjs` removed, `bcryptjs` ships its own types.

### Security

- The session is an `HttpOnly`, `Secure`, `SameSite=Strict` cookie instead of a token in `localStorage`, with a CSRF check. Everyone is signed out once, and HTTPS is required (see `docs/SECURITY.md`).
- Passwords are hashed with Argon2id; older hashes are replaced at the next sign-in.
- Second-factor secrets no longer use the backup key directly and are bound to their user.
- Sessions lasted 9 or 10 hours instead of 8, and sign-in challenges over an hour instead of 5 minutes.
- Signing out from the lock screen and changing the password now end the sessions on the server.
- Inputs are bounded and checked (lengths, dates, amounts, search parameters); errors no longer reveal internal messages.
- Exports, imports, backups and restores are limited per user. Two schedule generations cannot duplicate operations.
- Containers have fewer rights, the database has its own network, and production refuses to start without its secrets.
- Optional database role without superuser rights (`scripts/create-app-role.sh`). CI for tests, dependencies, secrets and images.
- The web server's container log no longer records query strings.

### Fixed

- Renaming a category failed with a server error.
- PDF export opened an "unauthorized" page.
- A wrong password at the lock screen, in two-step settings or when changing it no longer signs you out.
- Transaction search: an amount is found when typed as it is displayed, with a decimal comma (`28,18`), as well as with a point.
- Deleting a user showed a piece of code instead of the question in French.
- Export: the CSV and PDF files now follow the text search and the category filter in force (both were ignored), with the same matching as the list.
- Transaction search: typing more characters now narrows the results (they stayed those of the first search).

### Changed

- Delete buttons must be held down to confirm, including the deletion of selected transactions, which had no confirmation.
- The account menu grows out of its three dots and opens upwards near the bottom of the list.
- Dark mode and language are switches whose thumb stretches as it slides. The language one sits between "FR" and "EN".
- The "Pending" filter button is gone: the "Pending" balance card now does the filtering, and shows the number of operations left.
- The transaction search field is folded into its magnifier icon, and opens on hover or click. It now comes after the filter buttons.
- The README is now in two languages (`README.md`, `README.fr.md`). Its usage guide follows the current interface: button names, backups, export, scheduler and projection.

## [1.5.0] - 2026-12-26

### Added
- Demo data: `node dist/demo.js` in the API container fills an empty instance with a demo account (random password, shown once) and writes an OFX and a CSV statement to try the import with. It refuses to run once a user exists.
- `docker-compose.quickstart.yml`: a stack to try BankApp from published images, reachable from the machine itself only. The public repository publishes them for each version tag, after trying the quickstart for real. See "Try it" in the README.

## [1.4.1] - 2026-12-24

### Fixed
- Manual backup: when the database dump failed late, the application could report success and keep an empty or truncated file. Success now requires the dump to have ended without error. Check the size of manual backups made with 1.4.0 or earlier.
- Budgets: income and refunds were counted as spending (every positive amount of the period for a budget without a category). Only money going out counts now, as in the statistics.

## [1.4.0] - 2026-12-24

### Added
- Banned addresses (profile menu, admins only): list, ban for 1 hour to 30 days, unban. An admin cannot ban their own address or a local one.
- Scanners are banned by the web server itself, on any host: two requests for secrets or foreign software (`/.env`, `*.php`…) ban an address for a day, thirty rate-limit refusals in a minute for an hour, longer on repeats. Private addresses are never banned.
- The web server limits each client address to 10 requests per second, with bursts of 30; beyond that it answers 429.
- A rule whose category does not exist (deleted, or never created) is flagged on the Rules page, with a button to create it, and in the windows that apply rules.
- Motion throughout the interface: login and two-factor steps, windows, menus and view changes are animated, a refused password or code shakes the card, and a successful login or unlock is shown before the app opens. All of it is reduced when the system asks for reduced motion.
- A short confirmation appears after a successful action (transaction, transfer, account, category, rule, budget, schedule, password, two-factor).

### Changed
- The "apply all rules" window is rebuilt: counts and filters for uncategorized and replaced categories, one box per rule, one readable line per transaction with the change it brings, and the number selected.
- Two-factor code: six separate cells, sent by itself on the sixth digit. A recovery code is entered through a link of its own.

### Security
- Access log: it recorded the full request line, query string included, so an admin could read other users' search terms, payees and amounts in it. It now records the path only, as the client asked for it (an unknown path such as `/.env` is not shown as `/index.html`).

### Fixed
- Rules: "Create a new category" now creates it, and the category list of the rule form shows names.
- Apply rules: clicking a rule or its conflicts shows the operations again. Unchecking every operation of a rule now leaves them all untouched (they were still updated). The same display fault is fixed in the single-rule window (count on the button) and in the trash (count after restoring one operation).
- Escape now closes windows wherever the focus is, including just after opening and while typing in a field. A menu open inside a window closes first. The delete confirmations and the budget form respond to it too.

### Upgrade notes
- The web server now bans and rate-limits by client address. Behind a reverse proxy, check that `TRUSTED_PROXY_CIDR` covers it: otherwise all visitors look like the proxy. The deployment adds a `ban_state` volume; nothing to create.

## [1.3.0] - 2026-12-18

### Added
- Statement import: OFX files (versions 1 and 2) and any bank CSV, besides BankPerfect exports. The columns of a CSV are proposed, confirmed once and kept with the account. An OFX file with several accounts asks which one to import, and a file from another bank account than last time is flagged (migration adds `accounts.import_settings`).
- CSV import: a line with the amount of an operation still to be reconciled, up to 4 days apart, confirms that operation (scheduled or typed by hand) instead of adding a second one.
- CSV import: the categorization rules are applied to the imported lines, and the category is shown in the preview.
- CSV import: the last 10 imports are listed and can be undone. Added operations go to the trash, confirmed ones wait again (migration adds `matched_ids`, `reconciled_ids` and `undone_at` to `imports`).
- CSV import: a preview before anything is written, with duplicate detection. Lines already in the account are left out, so the same file or overlapping statements no longer create operations twice; two identical purchases on the same day are both kept. Lines that look like an existing operation under another name, or that are in the trash, are listed apart and can be ticked. An imported operation is still recognized after being renamed (migration adds the `imports` table, `transactions.import_id` and `transactions.import_fingerprint`).
- Access log (Profile > Access log, admin only): one line per request received by the web server, HAProxy style (time, client address, user, status, size, duration, request, browser), with a text filter and an "errors only" switch. Kept in two files of 10 MB at most, outside the database. The deployment adds an `access_logs` volume shared by the web server and the API.
- Category picker (new and edited operations, filters, schedules): colored chips instead of a long list, the most used
  categories first, keyboard navigation, and a category can be created on the spot by typing its name.
- New and edited operations suggest the category already used for the same payee.
- Category colors are stored with the category (migration adds `categories.color`) and picked from a palette in the
  category dialog, so a category looks the same on every device.
- Every category has an icon (picked in the category dialog, guessed from the name until then). Lists show the icon in
  the category color with the name in plain text, so categories are told apart by shape, not by color alone
  (migration adds `categories.icon`).

### Changed
- Operations: the counter says what it counts ("6 577 operations", or "146 results of 6 577" while a search or a filter is on, using the server's total instead of the loaded rows). The search field is narrower. A search or filter with no match now shows "No results" instead of the whole list.
- Language picker in the sidebar: two buttons, "Français" and "English", each named in its own language, instead of an "FR / EN" switch.
- Operations filters reworked: no more checkbox to tick before a filter works (it applies once it holds a value), the duplicate text field is gone (the search bar is the only one), amount is one control (more than, less than, ≥, ≤, =, or range), quick periods (this month, last month, last 3 months, this year), reconciliation as a three-way switch shared with the "To reconcile" button, and the filters in force show as removable chips under the toolbar, even with the panel closed, with a "Clear filters" button next to them. The open panel has a faint tinted background so it reads apart from the operations.
- Scheduler table uses the same type as the operations list: 14 px text, monospace dates and amounts (amount weight 500, n/N count and remaining balance in monospace), and the projection balance weight matches.
- Forecast balance: the figures are now computed by the server with the same rule as the generation of scheduled
  operations. An occurrence already inserted as an operation is counted once (it was counted twice during the
  last two days of a month), paused or finished schedules are left out, and a transfer schedule of another account
  that credits this one is counted. Everyday spending that no schedule covers is estimated from the last 3 full
  months (switch "Include everyday spending", off by default), so the curve is no longer far too optimistic. New: a
  "Net" column and the lowest forecast balance with its month. The chart follows theme and language changes, and the
  page refreshes when operations change. The unused forecast dialog is removed.
- Statistics: an "Excluding transfers" switch (on by default) leaves transfers between your own accounts out of
  the monthly chart and the category rankings. Uncategorized spending appears as its own "No category" row.
  The average per month is now taken over the calendar months of the period instead of only the months where the
  category appears, and the 12 months start on the first day of a month, so the first bar is no longer partial.
  The year list of the month picker follows the current year. The category panel opens on the latest month with
  spending when the current month has none yet.
- Operations list: the number of operations of each month is easier to read. It sits after the month name behind a
  thin rule, with the figure in the accent color and its label ("operations") in muted text, instead of a small
  grey figure.
- Category colors no longer depend on the browser: existing categories get a distinct color in creation order, a
  renamed category keeps its color. The old per-browser assignment is gone.
- Operations page: the "À pointer" button has the same amber background as the operations to reconcile. It now toggles the
  "To reconcile" state of the reconciliation filter, so the search runs on the server and covers every operation, not
  only the loaded ones.

### Removed
- API: `POST /api/accounts/:id/schedules/generate-month`. No screen used it, and it created the same operations again at every call. The "generate next month" button uses `generate-next-month`, which is unchanged.

### Security
- Statement import: the limits (100,000 rows, 20,000 characters and 200 columns per line, 100 accounts per OFX file) are checked before the file is split in memory, so one large file can no longer exhaust the server.
- Login rate limiting: all addresses of an IPv6 /64 share one failure budget (an attacker could start a fresh one with every address), and only failed sign-ins count, so signing in successfully no longer locks a shared address out after five logins. The limit is reserved before the password is checked, so a burst of parallel guesses can no longer get past it.
- Deployment: the guide and `.env.example` now tell to pin `TRUSTED_PROXY_CIDR` to the single address of the reverse proxy (for example `172.18.0.1/32`). The default `172.16.0.0/12` trusts every Docker network of the host, so another container could forge `X-Forwarded-For` and pick its own rate-limit bucket.
- CSV import: a row with an invalid amount (`abc`, `Infinity`) or a date that does not exist (`31/02/2026`) now refuses the whole import with the offending line numbers, instead of storing a `NaN` amount that turned every total of the account into `NaN`. Imports are limited to 100,000 rows.
- Web server: request bodies are limited to 1 MB on every route except the CSV import (60 MB). Before, the 60 MB limit applied to all of `/api/` and nginx read such a body before the API could refuse it, even without a session.
- Admin bootstrap: the first account created on an empty instance is now the admin, and the startup migration no longer promotes a user by name. A database that has users but no admin gets its oldest account promoted. Before, on a new instance, whoever registered first under another name locked everyone out with no admin at all.
- Registration: the user count, the admin check and the insert now run in one transaction under a lock, so two simultaneous registrations on an empty instance can no longer both become admin. Anonymous or non-admin callers are refused before any password is hashed or any lock is taken.
- Budgets: a budget can only point at a category of its own account (the category id came from the client unchecked), and the budget update only writes known columns.
- Backups and restores: `pg_dump` and `psql` get the database connection from `PG*` environment variables instead of a URL argument, so the database password no longer shows in the process list of the container.
- API: every response carries `Cache-Control: no-store`, so account data and backups are never kept by a browser cache or a proxy.
- Expired sessions, second-factor challenges and trusted devices are now deleted every hour (and at start-up). They were refused when presented but never removed, so the tables only grew.
- Input validation: account rename and reorder, bulk delete / restore / categorize, delete-range and the export filters are validated with Zod. A malformed value is now a 400 with no write instead of a database error.

### Fixed
- Editing a card refund or another positive operation no longer turns it into an expense: the sign only changes when the type is changed.
- Backups: restoring an account snapshot failed ("Erreur interne", nothing changed) when the account held more than about 3,800 operations. The operations are now restored in batches.
- CSV import: amounts with a thousands separator are read correctly (`1 234,56` was stored as 1 and `1.234,56` as 1.23). An amount that can be read two ways (`1.234`) is refused.
- CSV import: the sign written in the file is used, so a card refund or interest is no longer stored as an expense. In a file without signs the type still decides, and an unknown type is refused instead of becoming an expense.
- CSV import: lines skipped because they have no date or no amount are now reported, and a file with other columns gets a clear message instead of an internal error. The README describes the columns really expected.
- Category icons: categories named after going out, bars or drinks showed an empty space instead of the wine glass icon.
- Date fields: the month placeholder was cut off ("mm" looked truncated).
- Statistics: the month picker no longer shifts by one day (it included the last day of the previous month and
  dropped the last day of the chosen one). The balance history now counts the whole first month.
- Date fields: clicking the month or the year keeps the cursor there instead of jumping to the day.

## [1.2.0] - 2026-11-25

### Upgrade notes
- `git pull`, then `docker compose up -d --build`. The database migration runs at startup and only adds a column
  (`categorization_rules.deleted_at`).
- Rules that were inactive before the upgrade stay hidden: up to 1.1.0, disabling a rule and deleting it were the
  same thing. Create the ones you still want again.
- If you had changed `SCHEDULE` or `BACKUP_KEEP_*` in `docker-compose.yml`, set your values in the `x-backup-policy`
  block at the top of the file.

### Added
- Backups: the dialog lists every level (daily, weekly, monthly, manual, before a server restore), each with the
  policy applied to it, the next scheduled backup, and a warning when a nightly backup was missed. Every level can
  be downloaded and restored; weekly and monthly dumps cannot be deleted by hand.
- Backups: delete all manual backups at once, with a typed confirmation
  (`POST /api/backup/manual/delete-bulk`). Only the backups listed when the dialog opened are deleted.
- `GET /api/accounts/:id/transactions` accepts `since` (`YYYY-MM-DD`): the page holds every operation from that day.
- Scheduler: a schedule with a known end shows its remaining amount and number of occurrences under its
  amount (occurrences not inserted in the operations yet).

### Changed
- Sidebar and Operations screen redesigned: neutral surfaces with a single blue accent, IBM Plex type, one
  icon set, equal row heights, readable secondary text. A pending operation keeps a light amber row with a
  dashed circle, a ticked one shows a pen tick. Debits are red and credits green; each balance wears
  the color of its state (blue ticked, amber pending, green or red final), the occurrence count (2/3) is
  blue. The trash button turns red when it holds operations.
- Operation amounts follow the interface language (2 647,73 € in French, €2,647.73 in English).
- Operations: the current month is open by default, even when operations of a later month exist; it used to
  be the newest month.
- Sidebar: each account is a block in the color of its type (blue checking, green savings, violet investment),
  and the menu of the open account hangs inside it.
- Operations list: third parties at full strength on every row, payment modes and categories in their color,
  the date at full strength while the operation is pending.
- Categories: a card per category with its color, number of operations and share of use; sort by name or by
  use. Deleting asks in the app's own dialog.
- Categorization rules: grouped by category, with the conditions spelled out (or / and), a search, errors shown
  on the page, and a confirmation before deleting a rule.
- Category labels follow the theme everywhere (scheduler, budgets, pickers, rule dialogs).
- Light theme: soft blue-grey and ink instead of white and black, calmer colors, also in the scheduler and charts.
- Small screens: the sidebar folds into a menu button.
- Wide screens: the content uses the whole window (up to 2400 px), operations fit on one line with their
  details beside the third party, and the statistics stand on one row.
- Statistics: one main chart (expenses in the accent, income in neutral); the two pie charts become ranked
  lists with thin bars, each with its share.
- Fonts are bundled with the app and the Content-Security-Policy allows no external host: pages no longer
  call Google Fonts.
- Operations: the whole current year is loaded, with only the current month open. Months hidden by a filter keep
  their folded state, and "select all" takes the unfolded rows (or every search result) only.
- Backups dialog redesigned: one tile per kind of backup with its color, retention shown as pips (filled: backups
  present, empty: places left), each backup led by its date. Account snapshots are called "go back before a
  restore" and only shown when there are some.
- The backup policy is set once (`x-backup-policy` in `docker-compose.yml`) and given to both the backup sidecar and
  the API.
- A schedule is switched to inactive when its last occurrence is inserted, or once its end date has
  passed (checked at startup and every night). Extending its end date switches it back on.

### Fixed
- Backups: delete, download and restore work on the dumps the dialog lists. The list read `daily/` and `manual/`,
  but the three actions only looked in `last/` and refused the names of the scheduled dumps.
- The restore dialog opened behind the Backups dialog, and its English version asked for RESTORE while only
  RESTAURER was accepted.
- Restoring an account snapshot no longer asks which data to restore: the choice was ignored.
- Disabling a categorization rule no longer deletes it: it stays in the list and can be enabled again. Deletion
  has its own `deleted_at` column; rules already inactive stay hidden, also when an older backup is restored.
- Creating a rule identical to a deleted one works again (it was refused as a duplicate).
- The statistics chart follows a theme or language change right away.
- The scheduler table no longer widens the page; below its minimum width it scrolls in its own frame.
- Toggling a schedule active/inactive no longer clears its details, category, end date and transfer
  target: `PATCH /api/schedules/:id` keeps the fields that are not sent, and validates its input.
- The next occurrence after an insertion follows the schedule's frequency, day and end date.
- Operations show their own rank in the schedule (1/3, 2/3, 3/3) instead of its overall progress.
- The scheduler totals no longer drop to zero when every next occurrence is in the following year: they
  cover the active, unfinished schedules due in the next month to come, within the current year.
- The Occurrences column counts the payments of quarterly, semi-annual and annual schedules from the day
  of the month, not from the start day, and end-of-month schedules no longer skip short months. The
  last-occurrence badge uses the same count.
- Creating a quarterly, semi-annual or annual schedule that already started sets its next occurrence from
  its frequency (it was always the next month).

### Removed
- `counts` in the response of `GET /api/backup/status` (replaced by `policy`, `nextRun` and `automatic`).

## [1.1.0] - 2026-11-16

### Added
- Second factor (TOTP, RFC 6238), opt-in per user: enrolment with QR code or manual key, ten one-time
  recovery codes (downloadable as a text file), challenge at login, "remember this device" for 20 days
  (HttpOnly, Secure, SameSite=Strict cookie). Admin can reset a user's factor.
- Security headers on the API (`nosniff`, `X-Frame-Options: DENY`, referrer policy, CORP) and a
  Content-Security-Policy on the web image (same-origin scripts only, no inline script).
- `TRUSTED_PROXY_CIDR` (web image) and `TRUST_PROXY_HOPS` (API): where the reverse proxy's
  `X-Forwarded-For` is trusted.
- Automated tests: 122 backend tests (Vitest), including route tests through the real app, RFC 6238
  vectors, and deployment configuration guards. Shared package: 27 tests.
- `docs/DEPLOYMENT.md`: how the NAS stack is deployed and checked.
- `docs/architecture.md`, `docs/features.md`, `docs/database.md`: reference documents for the current code.

### Changed
- Login: a failed password is counted per client address and username (5 per 30 minutes); successful
  logins are not. The per-IP limit of 5 logins per 30 minutes is unchanged. No account-wide lockout.
- Password checks made with a session (verify-password, change-password, second-factor enrolment,
  confirmation and disabling) share one budget of 5 per user per 30 minutes.
- Enrolling or confirming a second factor requires the account password. Confirming it ends the user's
  other sessions.
- A password change, an admin password reset and an admin factor reset end the user's trusted devices
  and any open second-factor challenge.
- Restoring from a full database dump is admin-only (it was open to any signed-in user). Each restore
  request stages its data in its own schema.
- Production compose: backend runs compiled output (`node dist/index.js`) with dev dependencies pruned;
  the web image is served by nginx and proxies `/api`; no source code is mounted.
- Postgres and the API are published on 127.0.0.1 only. The web port is unchanged (`WEB_PORT`, 5173 by
  default), it now maps to the nginx listener on 8080.
- nginx overwrites `X-Forwarded-For` with the connection address and takes the real client address only
  from `TRUSTED_PROXY_CIDR`.
- `ENCRYPTION_KEY` set to the all-zero placeholder is refused; `.env.example` no longer ships a key.
- NAS scripts (backup, health check, WAL check, restore, restore test) take their folder from their own location
  and their container names from `CONTAINER_PREFIX` in `.env` (default `bankapp`). `restore.sh` stops and
  starts the current API and web containers; it used to name containers that no longer exist.

### Removed
- `POST /api/settings/change-password` (legacy password check, not used by the app).
- `POST /api/dev/clear-categories` (cleared categories for every user).

### Fixed
- Error responses no longer include raw database error messages.
- Locked-transaction lookup on PATCH and DELETE is scoped to the requesting user (it leaked whether another
  user's transaction existed and was locked).
- The rate-limit map is bounded (expired windows are purged).
- CSV imports above 1 MB were refused with `413`: the global JSON parser ran before the import route's
  50 MB parser. The import route now gets the larger limit; every other route keeps 1 MB.
  The large parser runs after authentication only: an unauthenticated request is refused before its body is read.
- The WAL check reported CRITICAL on every run: it used `bc`, which the NAS does not have. It uses `awk` now.
- The health check could count a second `0` when the API did not answer, which broke its comparison.
- The health check queried port 3000 even when the stack publishes the API on `API_PORT` (3100 on the NAS).
- The WAL check alert text said "threshold: 10 MB"; the thresholds it applies are 1 MB and 50 MB.
- `backup.sh` wrote plain gzip dumps into the backup folder, against the encryption policy. It now encrypts the
  dump inside the backend image, before it reaches the disk, and writes `manual/` in the application's format.
- `restore.sh` called `node` on the host, which the NAS does not have: no dump could be validated. It decrypts in the
  backend image, like `restore-test.sh`.
- `restore-test.sh` restored into PostgreSQL 15, which cannot load a PostgreSQL 18 dump: the weekly test had been
  failing since the migration. It uses PostgreSQL 18 now and passed on 2026-11-16.

## [1.0.0] - 2026-11-16

First release of BankApp: the rewrite of BankApp on the current stack.

### Changed
- Backend on Node.js 26, Express 5, Zod 4, TypeScript 7, PostgreSQL 18 (was Node 20, PostgreSQL 15).
- Frontend on Svelte 5, Vite 8, Tailwind CSS 4, ApexCharts 8 (was Svelte 4).
- Backend split by domain (`routes/`, `services/`, `lib/`); schedule calendar and Zod schemas shared
  through `@bankapp/shared`.
- Scheduler and transaction list split into smaller components.
- Calendar: Easter (and therefore Easter Monday, Ascension and Pentecost Monday) computed correctly.
- User interface strings are translated (French and English).
- Production frontend image served by nginx; compose names, ports and volume are configurable.

### Fixed
- Budget updates returned 500; budget creation without a start date returned 500.
- Scheduled transfers could target another user's account; generated operations had no owner.
- Generated operations of `generate-month` were not visible in lists.
- Backup list and account snapshot failed on a fresh installation.
- PostgreSQL 18 volume layout.
