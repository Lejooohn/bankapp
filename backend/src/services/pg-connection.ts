// Connection settings for the PostgreSQL command-line tools (pg_dump, psql).
//
// Given as a URL argument, the database password is visible to every process of the container
// (`ps`, /proc/<pid>/cmdline). The libpq environment variables carry the same settings without
// putting them in the argument list.

export function pgEnvFromUrl(databaseUrl: string): Record<string, string> {
  const url = new URL(databaseUrl);
  const env: Record<string, string> = {};
  // An IPv6 host is bracketed in a URL ([::1]) but not in PGHOST.
  if (url.hostname) env.PGHOST = decodeURIComponent(url.hostname).replace(/^\[|\]$/g, '');
  if (url.port) env.PGPORT = url.port;
  if (url.username) env.PGUSER = decodeURIComponent(url.username);
  if (url.password) env.PGPASSWORD = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (database) env.PGDATABASE = database;
  const sslmode = url.searchParams.get('sslmode');
  if (sslmode) env.PGSSLMODE = sslmode;
  return env;
}
