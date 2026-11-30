# Strike 18 — Teams end-to-end under RFC-0044 (handover)

**Status: code change landed on branch; live fresh-VPS round-trip still pending.**
Branch `claude/strike18-teams-e2e-*` off `claude/strike17-rehome` (`a1d5638456`), which already
carries the Stage-2 `TeamsChannelDriver`. Add-only; no `oae`/`main` commits; no manidae-cloud pin
changes; no VPS deploy (testing is coordinated with the user on a fresh manidae deploy from preprod).

This continues the 2026-11-28 live test that peeled four layers (see memory
`oae-teams-rehome-status`). Layer 1 (EnvoyPatchPolicy) was already fixed in manidae `dev`
(`3d2b85b1`). This strike resolves **Layer 2** in code and resolves **Layers 3–4** by analysis +
documentation; the remaining work is a live round-trip and one OpenClaw-Dedicated install decision.

## TL;DR per layer

| #   | Layer                                         | Finding                                                                                                                                                                          | This strike                                                                                         |
| --- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | EnvoyPatchPolicy                              | channel egress listeners need `enableEnvoyPatchPolicy: true`                                                                                                                     | ✅ already fixed in manidae `dev` (`3d2b85b1`)                                                      |
| 2   | msteams plugin ignores `HTTPS_PROXY`          | the OpenClaw gateway's Node runtime doesn't honor the channel-egress proxy, so the Bot Framework JWT fetch + replies go direct and the per-Agent egress NetworkPolicy drops them | ✅ **fixed**: `NODE_USE_ENV_PROXY=1` in the OAE runtime image                                       |
| 3   | Codex reply `message_tool_only` not delivered | the external-harness model produced a reply but didn't call the configured delivery tool → kept private                                                                          | 🔎 scoped to Dedicated **external-harness** gateways; needs OpenClaw source / live test (see below) |
| 4   | per-harness matrix                            | channels need Dedicated; only the OpenClaw-gateway-on-Dedicated path hits Layers 2–3                                                                                             | ✅ matrix worked out; see table                                                                     |

## Layer 2 — the fix (committed)

**File:** `deploy/oae/runtime-claude/Dockerfile` — added `ENV NODE_USE_ENV_PROXY=1`.

Why this, here:

- RFC-0044 Compute sets `HTTPS_PROXY` on a **Dedicated channel Gateway** to its per-Agent Envoy
  CONNECT listener (`apps/controller/src/drivers/compute/kubernetes/index.ts`, the `enabledChannels`
  block — role-gated to the gateway; the Harness/agent Pod never gets `HTTPS_PROXY`).
- The bundled `@openclaw/msteams` plugin runs **inside that gateway's Node process**. Its Bot
  Framework client (OpenID/JWKS fetch from `login.botframework.com`, and outbound replies to the
  `serviceUrl` under `smba.trafficmanager.net`) ignored `HTTPS_PROXY` and connected directly →
  `connect ECONNREFUSED 20.105.232.11:443`, dropped by the per-Agent egress NetworkPolicy. The
  destinations ARE allowlisted by `TeamsChannelDriver.enableRouting()`; the gap was proxy-awareness,
  not the allowlist (the torn-down VPS proved it with a temporary allow-`:443` NetworkPolicy).
- Node's built-in `http`/`https` **and** `fetch`/undici ignore proxy env vars unless told to.
  `NODE_USE_ENV_PROXY=1` (Node ≥24; the runtime pins **24.22.1**) makes all of them honor
  `HTTPS_PROXY`/`NO_PROXY` natively — covering both the JWT key-fetch and the outbound replies, and
  whatever HTTP client the plugin/botframework-connector uses underneath.
- **Scope/safety:** it is a no-op wherever `HTTPS_PROXY` is unset, so it is inert in the Harness/agent
  Pod and active only in the channel Gateway. It mirrors the exact env-driven routing upstream's
  Harness-sandbox preload already carries (`deploy/runtime/strands-box/proxy-preload.mjs`'s `routing`
  object includes `NODE_USE_ENV_PROXY`). OAE-owned, add-only; **no upstream launch code touched**.

