// Non-regression guards for deployment configuration: the production stack must not
// publish the database on the LAN, mount source code, or serve the Vite dev server.
import { describe, it, expect } from 'vitest';
import fs from 'fs';

const ROOT = '../../../';
const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('docker-compose.yml (production stack)', () => {
  const compose = read(`${ROOT}docker-compose.yml`);

  it('publishes the database on loopback only', () => {
    expect(compose).toMatch(/- '127\.0\.0\.1:\$\{DB_PORT:-5433\}:5432'/);
    expect(compose).not.toMatch(/- '\$\{DB_PORT/);
  });

  it('gives the same backup policy to the API, which shows it, and to the sidecar, which applies it', () => {
    const service = (name: string) => compose.match(new RegExp(`^  ${name}:\\n(?:(?:    .*)?\\n)+`, 'm'))![0];
    for (const name of ['backend', 'backup']) expect(service(name)).toContain('<<: *backup-policy');
    for (const key of ['SCHEDULE', 'BACKUP_KEEP_DAYS', 'BACKUP_KEEP_WEEKS', 'BACKUP_KEEP_MONTHS']) {
      expect(compose.match(new RegExp(`^ +${key}:`, 'gm')), key).toHaveLength(1);
    }
  });

  it('publishes the API on loopback only', () => {
    expect(compose).toMatch(/- '127\.0\.0\.1:\$\{API_PORT:-3000\}:3000'/);
  });

  it('builds the production images and mounts no source code', () => {
    expect(compose).toMatch(/dockerfile: backend\/Dockerfile\n\s+target: prod/);
    expect(compose).toMatch(/dockerfile: frontend\/Dockerfile\.prod\n/);
    expect(compose).not.toMatch(/dockerfile: frontend\/Dockerfile\n/);
    expect(compose).not.toMatch(/\.\/backend\/src:/);
    expect(compose).not.toMatch(/\.\/frontend\/src:/);
    expect(compose).not.toMatch(/vite\.config/);
  });

  it('passes the trusted proxy range to the web container', () => {
    expect(compose).toMatch(/TRUSTED_PROXY_CIDR: \$\{TRUSTED_PROXY_CIDR:-172\.16\.0\.0\/12\}/);
  });

  it('keeps the public web port and maps it to the nginx listener', () => {
    expect(compose).toMatch(/- '\$\{WEB_PORT:-5173\}:8080'/);
  });
});

describe('Dockerfiles', () => {
  it('backend: prod stage runs compiled output with dev dependencies pruned', () => {
    const df = read(`${ROOT}backend/Dockerfile`);
    const prod = df.slice(df.indexOf('FROM base AS prod'), df.indexOf('FROM base AS dev'));
    expect(prod).toContain('npm prune --omit=dev');
    expect(prod).toContain('CMD ["node", "dist/index.js"]');
    expect(prod).not.toContain('tsx');
  });

  it('backend: the dev stage stays last so a plain build still yields the dev image', () => {
    const froms = read(`${ROOT}backend/Dockerfile`).match(/^FROM .*$/gm) ?? [];
    expect(froms[froms.length - 1]).toBe('FROM base AS dev');
  });

  it('frontend prod image serves the static bundle with nginx, not the Vite dev server', () => {
    const df = read(`${ROOT}frontend/Dockerfile.prod`);
    expect(df).toContain('FROM nginx');
    expect(df).toContain('COPY --from=build /app/frontend/dist /usr/share/nginx/html');
    expect(df).toContain('COPY frontend/deploy/default.conf.template /etc/nginx/templates/default.conf.template');
    expect(df).toContain('NGINX_ENVSUBST_FILTER=^TRUSTED_PROXY_CIDR$');
    expect(df).toContain('COPY frontend/deploy/security-headers.conf /etc/nginx/snippets/security-headers.conf');
    expect(df).not.toMatch(/npm run dev/);
  });
});

describe('frontend/deploy/default.conf.template', () => {
  const conf = read(`${ROOT}frontend/deploy/default.conf.template`);
  const headers = read(`${ROOT}frontend/deploy/security-headers.conf`);

  it('sends a CSP that blocks inline and eval scripts and framing', () => {
    const csp = headers.match(/Content-Security-Policy "([^"]+)"/)?.[1] ?? '';
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it('loads nothing from another host: the fonts are bundled', () => {
    const csp = headers.match(/Content-Security-Policy "([^"]+)"/)?.[1] ?? '';
    expect(csp).not.toMatch(/https?:/);
    for (const file of ['frontend/index.html', 'frontend/src/main.ts', 'frontend/src/styles/global.css']) {
      expect(read(`${ROOT}${file}`), file).not.toMatch(/(?:url\(|import |src=|href=)\s*['"]?https?:/);
    }
  });

  it('includes the security headers in every location, since add_header is not inherited', () => {
    const locations = conf.match(/location [^{]+\{[\s\S]*?\n  \}/g) ?? [];
    // /assets/, the SPA fallback, the CSV import route and /api/.
    expect(locations.length).toBe(4);
    const withHeaders = locations.filter(loc => loc.includes('include /etc/nginx/snippets/security-headers.conf;'));
    // /api/ and the import route are proxied: the backend already sends these headers, so only the SPA
    // locations repeat them.
    expect(withHeaders.length).toBe(2);
    expect(locations.find(loc => loc.startsWith('location /api/'))).not.toContain('security-headers.conf');
  });

  it('takes the client address from X-Forwarded-For only from the trusted proxy range', () => {
    expect(conf).toContain('set_real_ip_from ${TRUSTED_PROXY_CIDR};');
    expect(conf).toContain('real_ip_header X-Forwarded-For;');
  });

  it('overwrites X-Forwarded-For with the connection address instead of appending to it', () => {
    // Appending let a client prepend a forged address; the backend trusts one hop only.
    expect(conf).toContain('proxy_set_header X-Forwarded-For $remote_addr;');
    expect(conf).not.toContain('$proxy_add_x_forwarded_for');
  });

  it('disables buffering on /api so server-sent events stream', () => {
    expect(conf).toMatch(/location \/api\/ \{[\s\S]*proxy_buffering off;/);
  });

  it('allows the CSV import body size (50 MB JSON)', () => {
    expect(conf).toContain('client_max_body_size 60m;');
  });

  // Audit point 4: nginx buffers a request body before the API can refuse it, so a 60 MB limit on all of
  // /api/ let an unauthenticated client make the server swallow 60 MB per request.
  it('limits request bodies to 1 MB by default and allows 60 MB only on the CSV import route', () => {
    expect(conf).toMatch(/server \{[^]*?\n  client_max_body_size 1m;/);
    expect(conf.match(/client_max_body_size 60m;/g)).toHaveLength(1);
    const big = conf.match(/location ([^{]+)\{[^}]*client_max_body_size 60m;[^}]*\}/);
    expect(big![1].trim()).toBe('~ ^/api/accounts/[^/]+/import$');
  });

  it('proxies the import route the same way as the rest of /api/', () => {
    const block = conf.match(/location ~ \^\/api\/accounts\/\[\^\/\]\+\/import\$ \{[^}]*\}/);
    expect(block).not.toBeNull();
    expect(block![0]).toContain('proxy_set_header X-Forwarded-For $remote_addr;');
    expect(block![0]).toContain('proxy_pass $backend_upstream;');
  });
});

describe('frontend/index.html', () => {
  it('has no inline script, so the CSP can forbid inline scripts', () => {
    const html = read(`${ROOT}frontend/index.html`);
    const inline = html.match(/<script(?![^>]*\ssrc=)[^>]*>/g) ?? [];
    expect(inline).toEqual([]);
    expect(html).toContain('<script src="/theme-init.js"></script>');
  });

  it('ships the theme bootstrap as a static file', () => {
    expect(fs.existsSync(new URL(`${ROOT}frontend/public/theme-init.js`, import.meta.url))).toBe(true);
  });
});

describe('database schema (additive migration)', () => {
  it('creates the second-factor tables idempotently', () => {
    const db = read(`${ROOT}backend/src/db.ts`);
    for (const table of ['user_totp', 'user_recovery_codes', 'mfa_challenges', 'trusted_devices']) {
      expect(db).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
    }
    expect(db).not.toContain('user_known_ips');
  });
});

// Audit point 2: the web container trusts X-Forwarded-For only from the proxy's address. The default
// range (172.16.0.0/12) covers every Docker bridge of the host, so another container could forge the
// header. A deployment must pin the single address the reverse proxy connects from.
describe('trusted proxy range', () => {
  const envExample = read(`${ROOT}.env.example`);
  const deployment = read(`${ROOT}docs/DEPLOYMENT.md`);

  it('.env.example documents pinning TRUSTED_PROXY_CIDR to one address, and how to find it', () => {
    expect(envExample).toMatch(/^# ?TRUSTED_PROXY_CIDR=\d+\.\d+\.\d+\.\d+\/32$/m);
    expect(envExample).toContain('docker network inspect');
  });

  it('the deployment guide tells to pin it to a single address and warns about the default', () => {
    expect(deployment).toMatch(/TRUSTED_PROXY_CIDR[^\n]*\/32/);
    expect(deployment).toMatch(/every Docker (bridge|network)/i);
  });
});
