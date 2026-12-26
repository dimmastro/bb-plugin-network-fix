import test from "node:test";
import assert from "node:assert/strict";
import { createPlugin } from "../src/server.js";
import { createCoordinator, nodeRuntime } from "../src/policy.js";

function fixture(initialSettings = {}) {
  const defaults = { dnsOrder: "verbatim", autoSelectFamily: true, attemptTimeoutMs: 250 };
  const values = { ...defaults };
  const coordinator = createCoordinator({
    read: () => ({ ...values }),
    write: (key, value) => { values[key] = value; },
  });
  const registrations = { dispose: [], logs: [], settings: [], cli: null };
  const stored = { ...initialSettings };
  const bb = {
    settings: {
      define(descriptors) {
        for (const [key, descriptor] of Object.entries(descriptors)) {
          stored[key] ??= descriptor.default;
        }
        return {
          get: async () => ({ ...stored }),
          onChange: fn => registrations.settings.push(fn),
        };
      },
    },
    log: Object.fromEntries(["info", "warn"].map(level => [level, message => registrations.logs.push({ level, message })])),
    cli: { register: command => { registrations.cli = command; } },
    onDispose: fn => registrations.dispose.push(fn),
  };
  return {
    bb, values, defaults, coordinator, registrations,
    coordinatorFactory: () => ({ coordinator, clearIfUnused() {} }),
    update(next) {
      const previous = { ...stored };
      Object.assign(stored, next);
      for (const fn of registrations.settings) fn({ ...stored }, previous);
    },
    cli(argv, ctx) { return registrations.cli.run(argv, ctx); },
    dispose() { for (const fn of [...registrations.dispose].reverse()) fn(); },
  };
}

test("factory registers persistent settings and applies updates immediately", async () => {
  const f = fixture();
  await createPlugin({ coordinatorFactory: f.coordinatorFactory })(f.bb);
  try {
    assert.equal(f.values.attemptTimeoutMs, 3000);
    assert.equal(f.values.dnsOrder, "ipv4first");
    const result = await f.cli(["status", "--json"]);
    assert.equal(result.exitCode, 0);
    let status = JSON.parse(result.stdout);
    assert.equal(status.config.mode, "balanced");
    assert.equal(status.matchesPolicy, true);
    f.update({ mode: "ipv4-first" });
    assert.equal(f.values.autoSelectFamily, false);
    assert.equal(f.values.attemptTimeoutMs, 250);
    f.update({ mode: "system" });
    assert.deepEqual(f.values, f.defaults);
    f.update({ mode: "balanced", attemptTimeoutMs: "5000" });
    assert.equal(f.values.attemptTimeoutMs, 5000);
    status = JSON.parse((await f.cli(["status", "--json"])).stdout);
    assert.equal(status.config.attemptTimeoutMs, "5000");
    f.update({ mode: "unexpected" });
    const invalid = await f.cli(["status", "--json"]);
    assert.equal(invalid.exitCode, 1);
    assert.equal(JSON.parse(invalid.stdout).config.mode, "balanced");
    assert.equal(f.values.attemptTimeoutMs, 5000);
  } finally { f.dispose(); }
  assert.deepEqual(f.values, f.defaults);
});

test("factory handles saved settings on startup", async () => {
  const f = fixture({ mode: "ipv4-first", attemptTimeoutMs: "8000" });
  await createPlugin({ coordinatorFactory: f.coordinatorFactory })(f.bb);
  try {
    assert.equal(f.values.autoSelectFamily, false);
    assert.equal(f.values.attemptTimeoutMs, 250);
    assert.match((await f.cli(["status"])).stdout, /Mode: ipv4-first/);
    assert.equal((await f.cli(["doctor", "--bad"])).exitCode, 2);
    assert.equal((await f.cli(["unknown"])).exitCode, 2);
    assert.equal((await f.cli(["help"])).exitCode, 0);
  } finally { f.dispose(); }
});

test("CLI doctor rejects concurrent runs, aborts on disposal, and supports JSON", async () => {
  const f = fixture();
  let finish, signal;
  await createPlugin({
    coordinatorFactory: f.coordinatorFactory,
    diagnose: options => {
      signal = options.signal;
      return new Promise(resolve => { finish = resolve; });
    },
  })(f.bb);
  const pending = f.cli(["doctor", "--json"]);
  assert.equal((await f.cli(["doctor"])).exitCode, 1);
  f.dispose();
  assert.equal(signal.aborted, true);
  finish({ fetchReachable: false, results: [], note: "test" });
  const result = await pending;
  assert.equal(result.exitCode, 1);
  assert.equal(JSON.parse(result.stdout).fetchReachable, false);
  assert.deepEqual(f.values, f.defaults);
});

test("complete factory reload uses a process-wide lease and restores original state", async () => {
  const before = nodeRuntime.read();
  const oldHost = fixture();
  const newHost = fixture({ mode: "ipv4-first" });
  const plugin = createPlugin();
  try {
    await plugin(oldHost.bb);
    assert.equal(nodeRuntime.read().attemptTimeoutMs, 3000);
    await plugin(newHost.bb);
    oldHost.dispose();
    assert.equal(nodeRuntime.read().autoSelectFamily, false);
  } finally {
    newHost.dispose();
    oldHost.dispose();
  }
  assert.deepEqual(nodeRuntime.read(), before);
});
