---
name: oae-stand-up-test-agents
description: Stand up the OAE agent harnesses (OpenClaw, Claude Code, OpenAI Codex, Hermes, Claude Gateway) on a running testbed via the occ CLI, wire Microsoft Teams where applicable, and validate delivery. Use after an install or oae-upgrade when you need working test agents of each harness — e.g. to verify an upstream sync or a Teams change. Covers the clone-a-Configuration recipe, the Codex/Teams prerequisites, the known gotchas (occ rebind is NOT_IMPLEMENTED, EnvoyPatchPolicy, multi-arch images), and how to confirm each Teams round-trip.
---

# Stand up OAE test agents

Create one Agent per harness on a running OAE testbed and (where applicable) wire Microsoft Teams,
the way we did on the Oracle testbed. Everything is done with the `occ` CLI as the installation
admin — no browser console needed.

## Prerequisites

- A healthy OAE control plane (via the install or `oae-upgrade`). Confirm: `oae-upgrade status` shows
  the expected ref/images and `kubectl -n openclaw-system get deploy` are Ready.
- `occ` CLI: `/opt/oce/src/bin/occ`. It defaults to `--url http://127.0.0.1:18480` and
  `--service-key-file /opt/oce/prod/secure/initial-admin-service-key.json` (admin). `--namespace`
  needs the **ID** (`ns_…`), not the name — get it from `occ namespace list`.
