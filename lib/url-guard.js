/**
 * URL guard — blocks server-side requests to private, loopback, link-local
 * and other non-public addresses (SSRF protection).
 *
 * Checks the URL syntax, resolves the hostname via DNS and rejects any
 * non-public address, and re-validates every redirect hop.
 */

import { lookup } from "node:dns/promises";
import net from "node:net";

const blocked = new net.BlockList();

// IPv4 ranges that must never be fetched server-side
[
  ["0.0.0.0", 8],        // "this" network
  ["10.0.0.0", 8],       // private
  ["100.64.0.0", 10],    // carrier-grade NAT
  ["127.0.0.0", 8],      // loopback
  ["169.254.0.0", 16],   // link-local / cloud metadata
  ["172.16.0.0", 12],    // private
  ["192.0.0.0", 24],     // IETF protocol assignments
  ["192.168.0.0", 16],   // private
  ["198.18.0.0", 15],    // benchmarking
  ["224.0.0.0", 4],      // multicast
  ["240.0.0.0", 4],      // reserved + broadcast
].forEach(([addr, prefix]) => blocked.addSubnet(addr, prefix, "ipv4"));

// IPv6 ranges
[
  ["::", 128],           // unspecified
  ["::1", 128],          // loopback
  ["fc00::", 7],         // unique local
  ["fe80::", 10],        // link-local
  ["ff00::", 8],         // multicast
].forEach(([addr, prefix]) => blocked.addSubnet(addr, prefix, "ipv6"));

/** True if the IP literal is not a public address. */
export function isBlockedIP(ip) {
  const family = net.isIP(ip);
  if (family === 0) return true;
  if (family === 6) {
    // IPv4-mapped IPv6 (::ffff:127.0.0.1) — check the embedded IPv4 address
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return blocked.check(mapped[1], "ipv4");
    return blocked.check(ip, "ipv6");
  }
  return blocked.check(ip, "ipv4");
}

/** Synchronous syntax check: http(s) only, no credentials, no obviously local hosts. */
export function isAllowedURLSyntax(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!["http:", "https:"].includes(u.protocol)) return false;
  if (u.username || u.password) return false;
  if (u.port && !["80", "443"].includes(u.port)) return false;

  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return false;
  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (host.endsWith(".internal") || host.endsWith(".local")) return false;
  // WHATWG URL normalises decimal/hex/octal IPv4 forms (e.g. 2130706433) to dotted quads,
  // so checking literals here also covers those encodings.
  if (net.isIP(host) && isBlockedIP(host)) return false;
  return true;
}

/** Full check: syntax plus DNS resolution — every resolved address must be public. */
export async function assertPublicURL(url) {
  if (!isAllowedURLSyntax(url)) throw new Error("URL is not allowed");
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return; // literal already checked above

  let addrs;
  try {
    addrs = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error("Could not resolve host");
  }
  if (!addrs.length || addrs.some((a) => isBlockedIP(a.address))) {
    throw new Error("URL resolves to a non-public address");
  }
}

/**
 * fetch() that only talks to public hosts. Redirects are followed manually
 * (max 5) and each hop is validated again.
 */
export async function safeFetch(url, options = {}, maxRedirects = 5) {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertPublicURL(current);
    const res = await fetch(current, { ...options, redirect: "manual" });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location"), current).toString();
      continue;
    }
    return res;
  }
  throw new Error("Too many redirects");
}
