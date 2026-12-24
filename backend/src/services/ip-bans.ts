// Bans are held by the web server (frontend/deploy/ban.js). The API reads and changes them through a port
// nginx does not publish; the admin check is done here, by the routes.
import net from 'net';

export interface IpBan { ip: string; until: string }

const webAdminUrl = () => process.env.WEB_ADMIN_URL || 'http://frontend:8081';

const local = new net.BlockList();
for (const [address, prefix] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) local.addSubnet(address, prefix);
local.addAddress('::1', 'ipv6');
local.addSubnet('fc00::', 7, 'ipv6');
local.addSubnet('fe80::', 10, 'ipv6');

export const isLocalAddress = (ip: string) => local.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');

// The spelling nginx uses: "::ffff:203.0.113.7" is plain IPv4, IPv6 is lower case and compressed.
export function canonicalIp(ip: string): string {
  const plain = ip.replace(/^::ffff:(?=\d+\.)/i, '');
  return net.isIPv6(plain) ? new URL(`http://[${plain}]`).hostname.slice(1, -1) : plain;
}

// null when the web server cannot be reached (development server, or an image without the bans).
export async function callBans(params: Record<string, string> = {}): Promise<IpBan[] | null> {
  try {
    const res = await fetch(`${webAdminUrl()}/bans?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(3000) });
    return res.ok ? (await res.json()) as IpBan[] : null;
  } catch {
    return null;
  }
}