**Design fork (flagged for the user):** the proxy fix could instead be an `--import` preload
(global-agent / undici `EnvHttpProxyAgent`) wired through the gateway's `NODE_OPTIONS`. That is
heavier and more divergent, and upstream's own preload file ships only in the _separate_ strands-box
image (`/opt/oce/strands-box/…`), not in the gateway runtime, so it isn't `--import`-able here
without copying code. `NODE_USE_ENV_PROXY=1` is the minimal, non-diverging choice and is the one in
the branch. **If the live test shows a specific client bypasses it** (e.g. a library that builds its
own `https.Agent` and ignores env), the fallback is to add an OAE preload module to
`deploy/oae/runtime-claude/` and import it via the gateway's `NODE_OPTIONS` — documented here as the
plan B, not implemented.

`NO_PROXY` watch-item: the gateway's internal traffic is `ws://…svc` (plain HTTP, and `HTTP_PROXY`
is not set), so internal calls are unaffected. If a live test reveals the gateway making **internal
HTTPS** calls that wrongly route through the channel proxy, add the cluster-internal CIDRs/`.svc` to
`NO_PROXY` in Compute (upstream file) — not expected, but worth checking in the logs.

## Layer 3 — channel reply delivery (`message_tool_only`)

**Not statically resolvable from this checkout** — the `message_tool_only` /
`source-reply/private-final … not delivered` behavior lives in the **OpenClaw runtime** (built from
pinned source `deploy/runtime/openclaw-source.json`, not vendored here), plus OpenClaw channel config.

What is known / reasoned:

- It was observed on a **Codex** (gpt-6-luna) Dedicated agent: the model produced a 158-char reply
  but did not call the configured delivery/message tool, so OpenClaw kept it private, then logged
  "Plugin msteams consumer is closed".
- This is a property of **Dedicated external-harness** gateways (Codex, and potentially Claude
  Code), where the model's final text is only delivered to the channel if it calls the message tool.
  **Embedded OpenClaw** delivers channel replies natively (no message tool), and **Hermes** delivers
  through its own Teams plugin — so the required OpenClaw and Hermes paths do **not** depend on this.
- The open question is **Claude Code** on Dedicated: does the Claude Code harness reliably call
  OpenClaw's message/delivery tool for a channel turn? That needs either the OpenClaw source for the
  Dedicated channel-reply path or the live test.

**Live-test instrumentation (do this on the VPS):** on a Teams-enabled Dedicated Claude-Code agent,
after a signed Web Chat / Teams message, capture the gateway logs and look for the delivery decision:

```bash
$K -n <oce-ns> logs <gateway-pod> -c gateway | grep -Ei "source-reply|message_tool|consumer is closed|deliver"
```

- If Claude Code delivers (reply appears) → Layer 3 is Codex-specific; note it and move on.
- If it does NOT deliver → the fix is OpenClaw channel-reply config (the reply-mode / message-tool
  policy for the Dedicated harness), set via the Agent Configuration's `channels.msteams` / native
  reply defaults (cf. `channels.slack.replyToModeByChatType`, `docs/reference/configuration/secrets.md`).
  Decide with the user whether OAE should default that policy for Teams on external harnesses.

## Layer 4 — per-harness Teams matrix

Channels require **Dedicated** execution _except_ where OAE grants a direct-egress exemption.

