# Open Agents Enterprise (OAE)

OAE is an independent fork of [OpenClaw Enterprise (OCE)](https://github.com/openclaw/openclaw-enterprise)
(MIT). It is not affiliated with or endorsed by the OpenClaw project. OCE's
[platform design](docs/design.md) remains the architecture; this file records only
what OAE adds and how the fork is kept close to upstream.

## What OAE adds

| Capability                 | OCE today                                                                                     | OAE adds                                                                                                  |
| -------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Front door (gateway)       | OpenClaw only                                                                                 | Hermes as a second Agent kind                                                                             |
| Harness behind the gateway | Embedded OpenClaw, dedicated Codex                                                            | Dedicated Claude Code; Hermes on the Codex and Claude harness pods                                        |
| People's access to Agents  | Password/GitHub/Google/OIDC sign-in; native admin UI for `administer` holders, not under OIDC | Email (OIDC) access to granted Agents' own UIs through an edge that uses OCE's trusted-proxy gateway auth |
| Remote clients             | None (gateways are private)                                                                   | OpenClaw mobile app and Hermes Desktop through the same edge, with per-device tokens                      |
| People's own Claude apps   | None                                                                                          | Claude Gateway Agents: Claude Code and Claude Desktop through Anthropic's gateway, with PII masking       |
| Installation               | Helm chart and installation profiles                                                          | The same, packaged by manidae-cloud for cloud VPS and BYOVPS                                              |

Delivery is split into strikes: [docs/oae/strikes.md](docs/oae/strikes.md).

**Administrators:** start with [docs/oae/admin-guide.md](docs/oae/admin-guide.md) — people and access,
Agents and harnesses, phones and Hermes Desktop, and channels (Microsoft Teams, Slack).

## Fork rules

The upstream moves at about 140 commits a day. Every line OAE changes in an
upstream file is a recurring merge conflict, so:

1. **Add, don't edit.** New behaviour lives in new files (`*-hermes.ts`,
   `claude-*`, `docs/oae/`, `deploy/runtime-hermes/`, …). Upstream files get only
   the smallest dispatch hook that routes to them.
2. **Use OCE's seams.** Agent kinds go through `CONFIGURATION_KINDS`; harnesses
   through the harness resolver and `AgentRevision.harness`; human access through
   trusted-proxy gateway auth (`x-occ-identity`) and the external-ingress pattern in
   `docs/reference/drivers/kubernetes-compute/gateway-authentication.md`.
3. **Upstream first** for anything generic: the Claude harness (OpenClaw `acpx` and
   OCE), Hermes WebSocket transports (NousResearch/hermes-agent). The fork carries
   it only until it lands.
4. **Fork-only** for Hermes as an Agent kind, the access edge and packaging.
5. **Migrations:** upstream numbers them sequentially (`migrations/00NN_*.sql`,
   drizzle). An OAE migration must never take the next upstream number; see
   strike notes before adding one.
6. **Never** call the fork "OpenClaw Enterprise", and keep upstream's licence and
   attribution.

## Branches and remotes

| Branch                     | Purpose                                                                |
| -------------------------- | ---------------------------------------------------------------------- |
| `main`                     | Mirror of `upstream/main`. Never commit here.                          |
| `oae`                      | Integration branch: upstream plus OAE. Deployed builds come from here. |
| `strike/<n>-<topic>`       | Work for one strike; merged to `oae` with `--no-ff`.                   |
| `sync/upstream-YYYY-MM-DD` | One upstream merge, tested before it lands on `oae`.                   |

Remotes: `origin` = `github.com/oidebrett/open-agents-enterprise`,
`upstream` = `github.com/openclaw/openclaw-enterprise`.

## Syncing from upstream

Start with the report: `.claude/skills/oae-upstream-sync/upstream-report.sh` (the
`oae-upstream-sync` skill) shows the newest published commit, fork commits upstream now has, a
trial merge's conflicts and the upstream fixes and RFCs worth reading.

`oae` follows upstream's **published-image commits**, not `upstream/main`.
Upstream publishes controller and runtime images only for some commits
(`ghcr.io/openclaw/openclaw-enterprise-{controller,runtime}:sha-<commit>`); those
are its de facto releases. Until OAE builds its own images (strike 4) the chart,
profile renderer and `occ` CLI must come from the same commit as the images, so
`oae` can only sit on such a commit. Base today: `0fb6b37319` (images 2026-12-21; synced 2026-12-27,
verified on the Oracle testbed: OpenClaw, Claude Code, Codex and Hermes redeployed and chatting, Teams
401 on all four, console and SSO sign-in, `/apps`, Claude Gateway VPN). From this base, Teams uses
upstream's Teams Channel Driver and the runtime's bundled plugin (`docs/oae/teams.md`). Since `e4d5307a3d`, model keys and channel credentials are Credential
Sources (Namespace Secrets are retired), every Embedded deploy needs Development mode, and Hermes and
Claude Gateway are Embedded OpenClaw revisions selected by `agentRuntime`, like Claude Code.

List the published commits (anonymous registry API):

