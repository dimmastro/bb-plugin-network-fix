---
name: network-fix
description: Inspect Network Fix settings and diagnose connectivity from the bb server when the user asks about network timeouts, IPv4/IPv6 or Account Pooler 502 errors.
---

# Network Fix

Run `bb network-fix status --json` for read-only evidence about currently
applied Node.js defaults. When asked to diagnose connectivity, run
`bb network-fix doctor --json`; it performs fixed unauthenticated HEAD probes
and can take up to approximately 12 seconds. A successful HTTP status is not
proof of model access or account authorization.

The user can select `balanced`, `ipv4-first`, or `system` using
`bb plugin config network-fix set mode MODE`. Balanced attempt intervals are
1000, 2000, 3000, 5000, or 8000 ms via the `attemptTimeoutMs` setting.
Do not change the policy unless requested. New Node.js connections in the
bb server may be affected; existing sockets may need a full app restart.
Avoid changing system IPv6 settings or accessing account tokens.
