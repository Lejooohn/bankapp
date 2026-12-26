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

  it('the access log records the path, never the query string', () => {
    const format = conf.slice(conf.indexOf('log_format bankapp'), conf.indexOf(';', conf.indexOf('log_format bankapp')));
    expect(format).toContain('"uri":"$log_path"');
    expect(format).not.toContain('$request_uri');
    expect(format).not.toContain('$args');
  });

  // $uri is rewritten by try_files: every probe of an unknown path was logged as /index.html.
  it('the access log records the path the client asked for, cut before the query string', () => {
    const map = conf.match(/map \$request_uri \$log_path \{\s*~(\S+) \$path_only;\s*\}/);
    expect(map).not.toBeNull();
    const logged = (requestUri: string) => requestUri.match(new RegExp(map![1]))!.groups!.path_only;
    expect(logged('/.env')).toBe('/.env');
    expect(logged('/wp-login.php?x=1')).toBe('/wp-login.php');
    expect(logged('/api/transactions?search=rent&amount=900')).toBe('/api/transactions');
  });

  it('limits the request rate of each client address', () => {
    expect(conf).toMatch(/^limit_req_zone \$binary_remote_addr zone=per_client:10m rate=10r\/s;/m);
    // At server level, so it covers every location that does not set its own.
    expect(conf).toMatch(/^  limit_req zone=per_client burst=30 nodelay;/m);
    expect(conf).toMatch(/^  limit_req_status 429;/m);
    expect(conf.match(/^\s*limit_req /gm)).toHaveLength(1);
  });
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
    // /assets/, the SPA fallback, the CSV import route, /api/, and the three of the bans.
    expect(locations.length).toBe(7);
    const withHeaders = locations.filter(loc => loc.includes('include /etc/nginx/snippets/security-headers.conf;'));
    // /api/ and the import route are proxied: the backend already sends these headers, so only the others
    // repeat them.
    expect(withHeaders.length).toBe(5);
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

