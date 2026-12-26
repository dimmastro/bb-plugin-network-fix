Network Fix changes the default address-selection behavior inside bb's server process, helping on networks where Node.js requests time out while IPv4 connections work.

## Configuration

- Balanced mode prefers IPv4 DNS results and gives address attempts a configurable interval (3000 ms by default).
- IPv4 first mode prefers IPv4 DNS results and disables automatic address-family selection.
- System defaults mode restores previous settings.

Settings live in bb's Installed plugins page and persist across restarts. No operating system changes, administrator privileges, or AppImage modifications are required.

## Diagnostics

Use `bb network-fix status` to inspect live defaults and `bb network-fix doctor` to run anonymous connectivity checks to ChatGPT and OpenAI Auth. No account credentials are read or transmitted. A returned HTTP status indicates reachability, not authorization.

## Compatibility

Experimental, intended for bb 0.52.x. The settings affect new Node.js connections within the bb server that use runtime defaults; already-open connections and clients with explicit settings may be unaffected. Restart bb after changing modes when troubleshooting. The plugin cannot repair every network or provider incident.