| Harness                                    | Teams execution        | Egress path                                                                                            | Hits Layer 2/3?                      | Status                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OpenClaw (Embedded)**                    | Embedded               | Direct public egress (`EMBEDDED_DIRECT_CHANNELS=["msteams"]`; no channel proxy)                        | No                                   | **Works** (pre-sync verified end-to-end). Re-verify on the new OpenClaw base: unsigned `POST /api/messages`→401, then a signed Web Chat round-trip. This is OAE's supported OpenClaw+Teams path.                                                                                                                                                                                                        |
| **OpenClaw (Dedicated)**                   | Dedicated              | RFC-0044 Envoy proxy                                                                                   | Yes (Layer 2 fixed; Layer 3 applies) | **Needs an OpenShell Sandbox Driver** selected in the OCE install profile — the manidae `openclaw` profile-input has **no `sandbox` block** (`backend/app/core/deployment/oce.py`), so OpenClaw is Embedded-only today. Not deployable on the current package without adding the sandbox driver + its OpenShell backing infra. **Documented requirement; recommend using Embedded for OpenClaw+Teams.** |
| **Claude (Claude Code)**                   | Dedicated              | RFC-0044 Envoy proxy; gateway = OAE runtime image                                                      | Yes → **Layer 2 fix applies**        | Should work once the image carries `NODE_USE_ENV_PROXY=1`. Verify round-trip + Layer-3 delivery (above).                                                                                                                                                                                                                                                                                                |
| **Codex** (not required; the test vehicle) | Dedicated (always)     | RFC-0044 Envoy proxy                                                                                   | Yes                                  | Primary Layer-2 proof. Layer-3 delivery was the blocker seen; recheck after the image fix.                                                                                                                                                                                                                                                                                                              |
| **Hermes**                                 | Dedicated (Hermes Pod) | **Direct public HTTPS** (`hermes.ts` NetworkPolicy: `0.0.0.0/0:443`, port 3978 inbound) — NOT RFC-0044 | No                                   | **Works** (verified 2026-11-07, pre-sync). No proxy-awareness issue (Python SDK, direct egress). Re-verify on the new base. Note: Hermes replies only through the Teams connector, so Web Chat can't show its reply — prove with a Teams client.                                                                                                                                                        |
| **Claude Gateway**                         | —                      | Outbound only (Claude Code/Desktop → Anthropic's gateway, PII masking)                                 | N/A                                  | **Teams N/A by design** — it is not an inbound messaging agent and exposes no `/api/messages`. Documented, not forced.                                                                                                                                                                                                                                                                                  |

**Net:** the `NODE_USE_ENV_PROXY=1` fix unblocks Teams for **Dedicated Claude Code** (and Codex).
OpenClaw+Teams ships on **Embedded** (no proxy); Hermes+Teams is **direct egress** (no proxy);
Claude Gateway is **N/A**. So the required matrix is covered pending the live round-trip, with the
single caveat that OpenClaw-_Dedicated_+Teams needs a sandbox-driver install (recommend Embedded).

## Turnkey live-validation steps (when a fresh VPS is up)

Prereqs: fresh manidae VPS from preprod `manidae.mcpgateway.online`; the OAE **runtime** image
rebuilt from this branch (so it carries `NODE_USE_ENV_PROXY=1`) and pinned in manidae `dev`; manidae
`dev` already has the Layer-1 EnvoyPatchPolicy fix (`3d2b85b1`); an Azure Bot (single-tenant) with
App ID / Tenant ID / client secret; an OpenAI key (for the Codex/Claude dedicated path).

1. **Image check** — confirm the gateway runtime has the env:
   ```bash
   $K -n <oce-ns> exec <gateway-pod> -c gateway -- printenv NODE_USE_ENV_PROXY   # -> 1
   $K -n <oce-ns> exec <gateway-pod> -c gateway -- printenv HTTPS_PROXY           # -> http://…channel-egress…:100NN
   ```
2. **Embedded OpenClaw + Teams** (supported OpenClaw path): enable Teams (console or the `occ`
   fallback in `teams.md`), deploy, then unsigned `POST /api/messages`→401, then **Test in Web Chat**
   → expect a model reply. (No proxy involved.)
3. **Dedicated Claude Code + Teams** (the Layer-2 proof): enable Teams on a Claude-Code agent,
   deploy, Web Chat message. Expect the JWT validate to succeed **through the proxy** (no
   `ECONNREFUSED`) and a reply. If no reply, run the Layer-3 log grep above and decide delivery
   config with the user.
4. **Hermes + Teams**: enable Teams on a Hermes agent, deploy, unsigned→401, then prove a reply with
   a **Teams client** (Web Chat can't render Hermes replies — connector-only).
5. **Negative/isolation** (RFC-0044 AC-2): confirm an agent without Teams has no `/api/messages`
   route and no channel listener; confirm the Teams agent reaches only its allowlisted Microsoft
   hosts through the proxy and nothing else.

## Files changed in this strike

- `deploy/oae/runtime-claude/Dockerfile` — `ENV NODE_USE_ENV_PROXY=1` (Layer 2).
- `docs/oae/teams.md` — refreshed the stale **Dedicated Agents** section (it described the deleted
  `slack-proxy.mjs` / `managedSlackProxy`) to the RFC-0044 channel-egress path + this fix.
- `docs/oae/teams-rehome-strike18.md` — this handover.
- `docs/oae/strikes.md` — Strike 18 entry.

## What still needs the user / a live VPS

- **Confirm the Layer-2 mechanism** (`NODE_USE_ENV_PROXY=1`) vs. the `--import` preload fallback.
- **Layer 3 delivery** on Dedicated Claude Code — needs the live grep (or OpenClaw source) to decide
  whether an OAE reply-mode default is required.
- **OpenClaw-Dedicated** decision: ship OpenClaw+Teams as Embedded (recommended), or invest in a
  sandbox-driver (OpenShell) install for Dedicated OpenClaw.
- The image rebuild + re-pin and the fresh-VPS round-trip (coordinated with the user).
