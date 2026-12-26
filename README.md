# Network Fix for bb

**Experimental community plugin for bb desktop 0.52.x.** It changes the
connection defaults in the bb server's Node.js process to reduce
`UND_ERR_CONNECT_TIMEOUT` errors, including cases where the Account Pooler
reports `502 Bad Gateway: Account Pooler could not reach ChatGPT`.

[Инструкция на русском](README.ru.md) · [Changelog](CHANGELOG.md)

## Install

Start bb, then install directly from GitHub:

```bash
~/.bb/bin/bb plugin install git:https://github.com/dimmastro/bb-plugin-network-fix.git@v0.1.0
~/.bb/bin/bb plugin list
~/.bb/bin/bb network-fix status
```

If the CLI is on your PATH, use `bb` instead of `~/.bb/bin/bb`.
You can also install from the local checkout:

```bash
cd ~/Projects/bb-plugin-network-fix
~/.bb/bin/bb plugin build
~/.bb/bin/bb plugin install .
~/.bb/bin/bb plugin list
~/.bb/bin/bb network-fix status
```

The build may download bb's official plugin toolchain on first use. There are
no third-party runtime dependencies in Network Fix itself. Do not install an
unrelated system package named bb.

**The default mode is Balanced.** In the original test scenario, disabling
IPv6 in Linux fixed the timeout; with this plugin installed, first verify
that the live defaults report `ipv4first`, auto-selection `true`, and
`3000 ms`. Then restore IPv6 to its original OS setting if you disabled it
yourself. Fully exit and restart bb normally (without custom NODE_OPTIONS).
Send several messages through Account Pooler and try account sign-in if it
was affected. Do not remove working accounts to test the plugin.

## Settings

Open **Settings → Installed plugins → Network Fix**. bb renders and stores
the settings; no custom frontend bundle is required.

| Mode | Behavior |
| --- | --- |
| Balanced (default) | IPv4 DNS preference, family auto-selection enabled, 3000 ms per address attempt |
| IPv4 first | IPv4 DNS preference, family auto-selection disabled; retains the pre-plugin attempt timeout |
| System defaults | Releases the plugin's changes and restores previous defaults when still owned by the plugin |

Balanced mode has presets from 1000 to 8000 ms. This is an **interval for an
individual address attempt**, not a total HTTP request timeout.

If Balanced is still unreliable, try 5000 or 8000 ms, or switch to IPv4 first.
IPv4 first does not enforce an IPv4-only firewall: an IPv6-only hostname may
still use IPv6. The Linux IPv6 configuration is never modified.

The same controls are available through bb's CLI:

```bash
bb plugin config network-fix set mode balanced
bb plugin config network-fix set attemptTimeoutMs 5000
bb plugin config network-fix set mode ipv4-first
bb plugin config network-fix set mode system
```

Changes apply immediately to Node's defaults in the bb server. Existing
connections or dispatchers that captured their own settings may not change.
When testing from a new policy, finish any active turns and restart bb to
create fresh connections. Other plugins in the same server process can also
be affected by these defaults.

## Diagnose

```bash
bb network-fix status
bb network-fix status --json
bb network-fix doctor
bb network-fix doctor --json
bb plugin logs network-fix -n 30
```

Status reports the last applied config, current network defaults, whether they
match, the bb server Node version, PID and proxy-environment presence (not
values). Doctor runs six anonymous HEAD requests to the fixed ChatGPT Responses
and OpenAI Auth endpoints: Node fetch plus direct IPv4 and direct IPv6 probes.
It runs only on demand, uses a 12-second deadline per probe and does not send
account tokens or read account files. HTTP 401, 403 or 405 indicate an HTTP
connection was made, not that authentication/model access works. Direct probes
ignore HTTP proxy settings, and the ordinary fetch dispatcher is not necessarily
Account Pooler's dispatcher. A failed IPv6 probe can be expected if your
IPv6 route is broken; the important diagnostic is whether Node fetch succeeds.
A doctor exit code of 1 means the normal fetch failed on one or both endpoints.

## Disable / uninstall

First set mode to System defaults in bb's settings, or run:

```bash
bb plugin config network-fix set mode system
bb plugin disable network-fix
```

Alternatively remove it using Installed plugins, or:

```bash
bb plugin remove network-fix
```

The plugin restores only values it changed and that still match the last
values it applied. If another component changed a value, it is preserved.
Restart bb if you want all existing connections to use the restored policy.
Removing the plugin does not remove Account Pooler or its accounts.

## How it works / limitations

bb 0.52.0's Account Pooler creates an Undici EnvHttpProxyAgent with
`allowH2: false`, but does not explicitly set family selection or its
attempt interval in upstream-transport.ts. Network Fix uses public
`node:dns` and `node:net` getters/setters from the server entry rather
than Electron command-line flags. This avoids the packaged Electron
limitations of NODE_OPTIONS.

It does not change the operating system, routing, proxy settings, account
selection, authorization, rate limits, certificates, TLS verification or
other security controls. A process-wide lease coordinates candidate/old
plugin generations during hot reload. It only affects consumers that honor
Node's default settings, not ones that explicitly specify different values.
There is no guarantee it fixes every 502, actual server outage, general VPN
problem, or unreachable network. It has not yet undergone an end-to-end
Account Pooler test on the affected Linux AppImage; do that before publishing.

## Development and release

```bash
npm test            # offline tests using Node's built-in test runner (20.20+)
bb plugin build     # run with bb 0.52.x's CLI; verify generated bundle
bb plugin install . # local test, with bb running
```

The plugin has no npm runtime dependencies. The source uses an ES module
implementation behind a TypeScript entry and the bb 0.52.0 SDK's settings,
CLI and disposal contracts. The SDK does not need to be installed to run
the offline tests. The test workflow runs the same tests on supported Node
versions. See [VERIFICATION.md](VERIFICATION.md) for the successful official build
and isolated real-server installation tests. To publish to the community marketplace after local verification,
see [PUBLISH.md](PUBLISH.md).

References:
- bb 0.52.0 Account Pooler transport: https://github.com/get-bb/bb/blob/desktop-v0.52.0/plugins/account-pool/src/upstream-transport.ts
- bb 0.52.0 plugin settings and lifecycle: https://github.com/get-bb/bb/tree/desktop-v0.52.0/plugins/bb-guide/skills/bb-plugin-authoring
- Node.js net API: https://nodejs.org/api/net.html
- Node.js DNS API: https://nodejs.org/api/dns.html

MIT license. Not an official BB plugin.
