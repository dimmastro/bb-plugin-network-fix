import https from "node:https";
import { performance } from "node:perf_hooks";

const TARGETS = Object.freeze([
  { name: "ChatGPT Responses", url: "https://chatgpt.com/backend-api/codex/responses" },
  { name: "OpenAI Auth", url: "https://auth.openai.com/" },
]);

const PROBE_TIMEOUT_MS = 12_000;

function safeErrorCode(error) {
  // Never emit raw messages, headers, cookies, URL credentials, or stack traces.
  let e = error;
  for (let depth = 0; e && depth < 6; depth++, e = e.cause) {
    if (typeof e.code === "string" && /^[A-Z0-9_]{1,64}$/.test(e.code)) return e.code;
    if (e.name === "TimeoutError") return "TIMEOUT";
    if (e.name === "AbortError") return "ABORTED";
  }
  return "REQUEST_FAILED";
}

function boundedSignal(parent, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return parent ? AbortSignal.any([parent, timeout]) : timeout;
}

async function fetchHead(url, signal) {
  const response = await fetch(url, {
    method: "HEAD",
    redirect: "manual",
    credentials: "omit",
    signal,
  });
  // HEAD generally has no body; cancel defensively in case of a bad server.
  if (response.body) await response.body.cancel().catch(() => {});
  return response.status;
}

function httpsHead(url, family, signal) {
  return new Promise((resolve, reject) => {
    const request = https.request(url, {
      method: "HEAD",
      family,
      autoSelectFamily: false,
      agent: false,
      signal,
    }, response => {
      const status = response.statusCode;
      response.resume();
      if (typeof status === "number") resolve(status);
      else reject(new Error("Missing status code"));
    });
    request.on("error", reject);
    request.end();
  });
}

/** Dependency injection is only for offline tests; users cannot supply URLs. */
export async function runDiagnostics({
  signal,
  timeoutMs = PROBE_TIMEOUT_MS,
  fetchProbe = fetchHead,
  directProbe = httpsHead,
} = {}) {
  const tests = TARGETS.flatMap(target => [
    { target, transport: "node-fetch", call: s => fetchProbe(target.url, s) },
    { target, transport: "ipv4-direct", call: s => directProbe(target.url, 4, s) },
    { target, transport: "ipv6-direct", call: s => directProbe(target.url, 6, s) },
  ]);
  const results = await Promise.all(tests.map(async ({ target, transport, call }) => {
    const start = performance.now();
    try {
      const status = await call(boundedSignal(signal, timeoutMs));
      return { target: target.name, transport, connected: true, status, elapsedMs: Math.round(performance.now() - start) };
    } catch (error) {
      return { target: target.name, transport, connected: false, errorCode: safeErrorCode(error), elapsedMs: Math.round(performance.now() - start) };
    }
  }));
  return {
    fetchReachable: results.filter(row => row.transport === "node-fetch").every(row => row.connected),
    results,
    note: "Any HTTP status establishes HTTP reachability only; this is not an authenticated Codex or Account Pooler test. Direct probes do not use an HTTP proxy; normal fetch may differ from the Pooler's dispatcher.",
  };
}

export function formatDiagnostics(report) {
  const lines = ["Network Fix connectivity test (unauthenticated HEAD requests):"];
  for (const row of report.results) {
    lines.push(`${row.target.padEnd(19)}  ${row.transport.padEnd(12)}  ${row.connected ? "HTTP " + row.status : row.errorCode}  (${row.elapsedMs} ms)`);
  }
  lines.push("", report.fetchReachable ? "Node fetch reached both endpoints." : "Node fetch failed on at least one endpoint.", report.note);
  return lines.join("\n");
}