```bash
t=$(curl -s "https://ghcr.io/token?scope=repository:openclaw/openclaw-enterprise-runtime:pull" | jq -r .token)
curl -s -H "Authorization: Bearer $t" \
  https://ghcr.io/v2/openclaw/openclaw-enterprise-runtime/tags/list | jq -r '.tags[]' | grep '^sha-'
```

Merge a newer one:

```bash
git fetch upstream
git checkout main && git merge --ff-only upstream/main && git push origin main
git checkout oae && git checkout -b "sync/upstream-<short sha>"
git merge --no-ff <published sha>     # resolve: keep upstream, re-apply OAE hooks
pnpm install && pnpm lint && pnpm typecheck && pnpm test   # full list: docs/testing/local.md
```

Merge each new published commit soon after it appears; small merges are cheaper.

## Version pinning

OAE pins several third-party versions (OpenClaw, Hermes, Claude Code, the Teams
plugin, the node base image). They fall into **two classes**, split by who owns
the file the pin lives in, and the two classes have opposite rules. The guiding
principle is the same as everywhere else in the fork: **inherit from upstream
what upstream owns; pin the rest ourselves, the way upstream pins its own inputs.**

### Class A — upstream-owned pins: inherit verbatim, never author

These live in **upstream files**, so their value is upstream's decision:

| Pin                    | File                                                                        |
| ---------------------- | --------------------------------------------------------------------------- |
| OpenClaw source commit | `deploy/runtime/openclaw-source.json`                                       |
| Node base images       | `deploy/runtime/Dockerfile` (`NODE_*_IMAGE` digests)                        |
| MS Teams plugin        | `deploy/runtime/Dockerfile` (`OPENCLAW_PLUGINS`, built from OpenClaw's pin) |

Upstream advances OpenClaw with `build(runtime): bump openclaw to <sha>` commits
and records it in `openclaw-source.json` (commit + archive SHA-256 + timestamp).

- **Take upstream's value verbatim every sync.** In a conflict these files are
  always _theirs_ (`git checkout --theirs`). Never hand-edit them.
- **Never bump OpenClaw independently.** The only way to move OpenClaw forward is
  to sync upstream — editing the JSON forks the runtime off the exact
  OpenClaw+OCE combination upstream built and tested together.
- Failure modes are _falling behind_ (sync more often) or _keeping ours on a
  conflict_. Rule of thumb: on these files, "ours" is always wrong.

### Class B — OAE-owned pins: mirror the convention, bump in the sync PR

Upstream has no equivalent (no Hermes, no Claude Code pin), so there is no value
to copy — we align the _mechanism_, not the number:

| Pin                   | File                                                                |
| --------------------- | ------------------------------------------------------------------- |
| Hermes image          | `apps/controller/.../kubernetes/hermes.ts` (`HERMES_IMAGE`)         |
| Claude Code version   | `deploy/oae/runtime-claude/Dockerfile` (`CLAUDE_CODE_VERSION`)      |
| OCE runtime base      | `deploy/oae/runtime-claude/Dockerfile` (`OCE_RUNTIME_IMAGE` digest) |
| Hermes Teams SDK base | `deploy/oae/runtime-hermes/Dockerfile` (`HERMES_IMAGE` ARG)         |

- **Immutable pins only** — by `@sha256:` digest (Hermes) or exact version **plus
  integrity hash** (Claude Code), exactly as upstream pins node by digest
  and OpenClaw by commit+archive-sha. Never floating tags (`:latest`, `@2`).
- **One declared source of truth per pin**, with a provenance comment (where it
  came from, when) — upstream's model is the single `openclaw-source.json`.
- **Bump deliberately, inside the sync PR**, not ad hoc, so all pins advance on one
  reviewed heartbeat instead of drifting apart between syncs.
- **Pin to what the inherited stack expects, not "newest."** Pick the Claude Code /
  Hermes / plugin version compatible with the OpenClaw commit you just inherited;
  "latest available" is the anti-pattern, because it can race ahead of the base it
  was tested against.

### The Teams plugin (no longer a coupling)

Until upstream e4d5307a3d, OAE installed `@openclaw/msteams` from npm with its own Class B pin and
had to match it to each new OpenClaw by hand. Since 0fb6b37319 (#7771) upstream's runtime builds
the plugin from its pinned OpenClaw source, so it always matches and is Class A. Every sync still
**re-verifies Teams on the testbed** (the unsigned `POST /api/messages` → `401` check in the
`oae-upstream-sync` skill), because OAE runs it on Embedded Agents, which upstream does not.

`OCE_RUNTIME_IMAGE` in `deploy/oae/runtime-claude/Dockerfile` must be upstream's published runtime
for the commit `oae` sits on (`sha-<commit>`, by digest): `build-images.sh --base-image published`
refuses any other.

## GitHub Actions

Upstream's workflows are dormant on the fork (GitHub does not run a fork's
workflows until they are enabled in the Actions tab). **Do not enable them**:
several fire on push, on a schedule or on issues (`clawsweeper-dispatch`), and the
publish workflows target upstream's registry. OAE adds its own `oae-*.yml`
workflows when it needs its own images (strike 4).
