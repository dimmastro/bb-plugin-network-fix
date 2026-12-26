import process from "node:process";
import { createCoordinator, DEFAULT_CONFIG, MODES, TIMEOUTS, parseConfig, matches, overridesFor } from "./policy.js";
import { formatDiagnostics, runDiagnostics } from "./diagnostics.js";

const STATE_KEY = Symbol.for("bb-plugin-network-fix/coordinator/v1");

function processCoordinator() {
  if (!process[STATE_KEY]) {
    Object.defineProperty(process, STATE_KEY, { configurable: true, value: createCoordinator() });
  }
  const coordinator = process[STATE_KEY];
  return {
    coordinator,
    clearIfUnused() {
      if (coordinator.size === 0 && process[STATE_KEY] === coordinator) delete process[STATE_KEY];
    },
  };
}

const HELP = `bb network-fix — Configure and diagnose bb's Node.js network defaults

Commands:
  bb network-fix status [--json]  Show saved mode, live settings and runtime
  bb network-fix doctor [--json]  Test ChatGPT and Auth from the bb server
  bb network-fix help             Show this help

Settings: Settings → Installed plugins → Network Fix
  bb plugin config network-fix set mode balanced
  bb plugin config network-fix set mode ipv4-first
  bb plugin config network-fix set mode system
  bb plugin config network-fix set attemptTimeoutMs 3000
`;

function statusText(status) {
  return [
    "Network Fix",
    `Mode: ${status.config.mode}`,
    `Configured attempt interval: ${status.config.attemptTimeoutMs} ms`,
    `Effective DNS order: ${status.live.dnsOrder}`,
    `Effective family auto-selection: ${status.live.autoSelectFamily}`,
    `Effective attempt interval: ${status.live.attemptTimeoutMs} ms`,
    `Policy matches live defaults: ${status.matchesPolicy}`,
    `Node.js: ${status.nodeVersion} (${status.platform}, server PID ${status.pid})`,
    `Proxy environment present: ${status.proxyEnvironmentPresent}`,
    "The settings apply to new connections in this bb server process only.",
    ...(status.lastApplyError ? ["Last settings error: " + status.lastApplyError] : []),
  ].join("\n");
}

export function createPlugin({ coordinatorFactory = processCoordinator, diagnose = runDiagnostics } = {}) {
  return async function plugin(bb) {
    const settings = bb.settings.define({
      mode: {
        type: "select",
        label: "Network mode",
        options: [...MODES],
        experimental_optionLabels: {
          balanced: "Balanced — IPv4 preferred, longer connection interval",
          "ipv4-first": "IPv4 first — disable family auto-selection",
          system: "System defaults — restore previous bb settings",
        },
        default: DEFAULT_CONFIG.mode,
      },
      attemptTimeoutMs: {
        type: "select",
        label: "Balanced mode: time per address attempt",
        options: [...TIMEOUTS],
        experimental_optionLabels: Object.fromEntries(TIMEOUTS.map(ms => [ms, ms + " ms"])),
        default: DEFAULT_CONFIG.attemptTimeoutMs,
      },
    });

    let config = parseConfig(await settings.get());
    let lastApplyError = null;
    const { coordinator, clearIfUnused } = coordinatorFactory();
    let lease;
    let disposed = false;
    let diagnosing = false;
    const shutdown = new AbortController();

    // Register before changing defaults to cover failed activation candidates.
    bb.onDispose(() => {
      disposed = true;
      shutdown.abort();
      try {
        lease?.release();
        clearIfUnused();
      } catch {
        bb.log.warn("Network Fix could not restore connection defaults; restart bb.");
      }
    });

    function apply(next) {
      if (disposed) return;
      try {
        const parsed = parseConfig(next);
        if (lease) lease.update(parsed);
        else lease = coordinator.acquire(parsed);
        config = parsed;
        lastApplyError = null;
        bb.log.info("Network Fix applied: " + config.mode + ", effective defaults " + JSON.stringify(coordinator.read()));
      } catch (error) {
        lastApplyError = "Could not apply network policy; check the selected settings and restart bb if necessary.";
        bb.log.warn("Network Fix could not apply the selected policy.");
        if (!lease) throw error;
      }
    }

    apply(config);
    settings.onChange(next => apply(next));

    function getStatus() {
      const live = coordinator.read();
      return {
        config: { ...config },
        requestedOverrides: overridesFor(config),
        live,
        matchesPolicy: matches(live, config) && !lastApplyError,
        lastApplyError,
        nodeVersion: process.versions.node,
        platform: process.platform,
        pid: process.pid,
        proxyEnvironmentPresent: ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"].some(key => Boolean(process.env[key])),
      };
    }

    bb.cli.register({
      name: "network-fix",
      summary: "Apply and diagnose bb network connection settings",
      commands: [
        { name: "status", summary: "Show effective server settings", usage: "bb network-fix status [--json]" },
        { name: "doctor", summary: "Run unauthenticated connection diagnostics", usage: "bb network-fix doctor [--json]" },
        { name: "help", summary: "Show help", usage: "bb network-fix help" },
      ],
      async run(argv, ctx = {}) {
        const [command = "help", ...args] = argv;
        const json = args.includes("--json");
        if (command === "--help" || command === "-h" || command === "help" || args.includes("--help") || args.includes("-h")) {
          return { exitCode: 0, stdout: HELP };
        }
        if (args.length > 1 || args.some(arg => arg !== "--json")) {
          return { exitCode: 2, stderr: "Unknown argument.\n" + HELP };
        }
        if (command === "status") {
          const status = getStatus();
          return { exitCode: status.matchesPolicy ? 0 : 1, stdout: json ? JSON.stringify(status, null, 2) : statusText(status) };
        }
        if (command === "doctor") {
          if (disposed || diagnosing) return { exitCode: 1, stderr: "Diagnostics are already running or the plugin is shutting down." };
          diagnosing = true;
          try {
            const signal = ctx.signal ? AbortSignal.any([ctx.signal, shutdown.signal]) : shutdown.signal;
            const report = await diagnose({ signal });
            return {
              exitCode: report.fetchReachable ? 0 : 1,
              stdout: json ? JSON.stringify(report, null, 2) : formatDiagnostics(report),
            };
          } catch {
            return { exitCode: 1, stderr: "Diagnostics could not complete." };
          } finally {
            diagnosing = false;
          }
        }
        return { exitCode: 2, stderr: "Unknown command.\n" + HELP };
      },
    });
  };
}

export default createPlugin();
