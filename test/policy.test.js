import test from "node:test";
import assert from "node:assert/strict";
import { createCoordinator, DEFAULT_CONFIG, nodeRuntime, parseConfig, overridesFor, matches } from "../src/policy.js";

const INITIAL = { dnsOrder: "verbatim", autoSelectFamily: true, attemptTimeoutMs: 250 };
const balanced = (attemptTimeoutMs = "3000") => ({ mode: "balanced", attemptTimeoutMs });
const ipv4 = { mode: "ipv4-first", attemptTimeoutMs: "3000" };
const system = { mode: "system", attemptTimeoutMs: "3000" };

function setup(initial = INITIAL) {
  const values = { ...initial };
  const writes = [];
  const runtime = {
    read: () => ({ ...values }),
    write(key, value) { writes.push([key, value]); values[key] = value; },
  };
  return { runtime, writes, values, coordinator: createCoordinator(runtime) };
}

test("validates settings and calculates mode overrides", () => {
  assert.deepEqual(parseConfig(DEFAULT_CONFIG), balanced());
  assert.deepEqual(overridesFor(balanced()), { dnsOrder: "ipv4first", autoSelectFamily: true, attemptTimeoutMs: 3000 });
  assert.deepEqual(overridesFor(ipv4), { dnsOrder: "ipv4first", autoSelectFamily: false });
  assert.deepEqual(overridesFor(system), {});
  assert.throws(() => parseConfig({ mode: "bad", attemptTimeoutMs: "3000" }));
  assert.throws(() => parseConfig({ mode: "balanced", attemptTimeoutMs: "99999999" }));
  assert.throws(() => parseConfig({ mode: "balanced", attemptTimeoutMs: 3000 }));
});

test("balanced policy applies and restores only changed defaults on release", () => {
  const { coordinator, values, writes } = setup();
  const lease = coordinator.acquire(balanced());
  assert.equal(coordinator.size, 1);
  assert.deepEqual(values, { dnsOrder: "ipv4first", autoSelectFamily: true, attemptTimeoutMs: 3000 });
  assert.equal(matches(coordinator.read(), balanced()), true);
  assert.equal(writes.some(([key]) => key === "autoSelectFamily"), false);
  lease.release();
  lease.release();
  assert.deepEqual(values, INITIAL);
  assert.equal(coordinator.size, 0);
});

test("ipv4-first disables auto-selection, retaining the original timeout", () => {
  const { coordinator, values } = setup();
  const lease = coordinator.acquire(balanced());
  lease.update(ipv4);
  assert.deepEqual(values, { dnsOrder: "ipv4first", autoSelectFamily: false, attemptTimeoutMs: 250 });
  lease.update(system);
  assert.deepEqual(values, INITIAL);
  lease.update(balanced("5000"));
  assert.equal(values.attemptTimeoutMs, 5000);
  lease.release();
  assert.deepEqual(values, INITIAL);
});

test("successful candidate reload: disposing old generation keeps new settings", () => {
  const { coordinator, values } = setup();
  const first = coordinator.acquire(balanced());
  const second = coordinator.acquire(balanced("8000"));
  first.release();
  assert.equal(values.attemptTimeoutMs, 8000);
  second.release();
  assert.deepEqual(values, INITIAL);
});

test("failed candidate: releasing newer lease restores predecessor", () => {
  const { coordinator, values } = setup();
  const first = coordinator.acquire(balanced());
  const second = coordinator.acquire(ipv4);
  assert.equal(values.autoSelectFamily, false);
  second.release();
  assert.deepEqual(values, { dnsOrder: "ipv4first", autoSelectFamily: true, attemptTimeoutMs: 3000 });
  first.release();
  assert.deepEqual(values, INITIAL);
});

test("a candidate in system mode restores predecessor if rolled back", () => {
  const { coordinator, values } = setup();
  const first = coordinator.acquire(balanced());
  const second = coordinator.acquire(system);
  assert.deepEqual(values, INITIAL);
  second.release();
  assert.equal(values.attemptTimeoutMs, 3000);
  first.release();
  assert.deepEqual(values, INITIAL);
});

test("changes made by another component are preserved at release", () => {
  const { coordinator, values } = setup();
  const lease = coordinator.acquire(balanced());
  values.attemptTimeoutMs = 7000;
  assert.equal(matches(coordinator.read(), balanced()), false);
  lease.release();
  assert.equal(values.attemptTimeoutMs, 7000);
  assert.equal(values.dnsOrder, INITIAL.dnsOrder);
});

test("previously unowned settings become the restore baseline", () => {
  const { coordinator, values } = setup();
  const lease = coordinator.acquire(system);
  values.dnsOrder = "ipv6first";
  lease.update(ipv4);
  assert.equal(values.dnsOrder, "ipv4first");
  lease.release();
  assert.equal(values.dnsOrder, "ipv6first");
});

test("a pre-existing custom server policy is restored, not hard-coded defaults", () => {
  const initial = { dnsOrder: "ipv4first", autoSelectFamily: false, attemptTimeoutMs: 750 };
  const { coordinator, values } = setup(initial);
  const lease = coordinator.acquire(balanced());
  lease.release();
  assert.deepEqual(values, initial);
});

test("candidate setter failure rolls back partial changes", () => {
  const values = { ...INITIAL };
  const runtime = {
    read: () => ({ ...values }),
    write(key, value) {
      if (key === "attemptTimeoutMs" && value === 3000) throw new Error("emulated failure");
      values[key] = value;
    },
  };
  const coordinator = createCoordinator(runtime);
  assert.throws(() => coordinator.acquire(balanced()), /emulated failure/);
  assert.deepEqual(values, INITIAL);
  assert.equal(coordinator.size, 0);
});

test("invalid update retains the previous active configuration", () => {
  const { coordinator, values } = setup();
  const lease = coordinator.acquire(balanced());
  assert.throws(() => lease.update({ mode: "invalid", attemptTimeoutMs: "3000" }));
  assert.equal(values.attemptTimeoutMs, 3000);
  lease.release();
  assert.deepEqual(values, INITIAL);
});

test("actual Node.js runtime supports applying both modes and rollback", () => {
  const before = nodeRuntime.read();
  const coordinator = createCoordinator();
  const lease = coordinator.acquire(balanced());
  try {
    assert.equal(nodeRuntime.read().attemptTimeoutMs, 3000);
    assert.equal(nodeRuntime.read().dnsOrder, "ipv4first");
    lease.update(ipv4);
    assert.equal(nodeRuntime.read().autoSelectFamily, false);
  } finally {
    lease.release();
  }
  assert.deepEqual(nodeRuntime.read(), before);
});
