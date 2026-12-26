import test from "node:test";
import assert from "node:assert/strict";
import { runDiagnostics, formatDiagnostics } from "../src/diagnostics.js";

test("doctor recognizes HTTP statuses as reachability, even IPv6 failure", async () => {
  const calls = [];
  const report = await runDiagnostics({
    fetchProbe: async (url) => { calls.push(url); return url.includes("responses") ? 405 : 200; },
    directProbe: async (url, family, signal) => {
      calls.push(url);
      assert.ok(signal instanceof AbortSignal);
      if (family === 6) throw Object.assign(new Error("Example sensitive details"), { code: "ENETUNREACH" });
      return 403;
    },
  });
  assert.equal(calls.length, 6);
  assert.equal(report.fetchReachable, true);
  assert.equal(report.results.filter(r => r.connected).length, 4);
  assert.ok(report.results.every(r => r.elapsedMs >= 0));
  const text = formatDiagnostics(report);
  assert.match(text, /HTTP 405/);
  assert.match(text, /ENETUNREACH/);
  assert.doesNotMatch(JSON.stringify(report), /Example sensitive details/);
  assert.ok(calls.every(url => url === "https://chatgpt.com/backend-api/codex/responses" || url === "https://auth.openai.com/"));
});

test("doctor identifies nested Undici errors without leaking raw exception text", async () => {
  const report = await runDiagnostics({
    fetchProbe: async () => {
      throw new TypeError("secret cookie", { cause: Object.assign(new Error("token"), { code: "UND_ERR_CONNECT_TIMEOUT" }) });
    },
    directProbe: async () => 200,
  });
  assert.equal(report.fetchReachable, false);
  assert.equal(report.results.filter(r => r.errorCode === "UND_ERR_CONNECT_TIMEOUT").length, 2);
  assert.doesNotMatch(JSON.stringify(report), /secret cookie|token/);
});

test("doctor propagates cancellation and bounds every probe with an AbortSignal", async () => {
  const controller = new AbortController();
  const rejectOnAbort = signal => new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  const promise = runDiagnostics({
    signal: controller.signal,
    fetchProbe: (_, signal) => rejectOnAbort(signal),
    directProbe: (_, __, signal) => rejectOnAbort(signal),
  });
  controller.abort();
  const report = await promise;
  assert.equal(report.fetchReachable, false);
  assert.ok(report.results.every(r => !r.connected && r.errorCode === "ABORTED"));
});