- Credentials as static **Credential Sources** (`occ --namespace ns_… credential-source list -o json`;
  Namespace Secrets were retired upstream in #8236). You need, by provider: an **Anthropic** Source
  (subscription token or API key) for OpenClaw / Claude Code / Claude Gateway / Hermes-on-Anthropic;
  a valid **OpenAI** API key for Codex; and the **Teams app password** (`MSTEAMS_APP_PASSWORD`) for
  any Teams channel. Create missing ones in the console, or from a file so the value never reaches
  the command line or shell history:
  `jq -Rs '{name:"…",type:"static",secret:gsub("\n";"")}' < key.txt > src.json && $OCC credential-source create --file src.json`
  (add `config:{provider_preset:"openai"}` for an OpenAI key).
- **Development mode.** OCE refuses an Embedded deploy without it (tools in an Embedded gateway can
  read its startup credentials): deploy with `occ agent deploy <agt_…> --development`. Every
  harness below except Codex is Embedded.
- For **Dedicated channel agents (Codex + Teams)**: Envoy Gateway must have
  `enableEnvoyPatchPolicy: true` (the install's `scripts/setup-channel-egress` and the fixed
  `oae-upgrade` set it). Verify:
  `kubectl -n envoy-gateway-system get cm envoy-gateway-config -o jsonpath='{.data.envoy-gateway\.yaml}' | grep enableEnvoyPatchPolicy`.
  Without it, Codex fails `DEPENDENCY_UNAVAILABLE` at `gateway_channel_network_policy`.
- **Multi-arch images.** Testbeds run on different arches (Oracle = arm64, Hetzner = amd64). Pin the
  **multi-arch index** digest for controller/runtime/edge; an arm64-only or amd64-only index
  `ImagePullBackOff`s on the other host.

## The harness matrix

| Harness | `agentRuntime.id` | executionMode | Credential (provider) | Teams |
|---|---|---|---|---|
| OpenClaw (native) | `openclaw` | embedded | Anthropic or OpenAI | yes |
| Claude Code | `claude-cli` | embedded | Anthropic | yes |
| Hermes | `hermes` | embedded | OpenAI or Anthropic | yes |
| OpenAI Codex | `codex` | dedicated | OpenAI (api_key) | yes |
| Claude Gateway | `claude-gateway` | embedded | Anthropic | no (outbound only) |

## Recipe (clone a known-good Configuration)

The reliable approach is to **clone an existing deployable Configuration** and change only the harness
(and, for Codex, the provider). The agent-specific host fields in `values.gateway.publicOrigin` /
`controlUi.allowedOrigins` carry over stale but do **not** affect Teams delivery (they only gate the
browser control UI).

```bash
. /opt/oce/env.sh
NS=ns_...                                   # occ namespace list
OCC="/opt/oce/src/bin/occ --namespace $NS"
$OCC credential-source list -o json         # note Source IDs (cs_…)
$OCC agent list                             # pick a deployable agent as the template
$OCC configuration get <cfg_id> -o json > /tmp/tmpl.json
```

Create each non-Codex harness (example: OpenClaw, Anthropic Source `$ANTH`; the template's
`secretBindings` must already point at Credential Sources — `{"source":{"kind":"credential_source",…}}`):

```bash
jq '{kind:"agent", values:.values, secretBindings:.secretBindings}
    | .values.agents.defaults.models = {"anthropic/claude-haiku-4-5":{"agentRuntime":{"id":"openclaw"}}}' \
  /tmp/tmpl.json > /tmp/cfg.json                           # claude-cli | hermes similarly
CFG=$($OCC configuration create --file /tmp/cfg.json -o json | jq -r .id)
cat > /tmp/agent.json <<JSON
{"name":"OpenClawFront","configurationId":"$CFG","executionMode":"embedded",
 "credentialSources":[{"sourceId":"$ANTH"}],
 "harnessAuth":{"method":"credential_source","sourceId":"$ANTH"}}
JSON
AID=$($OCC agent create --file /tmp/agent.json -o json | jq -r .id)
$OCC agent deploy "$AID" --development                     # Embedded needs it; creates the revision + rolls the pod
```

- **Claude Gateway**: `agentRuntime.id=claude-gateway`, drop `.values.channels`, `secretBindings={}`
  (no Teams). It only shows / works when the edge reports `claudeGateway=true` (oae-claude-sync has
  published `/claude/gateways.json`).
- **Hermes** deploys as a separate `hermes-*` pod (its own compute path), not a `gateway-*` pod.

### Codex (dedicated, OpenAI)

Codex needs the **default-codex preset's `plugins`** (its app-server runs over websocket) plus a
`codex` provider. Merge the preset's `plugins` onto the template and set the provider:

```bash
$OCC preset list                                           # find default-codex (pre_...)
$OCC preset get <pre_default_codex> -o json > /tmp/codex-preset.json
jq --slurpfile p /tmp/codex-preset.json '{kind:"agent",
  values: (.values
    | .agents = {"defaults":{"model":"codex/gpt-5.6-luna",
        "models":{"codex/gpt-5.6-luna":{"agentRuntime":{"id":"codex"}}}}}
    | .models = {"providers":{"codex":{"baseUrl":"http://127.0.0.1:9","api":"openai-responses",
        "models":[{"id":"gpt-5.6-luna","name":"gpt-5.6-luna"}]}}}
    | .plugins = $p[0].template.configuration.values.plugins ),
  secretBindings: .secretBindings }' /tmp/tmpl.json > /tmp/cfg-codex.json
# executionMode "dedicated", harnessAuth credential_source -> the OpenAI Source. deploy as above
# (Dedicated without an execution Sandbox also needs --development).
```

The `baseUrl http://127.0.0.1:9` is intentional (the Codex CLI handles OpenAI itself). Confirm success
in the **runtime** pod: `codex.model_probe ... code:"READY"` and the runtime pod goes `1/1`. A
`code:"AUTHENTICATION_FAILED" http_401_403` means the OpenAI secret is wrong/not OpenAI.

## Teams wiring

The template's `values.channels.msteams` already carries the shared Azure bot (`appId`, `tenantId`,
`appPassword` → `MSTEAMS_APP_PASSWORD` env from the Credential Source binding). Keep it for the four
channel-capable harnesses. One Azure bot points at **one** agent's messaging endpoint at a time; the
endpoint is `https://agent-<hash>.agents.<console-host>/api/messages` — find it from the agent's
`-teams` ingress backend: `kubectl -n <tenant-ns> get ingress | grep teams`.

## Gotchas

- **Rebinding a credential:** `occ agent update` to change `harnessAuth` returns HTTP 501
  `NOT_IMPLEMENTED: Named model providers are unavailable on this controller`. **Delete + recreate**
  the agent instead (reuse the existing `configurationId` with the new `harnessAuth`).
- **Codex OpenAI key** must be a real OpenAI API key (not Anthropic, not a Codex PAT — `codex_pat` is
  also `NOT_IMPLEMENTED` here).
- **EnvoyPatchPolicy** must be enabled before a Dedicated channel agent will deploy (see Prerequisites).
- Embedded msteams agents deploy with **no** `ChannelPublicEgressPolicyConflict` — the exemption treats
  them as direct-egress (RFC-0044). Only Dedicated channel agents use the managed egress path.

## Validate delivery

Point the Azure bot at an agent's `/api/messages`, send "hi", and tail the pod. **Native/synchronous
harnesses (OpenClaw, Claude Code) deliver on Azure "Test in Web Chat".** **Async harnesses (Codex,
Hermes) only deliver from REAL Microsoft Teams** — Web Chat's serviceUrl is a DirectLine host, and
their async send paths require a real-Teams (smba) serviceUrl. See the `oae-teams-delivery-matrix`
memory. A `AADSTS7000215` on send means the bot app secret is stale — fix the secret, redeploy.
