import dns from "node:dns";
import net from "node:net";

export const MODES = Object.freeze(["balanced", "ipv4-first", "system"]);
export const TIMEOUTS = Object.freeze(["1000", "2000", "3000", "5000", "8000"]);
export const DEFAULT_CONFIG = Object.freeze({ mode: "balanced", attemptTimeoutMs: "3000" });

export function parseConfig(input) {
  const { mode, attemptTimeoutMs } = input ?? {};
  if (!MODES.includes(mode)) throw new Error("Invalid network mode");
  if (!TIMEOUTS.includes(attemptTimeoutMs)) throw new Error("Invalid connection attempt interval");
  return { mode, attemptTimeoutMs };
}

export function overridesFor(config) {
  const { mode, attemptTimeoutMs } = parseConfig(config);
  if (mode === "system") return {};
  if (mode === "ipv4-first") {
    // This is a preference, not a hard IPv4-only filter for IPv6-only domains.
    return { dnsOrder: "ipv4first", autoSelectFamily: false };
  }
  return {
    dnsOrder: "ipv4first",
    autoSelectFamily: true,
    attemptTimeoutMs: Number(attemptTimeoutMs),
  };
}

export const KEYS = Object.freeze(["dnsOrder", "autoSelectFamily", "attemptTimeoutMs"]);

export const nodeRuntime = {
  read() {
    return {
      dnsOrder: dns.getDefaultResultOrder(),
      autoSelectFamily: net.getDefaultAutoSelectFamily(),
      attemptTimeoutMs: net.getDefaultAutoSelectFamilyAttemptTimeout(),
    };
  },
  write(key, value) {
    switch (key) {
      case "dnsOrder": dns.setDefaultResultOrder(value); break;
      case "autoSelectFamily": net.setDefaultAutoSelectFamily(value); break;
      case "attemptTimeoutMs": net.setDefaultAutoSelectFamilyAttemptTimeout(value); break;
      default: throw new Error("Unknown network parameter");
    }
  },
};

/**
 * One process-local coordinator shared by plugin generations. bb activates a
 * reload candidate before disposing its predecessor. Leases prevent the old
 * generation from reverting a newly applied configuration, and a failed
 * candidate restores the previous one. No bb API object lives in this state.
 */
export function createCoordinator(runtime = nodeRuntime) {
  let leases = [];
  let baseline = runtime.read();
  let owned = {};
  let lastApplied = {};

  function reconcile() {
    const desired = leases.length ? overridesFor(leases.at(-1).config) : {};
    const before = runtime.read();
    const nextBaseline = { ...baseline };
    const nextOwned = {};
    const nextApplied = {};
    const changes = [];

    for (const key of KEYS) {
      // If another component changed a parameter, don't restore stale values
      // over that component's change when disabling this plugin.
      const stillOwned = owned[key] === true && before[key] === lastApplied[key];
      if (!stillOwned) nextBaseline[key] = before[key];
      if (Object.hasOwn(desired, key)) {
        const value = desired[key];
        if (stillOwned || before[key] !== value) {
          nextOwned[key] = true;
          nextApplied[key] = value;
        }
        if (before[key] !== value) changes.push([key, value]);
      } else if (stillOwned && before[key] !== nextBaseline[key]) {
        changes.push([key, nextBaseline[key]]);
      }
    }

    const done = [];
    try {
      for (const [key, value] of changes) {
        runtime.write(key, value);
        done.push(key);
      }
    } catch (error) {
      // Best-effort rollback if an unexpected runtime setter fails.
      for (const key of done.reverse()) {
        try { runtime.write(key, before[key]); } catch { /* restart may be needed */ }
      }
      throw error;
    }
    baseline = nextBaseline;
    owned = nextOwned;
    lastApplied = nextApplied;
  }

  return {
    acquire(config) {
      const entry = { config: parseConfig(config) };
      leases.push(entry);
      try { reconcile(); } catch (error) { leases.pop(); throw error; }
      let released = false;
      return {
        update(next) {
          if (released) throw new Error("Network policy generation is inactive");
          const previous = entry.config;
          entry.config = parseConfig(next);
          if (leases.at(-1) === entry) {
            try { reconcile(); } catch (error) { entry.config = previous; throw error; }
          }
        },
        release() {
          if (released) return;
          const index = leases.indexOf(entry);
          if (index < 0) { released = true; return; }
          const wasTop = index === leases.length - 1;
          leases.splice(index, 1);
          if (wasTop) {
            try { reconcile(); } catch (error) { leases.splice(index, 0, entry); throw error; }
          }
          released = true;
        },
      };
    },
    read() { return runtime.read(); },
    get size() { return leases.length; },
  };
}

export function matches(runtime, config) {
  const expected = overridesFor(config);
  return Object.entries(expected).every(([key, value]) => runtime[key] === value);
}
