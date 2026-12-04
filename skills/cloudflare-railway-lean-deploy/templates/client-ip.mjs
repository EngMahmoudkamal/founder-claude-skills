// client-ip.mjs: trust Cloudflare's visitor headers only when the request really came from Cloudflare.
//
// Behind Cloudflare -> platform proxy (e.g. Railway) -> your app, the TCP peer your app sees is the
// platform's proxy, not Cloudflare. The platform tells you who connected to *its* edge, usually as the
// right-most X-Forwarded-For entry. If that address is a Cloudflare edge, `cf-connecting-ip` and
// `cf-ipcountry` were set by Cloudflare. If it is not (someone called your *.up.railway.app host
// directly), those headers are attacker-controlled and must be ignored.
//
// Verify once on your platform: log req.headers on a debug route, call it through Cloudflare and
// directly, and confirm which entry holds the address that connected to the platform edge.
//
// Usage:
//   import { clientInfo } from './client-ip.mjs';
//   const { ip, country, viaCloudflare } = clientInfo(req);   // Node http / Express / Fastify raw req

import net from 'node:net';

// Snapshot of https://www.cloudflare.com/ips-v4 and https://www.cloudflare.com/ips-v6.
// Refresh at deploy time with refreshCloudflareRanges() or by updating this list; the ranges change rarely.
export const CLOUDFLARE_RANGES = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
  '2a06:98c0::/29', '2c0f:f248::/32',
];

let blockList = buildBlockList(CLOUDFLARE_RANGES);

function buildBlockList(ranges) {
  const list = new net.BlockList();
  for (const r of ranges) {
    const [addr, bits] = r.trim().split('/');
    if (!addr || !bits) continue;
    list.addSubnet(addr, Number(bits), net.isIPv6(addr) ? 'ipv6' : 'ipv4');
  }
  return list;
}

/** Normalize "::ffff:1.2.3.4", "[2606:4700::1]:443", "1.2.3.4:5678" to a bare IP, or null. */
export function normalizeIp(value) {
  if (!value || typeof value !== 'string') return null;
  let v = value.trim();
  if (v.startsWith('[')) v = v.slice(1, v.indexOf(']'));
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(v)) v = v.split(':')[0];
  if (v.toLowerCase().startsWith('::ffff:') && net.isIPv4(v.slice(7))) v = v.slice(7);
  return net.isIP(v) ? v : null;
}

export function isCloudflareIp(ip) {
  const n = normalizeIp(ip);
  if (!n) return false;
  return blockList.check(n, net.isIPv6(n) ? 'ipv6' : 'ipv4');
}

/**
 * The address that connected to your platform's edge.
 * Default: the right-most X-Forwarded-For entry (appended by the platform proxy), else the socket peer.
 * Pass `platformHops` > 1 if more than one proxy you control appends entries.
 */
export function platformPeer(req, { platformHops = 1 } = {}) {
  const xff = String(req.headers['x-forwarded-for'] || '')
    .split(',').map((s) => s.trim()).filter(Boolean);
  if (xff.length >= platformHops) return normalizeIp(xff[xff.length - platformHops]);
  return normalizeIp(req.socket && req.socket.remoteAddress);
}

export function clientInfo(req, opts = {}) {
  const peer = platformPeer(req, opts);
  const viaCloudflare = isCloudflareIp(peer);
  const cfIp = normalizeIp(String(req.headers['cf-connecting-ip'] || ''));
  const cfCountry = String(req.headers['cf-ipcountry'] || '').toUpperCase();
  return {
    ip: viaCloudflare && cfIp ? cfIp : peer,
    // "XX" = unknown, "T1" = Tor in Cloudflare's scheme. Only trusted when via Cloudflare.
    country: viaCloudflare && /^[A-Z][A-Z0-9]$/.test(cfCountry) ? cfCountry : null,
    viaCloudflare,
    peer,
  };
}

/** Optional: fetch the current ranges at startup (falls back to the snapshot on any error). */
export async function refreshCloudflareRanges({ timeoutMs = 4000 } = {}) {
  try {
    const get = async (u) => {
      const r = await fetch(u, { signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`${u} ${r.status}`);
      return (await r.text()).split(/\s+/).filter((l) => l.includes('/'));
    };
    const ranges = [...(await get('https://www.cloudflare.com/ips-v4')), ...(await get('https://www.cloudflare.com/ips-v6'))];
    if (ranges.length < 10) throw new Error('suspiciously short range list');
    blockList = buildBlockList(ranges);
    return ranges.length;
  } catch {
    return 0;
  }
}
