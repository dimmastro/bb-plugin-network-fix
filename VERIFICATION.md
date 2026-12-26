# Verification — 0.1.0

Verified on Linux with Node.js 24.24.0 and the official npm package
`bb-app@0.52.0` (plugin SDK 0.6.255).

- All 19 offline tests passed: mode validation, applied and restored defaults,
  settings updates, replacement/failed-candidate reloads, preserving third-party
  changes, actual Node.js setters, diagnostic result/error handling and CLI
  cancellation/concurrency.
- Official `bb plugin build .` completed. The generated server metadata has
  `pluginId: network-fix`, `pluginVersion: 0.1.0`, SDK 0.6.255, and bb 0.52.0.
- Started an isolated real bb server 0.52.0, installed the plugin from its local
  path, and confirmed it reported `running`.
- Real CLI settings/status checks returned:

| Mode | DNS order | Auto-select family | Attempt interval |
| --- | --- | --- | --- |
| Balanced | ipv4first | true | 3000 ms |
| IPv4 first | ipv4first | false | 250 ms |
| System defaults | verbatim | true | 250 ms |

- Disabled and re-enabled the real plugin; saved System defaults mode persisted.

Outstanding acceptance test: install on the affected Linux AppImage, restore
IPv6 and confirm a series of authenticated Account Pooler conversations and
account sign-in attempts. A headless server test verifies the plugin API and
Node settings, not the affected machine's network or Electron process.
Diagnostic HTTP calls were simulated in offline tests rather than evaluated
against the user's real network. Publication has not been performed.
