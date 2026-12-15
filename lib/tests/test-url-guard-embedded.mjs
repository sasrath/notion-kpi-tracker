// Run: node --test lib/tests/test-url-guard-embedded.mjs
// IPv6 forms that embed a private IPv4 address must be blocked; public ones must still pass.
import { test } from "node:test";
import assert from "node:assert";
import { isBlockedIP, isAllowedURLSyntax } from "../url-guard.js";

const blockedURLs = [
  "http://[64:ff9b::7f00:1]/",          // NAT64 → 127.0.0.1
  "http://[64:ff9b::169.254.169.254]/", // NAT64 → cloud metadata
  "http://[64:ff9b::a00:1]/",           // NAT64 → 10.0.0.1
  "http://[::127.0.0.1]/",              // IPv4-compatible → 127.0.0.1
  "http://[::a9fe:a9fe]/",              // IPv4-compatible → 169.254.169.254
  "http://[2002:7f00:1::]/",            // 6to4 → 127.0.0.1
  "http://[2002:c0a8:101::1]/",         // 6to4 → 192.168.1.1
  "http://[64:ff9b:1::a00:1]/",         // local-use NAT64
  "http://[2001:0:4136:e378::1]/",      // Teredo
  "http://[::ffff:127.0.0.1]/",         // IPv4-mapped (regression)
  "http://[::1]/",                      // loopback (regression)
  "http://[fe80::1]/",                  // link-local (regression)
];

const allowedURLs = [
  "https://example.com/report",
  "http://[64:ff9b::5db8:d822]/",       // NAT64 → 93.184.216.34 (public)
  "http://[2002:5db8:d822::1]/",        // 6to4 → 93.184.216.34 (public)
  "http://[2606:4700:4700::1111]/",     // public IPv6
  "http://93.184.216.34/",              // public IPv4
];

for (const u of blockedURLs) {
  test(`blocks ${u}`, () => assert.equal(isAllowedURLSyntax(u), false));
}
for (const u of allowedURLs) {
  test(`allows ${u}`, () => assert.equal(isAllowedURLSyntax(u), true));
}

test("DNS answers in embedded forms are blocked too", () => {
  for (const ip of ["64:ff9b::7f00:1", "::7f00:1", "2002:a00:1::", "::ffff:10.0.0.1"]) {
    assert.equal(isBlockedIP(ip), true, ip);
  }
  assert.equal(isBlockedIP("2606:4700:4700::1111"), false);
});
