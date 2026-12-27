# Microsoft Teams for OAE Agents

**Status (2026-11-16):** OpenClaw Agents answer Microsoft Teams / Bot Framework messages. Verified
end to end on the Oracle testbed with an Azure Bot's **Test in Web Chat** (real Bot Framework
service, Microsoft-signed tokens, replies through the Bot Connector) on an Embedded OpenClaw Agent
with Claude Haiku. The Teams _client_ itself needs a Microsoft 365 licence with Teams and a
sideloaded Teams app package (not yet tested — see
[Azure: Web Chat vs the Teams client](#azure-web-chat-vs-the-teams-client)).

## Since upstream 0fb6b37319 (sync 2026-12-27)

Upstream now ships Microsoft Teams for **Dedicated** Agents (#7771, #8927): a full `TeamsChannelDriver`
(bundled selection `teams-channel`, with credential checks against Microsoft, Graph directory lookup
and Bot Framework egress) and a console Teams editor (`console/channels/teams.mts`). They replaced
OAE's own driver (selection `msteams-channel`, egress only) and editor (`channels/msteams.mts`).
OAE keeps only what upstream does not do:

- **Teams on Embedded Agents.** `console/channels/oae-teams.mts` wraps upstream's editor with
  `embedded: true` and the messaging-endpoint hint. The backend's `EMBEDDED_DIRECT_CHANNELS` rule
  is unchanged.
- **Embedded Agents may bind the Teams app password.** Deployment's channel Source check
  (`packages/occ/src/deployment-channels.ts`) assumed a Dedicated workload; since upstream's driver
  validates the binding, it also reached Embedded Teams Agents ("Channel Source bindings require a
  dedicated Agent workload"). `packages/occ/src/oae-embedded-channels.ts` admits an Embedded Agent
  whose enabled channels are all direct-egress channels. Slack keeps upstream's rule.
- **The OAE edge routes the callback.** Upstream's driver declares a public callback
  (`/api/messages`) that Compute serves only through a public Gateway domain with purpose
  `channels`, and only for Dedicated Agents. OAE installations have no such domain: `oae-edge sync`
  routes the callback instead. So without that domain (`OAE_EDGE_CALLBACK_CHANNELS`), and always for
  Embedded Agents, Compute leaves the Teams callback to the edge. Moving onto upstream's callback
  route is a follow-up.
- **`authType: "secret"` is required.** Upstream's driver reads `channels.msteams.authType`;
  OAE's old editor never wrote it. A Teams Agent saved before this sync keeps running, but its next
  deploy is refused until its Teams card is saved again (or the setting is added).

Upstream's runtime image now builds and ships `@openclaw/msteams` (2026.12.14 here) from its own
OpenClaw pin, so OAE no longer installs the plugin from npm (`deploy/oae/runtime-claude` only checks
that it loads).

The Agent's `channels.msteams` shape (appId, tenantId, `appPassword` from `MSTEAMS_APP_PASSWORD`) is
the same in both editors, so existing Teams Agents keep their settings. Upstream's editor requires
literal app and tenant GUIDs. Deployment now **checks the app password with Microsoft**, so a
rotated or expired bot secret refuses the deploy instead of failing silently at delivery.

## What OAE adds to OCE

|                 | Stock OCE                                                             | OAE                                                                                                              |
| --------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Teams plugin    | Shipped in the runtime image since 0fb6b37319                         | Nothing extra (OAE bundled `@openclaw/msteams` from npm until then)                                              |
| Embedded Agents | Every channel refused ("channels require a dedicated Agent workload") | `msteams` allowed (`EMBEDDED_DIRECT_CHANNELS`): no channel proxy, no proxy NetworkPolicy; Slack keeps OCE's rule |
| Ingress         | "Teams requires operator-provided ingress"                            | `oae-edge sync` routes exactly `https://<agent host>/api/messages` to the gateway, without the edge's sign-in    |

Why Embedded needs no proxy: OCE sends channel traffic through `runtime.channels` (an allowlisting
CONNECT proxy, Slack hosts only) by setting `HTTPS_PROXY` on a Dedicated gateway. An Embedded
gateway also makes the model calls and runs tools, so that would break them; it already has direct
public egress for its model, which reaches Microsoft's hosts (verified). So the Kubernetes Compute
driver's `enabledChannels()` reports **no managed channel routing** for an Embedded Agent whose
channels are all in `EMBEDDED_DIRECT_CHANNELS`: the driver then skips both upstream's RFC-0044
channel-egress guard — which would otherwise refuse the Embedded runtime's direct public egress
(`allow-agent-runtime`) with `ChannelPublicEgressPolicyConflict` / `DEPENDENCY_UNAVAILABLE` at
`gateway_channel_network_policy` — and the per-Agent proxy binding and `HTTPS_PROXY` the gateway
deployment would otherwise require. The Teams app password arrives as a Credential Source binding,
delivered with the model key at gateway startup (`gatewayStartupCredentials`). Teams on a Dedicated Agent still needs OCE's channel runtime
plus Microsoft hosts in the proxy (not done).

## Security of the public path

- Only `Path(/api/messages)` on a Teams-enabled Agent's host skips SSO; the rest of the host stays
  behind the edge. The route is removed when the Configuration disables Teams.
- The plugin validates Bot Framework's signed JWT on every request (an unsigned POST gets 401 from
  the plugin). Identity headers are stripped and cookies dropped on this route as on the others.
- A single-tenant bot only accepts conversations from its own Entra tenant.

## End-to-end setup

Three parts: register the Azure Bot, enable Teams on the Agent (console **or** `occ` CLI), point the
bot's messaging endpoint at the Agent. The Agent must be **Embedded OpenClaw (Claude)** for the Web
Chat test — that path replies through the generic Bot Connector, which Web Chat can display (Hermes
cannot; see below).

### 1. Azure Bot

1. Create a resource → **Azure Bot**; Pricing **F0** (free); Type **Single Tenant**; **Create new
   Microsoft App ID**.
2. **Settings → Configuration** gives the **Microsoft App ID** and **App Tenant ID** (both GUIDs,
   not secrets).
3. **Manage Password → Certificates & secrets → New client secret** → copy the **Value** (shown
   once; the _Secret ID_ is not what you need). This is the Teams app password.

### 2. Enable Teams on the Agent — console

Agent → Configuration → **Channels** → **Microsoft Teams** card (beside Slack, on Embedded and
Dedicated Agents). Scroll the drawer past App ID / Tenant ID to reach **Teams app password**:

- **Enable Microsoft Teams**, enter **App ID** and **App Tenant ID**.
- **Teams app password** → open the combobox → create a new Credential Source → paste the Azure
  client secret **Value**. The binding key is fixed to `MSTEAMS_APP_PASSWORD`. (TokenService takes
  custody immediately, even before the channel save completes.)
- **Direct messages** → **Anyone** (open) for a Web Chat test; use pairing/allowlist in production.
- **Save**, then deploy with **Development mode** (Embedded). Deploy grants the Agent's service
  principal `operate` on the Source, and `oae-edge sync` publishes the `/api/messages` route.

> **Console fixes (ride the next controller image rebuild):** three console-only bugs were fixed on
> `oae` but only reach deploys after a multi-arch controller rebuild + re-pin in manidae:
>
> - A **duplicate "Enable Microsoft Teams" checkbox** in the drawer (the shared drawer already
>   renders one; the Teams card rendered a second). Fixed in `msteams.mts` (since replaced by upstream's editor).
> - The drawer **save gate refused channels on Embedded Agents** ("Channels require Dedicated
>   execution."), missing the `provider.embedded !== true` exemption the backend already applies
>   (`EMBEDDED_DIRECT_CHANNELS = ["msteams"]`). Fixed in `shared-ui.mts`.
> - The **create-form gate** refused the same ("Channels require Dedicated execution. Select Dedicated
>   under Runtime details…") — a separate blanket check on the agent-creation form that did not honour
>   `EMBEDDED_DIRECT_CHANNELS`. Harnesses that are Embedded-only (Claude Code, Claude Gateway) could not
>   be Teams-enabled at all, since the form offers no Dedicated option for them. Fixed in `create.mts`
>   (OAE `requiresDedicatedForChannels`, mirroring the backend list). Strike 18.
>
> Until the rebuilt image is deployed, an Embedded Agent cannot be Teams-enabled through the console
> — use the `occ` path below.

> **Compute-driver fix (same controller rebuild):** even once a draft is saved, an Embedded Teams
> Agent failed to **deploy** — the Kubernetes Compute driver ran upstream's managed channel-egress
> guard, which refused the Embedded gateway's direct public egress and failed the revision with
> `ChannelPublicEgressPolicyConflict` / `DEPENDENCY_UNAVAILABLE` at `gateway_channel_network_policy`.
> `enabledChannels()` now reports no managed routing for Embedded + `EMBEDDED_DIRECT_CHANNELS`
> (`index.ts`), completing the exemption at the third enforcement layer (console create-gate and
> `requireChannelTopology` are the first two). Upstream's managed egress is unchanged for Dedicated
> channel Gateways. Strike 18. Verified end-to-end: an Embedded OpenClaw + Teams Agent deploys and a
> Web Chat message round-trips (native automatic delivery).

### 2b. Enable Teams on the Agent — `occ` CLI fallback

Use this on a testbed whose console image predates the save-gate fix, or to script it. Run as root
on the box (`. /opt/oce/env.sh`); `OCC=/opt/oce/src/bin/occ`. All resources are namespace-scoped by
the **`ns_…` ID** (`$OCC namespace list`).

Find the Agent, its Configuration and service principal, and the Credential Source:

```bash
NS=ns_...                       # occ namespace list
OCC="/opt/oce/src/bin/occ --namespace $NS"
$OCC agent list                 # -> agent ID (agt_…), CONFIGURATION (cfg_…), SERVICE PRINCIPAL (service-agent-agt_…), MODE=embedded
$OCC credential-source list     # -> the Teams Source ID (cs_…); create it first if absent, off the
                                #    command line: jq -Rs '{name:"Teams app password",type:"static",secret:gsub("\n";"")}' \
                                #    < password.txt > src.json && $OCC credential-source create --file src.json
```

**Update the Configuration** — add `channels.msteams`, enable the `msteams` plugin, and set the
`secretBindings` entry (the console editor cannot save bindings; `occ configuration update` can).
`values` replaces the whole native document, so start from the live one:

```bash
$OCC configuration get <cfg_…> -o json > cur.json
python3 - <<'PY'
import json
d=json.load(open('cur.json')); v=d['values']
v['channels']={"msteams":{"enabled":True,"appId":"<APP_ID>","tenantId":"<TENANT_ID>",
  "appPassword":{"source":"env","provider":"default","id":"MSTEAMS_APP_PASSWORD"},
  "dmPolicy":"open","allowFrom":["*"]}}
pl=v.setdefault('plugins',{})
pl['allow']=sorted(set((pl.get('allow') or [])+["msteams"]))
pl.setdefault('entries',{})['msteams']={"enabled":True}
doc={"values":v,
  "secretBindings":{"MSTEAMS_APP_PASSWORD":{
     "source":{"kind":"credential_source","namespaceId":d['namespaceId'],"id":"<cs_…>"},
     "delivery":{"type":"env"}}},
  "expectedGeneration":d.get("generation")}
json.dump(doc,open('upd.json','w'),indent=2)
PY
$OCC configuration update <cfg_…> --file upd.json
```

**Deploy** a new revision (Development mode: the Agent is Embedded) so the gateway pod picks up the
plugin + env and the edge publishes the route. Deploy grants the Agent `operate` on the Source when
you may operate it:

```bash
$OCC agent deploy <agt_…> --development
```

### 3. Messaging endpoint

In the Azure Bot (**Settings → Configuration**) set **Messaging endpoint** to the Agent's address
plus `/api/messages`: `https://agent-<hash>.agents.<console host>/api/messages`. The console's Teams
card shows the exact URL (`GET /oae/api/agent` returns the Agent's host).

## Verify

On the box (`. /opt/oce/env.sh`; `K="env KUBECONFIG=/opt/oce/prod/kubeconfig /opt/oce/tools/bin/kubectl"`),
the Agent's gateway runs in its own `oce-<hash>` namespace:

```bash
# gateway pod Ready, password injected (value hidden), plugin loaded + listening
$K -n <oce-ns> exec <gateway-pod> -c gateway -- sh -c '[ -n "$MSTEAMS_APP_PASSWORD" ] && echo SET || echo MISSING'
$K -n <oce-ns> logs <gateway-pod> -c gateway | grep -E "listening|channels/msteams"
#   -> "http server listening (2 plugins: memory-core, msteams; …)"
#   -> "channels/msteams: starting provider (Gateway route /api/messages)"
```

From anywhere, the public path proves the edge routes it and the plugin guards it:

```bash
HOST=agent-<hash>.agents.<console host>
curl -sS -o /dev/null -w "%{http_code}\n" -X POST "https://$HOST/api/messages" \
  -H 'Content-Type: application/json' -d '{"type":"message","text":"ping"}'
#   -> 401  {"error":"Unauthorized"}   (plugin rejects the unsigned request — healthy)
curl -sS -o /dev/null -w "%{http_code}\n" "https://$HOST/"
#   -> not 200   (rest of the host stays behind SSO)
```

Final proof is **Test in Web Chat** in the Azure Bot: a signed Bot Framework request gets through,
the plugin validates Microsoft's token, and the Embedded Agent replies.

## Azure: Web Chat vs the Teams client

Teams and Web Chat are two **channels** on the same Azure Bot, both delivered by the **Bot Framework
/ Bot Connector** to the same `/api/messages` endpoint with the same signed-token validation and the
same App ID / tenant / password. So **Test in Web Chat exercises the entire OAE/server path Teams
uses** — route, auth, agent reply. Only the Teams-client rendering (adaptive cards, @mentions,
channel-vs-DM context) is Teams-specific and unproven without a Teams tenant.

To actually use the bot inside a Teams client (two Microsoft-side steps, no OAE change):

1. **Connect the Teams channel**: Azure Bot → **Channels → Microsoft Teams** → _Commercial_ →
   **Apply**. This only routes Teams activities to the bot's endpoint; it installs nothing and makes
   the bot visible to no one.
2. **Package and install a Teams app**: a manifest (`manifest.json` + icons) carrying the bot's App
   ID, **sideloaded into a Teams-licensed tenant** (custom-app upload or the org app catalog).

A **Single Tenant** bot only serves its own Entra tenant, so a client in another tenant registers
their own Azure Bot (multi-tenant, or in their tenant) and enters the same OAE fields. A free
**Microsoft 365 Developer** tenant (includes Teams licences and custom-app upload) is the cheapest
way to prove the full Teams-client path without a paid subscription.

## Console

Agent → Configuration → **Channels** shows a **Microsoft Teams** card beside Slack, on Embedded and
Dedicated Agents: enable, App ID, Tenant ID, the `MSTEAMS_APP_PASSWORD` Credential Source (choose
or create; the Agent is granted `operate` on deploy), direct-message policy, and the exact messaging endpoint
(`GET /oae/api/agent` returns the Agent's host). The Credentials tab no longer blocks Teams. See the
console-fixes note under [step 2](#2-enable-teams-on-the-agent--console).

## Dedicated Agents

Since the big upstream sync, Dedicated channel egress goes through **RFC-0044 per-Agent Envoy
channel egress**, not the old bundled `slack-proxy.mjs` (deleted upstream). Upstream's
`TeamsChannelDriver` (`apps/controller/src/drivers/channel/teams.ts`, provider `msteams`; it replaced
OAE's own in the 0fb6b37319 sync) declares
the Microsoft Bot Framework / Entra / Graph destinations through the driver's `enableRouting()`
contract; Compute programs a dedicated Envoy CONNECT listener for the Agent and sets `HTTPS_PROXY`
on the gateway to it. The install must have channel egress available (manidae `dev` enables the
Envoy `enableEnvoyPatchPolicy` extension and restarts Envoy Gateway, `3d2b85b1`; without it channel
deploys fail `DEPENDENCY_UNAVAILABLE` at `gateway_channel_network_policy`).

The bundled `@openclaw/msteams` plugin runs inside the gateway's Node process, so that process must
**honor `HTTPS_PROXY`** or its Bot Framework JWT fetch and replies go direct and are dropped by the
per-Agent egress NetworkPolicy. The OAE runtime image sets `NODE_USE_ENV_PROXY=1`
(`deploy/oae/runtime-claude`) so Node's `http`/`https` and `fetch` route through the channel-egress
proxy; it is inert where `HTTPS_PROXY` is unset (the Harness/agent Pod).

This path applies to **Dedicated Claude Code** (and Codex). **OpenClaw** runs Teams on **Embedded**
(direct egress, no proxy — above); Dedicated OpenClaw additionally needs an OpenShell Sandbox Driver
in the install profile, which the manidae package does not select today. **Hermes** reaches
Microsoft through its own direct-egress NetworkPolicy, not this proxy. See
[teams-rehome-strike18.md](teams-rehome-strike18.md) for the full per-harness matrix, the reply
delivery (`message_tool_only`) investigation, and the turnkey live-validation steps. Not yet proven
end to end on a Dedicated Agent since the sync.

## Hermes

`deploy/oae/runtime-hermes` adds the Microsoft Teams SDK (Hermes's `teams` extra) to the official
image. The Hermes driver turns `channels.msteams` into `TEAMS_CLIENT_ID/TENANT_ID/PORT` and
`TEAMS_ALLOW_ALL_USERS` or `TEAMS_ALLOWED_USERS`, with the app password from the same Credential
Source binding (resolved at startup through `gatewayStartupCredentials`); port 3978 is opened only when Teams is on, and the edge routes `/api/messages` there
(identity-only strip: Bot Framework's token is in `Authorization`).

Verified 2026-11-07: Bot Framework delivers to Hermes, the plugin validates the token (unsigned:
401), Hermes answers, and the bot's credentials mint a Bot Framework token. **Web Chat cannot show
Hermes's reply:** Hermes's Teams plugin always replies through the Teams connector
(`smba.trafficmanager.net/teams/`, an allowlist that excludes `webchat.botframework.com`), by
design. Proving replies needs the Teams client (a Microsoft 365 licence with Teams).