describe('scanner bans (inside nginx, no firewall)', () => {
  const conf = read(`${ROOT}frontend/deploy/default.conf.template`);

  // In-memory stand-in for the njs shared dictionaries.
  const load = async () => {
    const dict = () => {
      const m = new Map<string, number>();
      return {
        get: (k: string) => m.get(k),
        set: (k: string, v: number) => m.set(k, v),
        delete: (k: string) => m.delete(k),
        incr: (k: string, d: number, init: number) => { const v = (m.get(k) ?? init) + d; m.set(k, v); return v; },
        items: () => [...m],
      };
    };
    (globalThis as any).ngx = { shared: { bans: dict(), offences: dict(), probes: dict(), floods: dict() } };
    return (await import(new URL(`${ROOT}frontend/deploy/ban.js`, import.meta.url).href)).default;
  };
  const request = (ip: string, args: Record<string, string> = {}) => {
    const r = { variables: { remote_addr: ip }, args, headersOut: {} as Record<string, string>, status: 0, body: '', warn: () => {},
      return: (status: number, body = '') => { r.status = status; r.body = body; } };
    return r;
  };

  it('bans a public address after two probes, or thirty refusals', async () => {
    const ban = await load();
    ban.probe(request('203.0.113.7'));
    expect(ban.banned(request('203.0.113.7'))).toBe('');
    ban.probe(request('203.0.113.7'));
    expect(ban.banned(request('203.0.113.7'))).toBe('1');
    for (let i = 0; i < 29; i++) ban.limited(request('203.0.113.8'));
    expect(ban.banned(request('203.0.113.8'))).toBe('');
    ban.limited(request('203.0.113.8'));
    expect(ban.banned(request('203.0.113.8'))).toBe('1');
  });

  it('never bans the local network', async () => {
    const ban = await load();
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.254', '172.18.0.1', '::1', 'fd00::1']) {
      for (let i = 0; i < 3; i++) ban.probe(request(ip));
      expect(ban.banned(request(ip)), ip).toBe('');
    }
  });

  it('lists, adds and lifts bans', async () => {
    const ban = await load();
    const listed = (args: Record<string, string> = {}) => {
      const r = request('127.0.0.1', args);
      ban.admin(r);
      return JSON.parse(r.body).map((b: any) => b.ip);
    };
    expect(listed({ action: 'ban', ip: '203.0.113.7', minutes: '60' })).toEqual(['203.0.113.7']);
    expect(ban.banned(request('203.0.113.7'))).toBe('1');
    expect(listed({ action: 'unban', ip: '203.0.113.7' })).toEqual([]);
    expect(ban.banned(request('203.0.113.7'))).toBe('');
  });

  // The port has no authentication of its own: the admin check is in the API.
  it('manages bans only on a port that is not published', () => {
    const [app, internal] = conf.split(/^server \{$/m).slice(1);
    expect(app).not.toContain('ban.admin');
    expect(internal).toContain('listen 8081;');
    expect(internal).toContain('deny all;');
    expect(read(`${ROOT}docker-compose.yml`)).not.toContain('8081');
  });

  it('counts the probes of scanners, not the requests of the app', () => {
    const pattern = new RegExp(conf.match(/location ~\* "(.*)" \{/)![1], 'i');
    for (const path of ['/.env', '/.aws/credentials', '/%2f.env', '/wp-login.php', '/geoserver/web/', '/a/default.aspx/x']) {
      expect(pattern.test(path), path).toBe(true);
    }
    for (const path of ['/', '/index.html', '/assets/index-B0IM2WS_.js', '/theme-init.js', '/api/v1/version', '/api/accounts/3/import', '/.well-known/security.txt', '/favicon.ico']) {
      expect(pattern.test(path), path).toBe(false);
    }
  });

  it('is applied by the server and shipped in the web image', () => {
    expect(conf).toMatch(/^  if \(\$banned\) \{\n    return 403;/m);
    expect(conf).toMatch(/^  error_page 429 = @limited;/m);
    const df = read(`${ROOT}frontend/Dockerfile.prod`);
    expect(df).toContain('COPY frontend/deploy/ban.js /etc/nginx/njs/ban.js');
    expect(df).toContain('load_module modules/ngx_http_js_module.so;');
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

describe('docker-compose.quickstart.yml (try it)', () => {
  const quickstart = read(`${ROOT}docker-compose.quickstart.yml`);
  const version = read(`${ROOT}VERSION`).trim();

  it('publishes one port, on this machine only unless asked otherwise', () => {
    expect(quickstart.match(/^\s+ports:/gm)).toHaveLength(1);
    expect(quickstart).toContain("- '${WEB_BIND:-127.0.0.1}:${WEB_PORT:-5173}:8080'");
  });

  it('allows the local origins without any setting', () => {
    expect(quickstart).toContain('CORS_ORIGINS: ${CORS_ORIGINS:-http://localhost:${WEB_PORT:-5173},http://127.0.0.1:${WEB_PORT:-5173}}');
  });

  it('pulls the images of this version and builds nothing', () => {
    expect(quickstart).toContain(`-api:\${BANKAPP_VERSION:-${version}}`);
    expect(quickstart).toContain(`-web:\${BANKAPP_VERSION:-${version}}`);
    expect(quickstart).not.toMatch(/^\s+build:/m);
  });

  it('needs nothing created by hand', () => {
    expect(quickstart).not.toContain('external:');
  });

  it('keeps the backup policy of the main stack', () => {
    const policy = (compose: string) => compose.match(/x-backup-policy: &backup-policy\n(?:  .*\n)+/)![0];
    expect(policy(quickstart)).toBe(policy(read(`${ROOT}docker-compose.yml`)));
  });

  it('writes into its own backup folder, never into the one of a lasting install', () => {
    expect(quickstart).not.toContain('./backups:');
    expect(quickstart.match(/- \.\/quickstart-backups:\/backups/g)).toHaveLength(2);
  });
});

describe('.github/workflows/images.yml (published images)', () => {
  const workflow = read(`${ROOT}.github/workflows/images.yml`);

  it('runs for version tags of the public repository only', () => {
    expect(workflow).toContain("tags: ['v*']");
    expect(workflow).toContain("if: github.repository == 'Lejooohn/bankapp'");
  });

  it('publishes only after the quickstart was tried for real', () => {
    const tried = workflow.indexOf('scripts/smoke-quickstart.py');
    expect(tried).toBeGreaterThan(-1);
    expect(workflow.indexOf('push: true')).toBeGreaterThan(tried);
    expect(workflow.indexOf('docker/login-action')).toBeGreaterThan(tried);
  });

  it('runs third-party actions at a fixed commit, since it can publish images', () => {
    const thirdParty = [...workflow.matchAll(/uses: (?!actions\/)(\S+)/g)].map(m => m[1]);
    expect(thirdParty.length).toBeGreaterThan(0);
    for (const action of thirdParty) expect(action).toMatch(/@[0-9a-f]{40}$/);
  });
});
