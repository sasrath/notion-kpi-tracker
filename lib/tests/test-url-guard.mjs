// Run: node --experimental-test-module-mocks --test lib/tests/test-url-guard.mjs
import { test, mock } from "node:test";
import assert from "node:assert";
const table = { "localtest.me": ["127.0.0.1"], "evil-rebind.example": ["93.184.216.34", "10.0.0.1"], "public.example": ["93.184.216.34"], "v6local.example": ["::1"] };
mock.module("node:dns/promises", { namedExports: { lookup: async (h) => { if (!table[h]) { const e = new Error("ENOTFOUND"); throw e; } return table[h].map(a => ({ address: a, family: a.includes(":") ? 6 : 4 })); } } });
const { assertPublicURL, safeFetch } = await import("../url-guard.js");
test("blocks name resolving to loopback", () => assert.rejects(assertPublicURL("http://localtest.me/"), /non-public/));
test("blocks if ANY record is private", () => assert.rejects(assertPublicURL("http://evil-rebind.example/"), /non-public/));
test("blocks IPv6 loopback record", () => assert.rejects(assertPublicURL("http://v6local.example/"), /non-public/));
test("allows public name", () => assertPublicURL("https://public.example/x"));
test("redirect to metadata IP is blocked", async () => {
  globalThis.fetch = async (u) => u.startsWith("https://public.example")
    ? new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } })
    : new Response("SECRET");
  await assert.rejects(safeFetch("https://public.example/report"), /not allowed/);
});
test("redirect to private-resolving host is blocked", async () => {
  globalThis.fetch = async (u) => u.startsWith("https://public.example")
    ? new Response(null, { status: 301, headers: { location: "http://localtest.me/admin" } })
    : new Response("SECRET");
  await assert.rejects(safeFetch("https://public.example/report"), /non-public/);
});
test("public redirect chain is followed", async () => {
  globalThis.fetch = async (u) => u === "https://public.example/a"
    ? new Response(null, { status: 302, headers: { location: "/b" } })
    : new Response("ok:" + u);
  const r = await safeFetch("https://public.example/a");
  assert.equal(await r.text(), "ok:https://public.example/b");
});
test("redirect loop stops", async () => {
  globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: "https://public.example/loop" } });
  await assert.rejects(safeFetch("https://public.example/loop"), /Too many redirects/);
});
