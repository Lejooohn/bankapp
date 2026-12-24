// Temporary bans of scanners, inside nginx (njs): no firewall, no extra service, whatever hosts the stack.
// Keyed by the client address nginx resolved (see set_real_ip_from).
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const MAX_BAN = 30 * DAY;

// The local network and Docker are never banned. This also keeps a badly set TRUSTED_PROXY_CIDR,
// where every visitor looks like the proxy, from locking everyone out.
const PRIVATE = /^(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)|^::1$|^f[cd][0-9a-f]{2}:|^fe80:/i;

// Longer each time the same address comes back.
function strike(r, counter, limit, duration) {
  const ip = r.variables.remote_addr;
  if (PRIVATE.test(ip)) return;
  if (ngx.shared[counter].incr(ip, 1, 0) < limit) return;
  ngx.shared[counter].delete(ip);
  const times = ngx.shared.offences.incr(ip, 1, 0);
  const length = Math.min(duration * Math.pow(2, times - 1), MAX_BAN);
  ngx.shared.bans.set(ip, Date.now() + length);
  r.warn(`banned ${ip} for ${length / MINUTE} minutes (${counter})`);
}

// "1" for a banned address, empty otherwise: read by `if ($banned)`.
function banned(r) {
  const until = ngx.shared.bans.get(r.variables.remote_addr);
  return until > Date.now() ? '1' : '';
}

// A request for a secret or for software the app does not have: two of them ban for a day.
function probe(r) {
  strike(r, 'probes', 2, DAY);
  r.return(404);
}

// Refused by the rate limit: thirty within a minute ban for an hour.
function limited(r) {
  strike(r, 'floods', 30, 60 * MINUTE);
  r.return(429);
}

// List, add and lift bans. Served on port 8081, which is not published: the API calls it after checking that
// the user is an admin.
function admin(r) {
  const ip = r.args.ip;
  if (ip && r.args.action === 'ban') {
    ngx.shared.bans.set(ip, Date.now() + Math.min(Number(r.args.minutes) * MINUTE || DAY, MAX_BAN));
  }
  if (ip && r.args.action === 'unban') ['bans', 'offences', 'probes', 'floods'].forEach((zone) => ngx.shared[zone].delete(ip));
  const now = Date.now();
  const bans = ngx.shared.bans.items().filter((e) => e[1] > now).map((e) => ({ ip: e[0], until: new Date(e[1]).toISOString() }));
  r.headersOut['Content-Type'] = 'application/json';
  r.return(200, JSON.stringify(bans));
}

export default { banned, probe, limited, admin };
