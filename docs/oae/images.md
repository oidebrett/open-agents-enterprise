# OAE images (strike 4)

OAE builds its **own** controller and runtime images from the `oae` branch, so `oae` can sit on
any commit — not only on the commits upstream has published images for. This removes the constraint
in [`OAE.md`](../../OAE.md) "Syncing from upstream" ("`oae` can only sit on such a commit"): the
chart/profile renderer/`occ` CLI (controller) and the Agent runtime now come from _our_ build of
the same `oae` commit, so an upstream sync can move to `upstream/main` directly.

## What is built, and from where

Everything is built from this checkout — nothing extends a _published_ OCE image:

| Image                     | Dockerfile                                                                                  | Contents                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `…-controller`            | [`Dockerfile`](../../Dockerfile) (target `runtime`)                                         | OCE controller, console, `occ` CLI                                                                                             |
| `…-runtime-base`          | [`deploy/runtime/Dockerfile`](../../deploy/runtime/Dockerfile)                              | OCE Agent runtime; OpenClaw built from the pinned source ([`openclaw-source.json`](../../deploy/runtime/openclaw-source.json)) |
| `…-runtime`               | [`deploy/oae/runtime-claude/Dockerfile`](../oae/../../deploy/oae/runtime-claude/Dockerfile) | `runtime-base` + pinned Claude Code + MS Teams                                                                                 |
| `…-runtime-hermes` (opt.) | [`deploy/oae/runtime-hermes/Dockerfile`](../../deploy/oae/runtime-hermes/Dockerfile)        | Nous Hermes image + MS Teams (not gated — extends the Nous image, not the OCE runtime)                                         |

The key move: `runtime-claude/Dockerfile` already takes `ARG OCE_RUNTIME_IMAGE`. The build points it
at **our from-source `runtime-base`** instead of upstream's published runtime — no Dockerfile change,
the published-image dependency is simply no longer used.

Registry prefix: `ghcr.io/oidebrett/open-agents-enterprise-*`, tag `sha-<oae-commit>` (GitHub
Container Registry). GHCR lets Actions authenticate with the built-in `GITHUB_TOKEN` (no repo
secrets) and has no pull rate limit. The GitHub repo is public, so each published package is set to
**Public** (see "After publishing") and the cluster pulls anonymously — no pull secret needed.

The build reuses upstream's own pins so a sync that bumps them is picked up automatically:
`NODE_BASE_IMAGE` from `scripts/ci/test-suites/images-packaging.json`, and the OpenClaw source
args from `scripts/lib/openclaw-source.mjs build-args`. `SOURCE_DATE_EPOCH` and the revision labels
come from the built commit.

## Building

One script, shared by CI and by-hand runs:

```bash
# local, host arch, no push (single arch --loads the chain end to end)
deploy/oae/images/build-images.sh

# publish multi-arch to GHCR (requires `docker login ghcr.io` locally; CI uses GITHUB_TOKEN)
deploy/oae/images/build-images.sh --platform linux/amd64,linux/arm64 --push --tag latest
```

It refuses a dirty tree (the `sha-<commit>` tag and image labels must name a real commit). A
multi-arch build without `--push` is a dry run (built and discarded); the dependent `runtime` layer
is only built when `runtime-base` is materialised (a push, or a single-arch `--load`).

### Published runtime base (`--base-image published`)

When the sync target is a commit upstream has published images for, the from-source `runtime-base`
is the same OpenClaw build upstream already ships. `--base-image published` skips it and layers the
OAE runtime on the runtime pinned in `runtime-claude/Dockerfile` (`OCE_RUNTIME_IMAGE`); `--base-image
IMAGE@sha256:…` names another. The script refuses unless the base is pinned by digest, its
`org.opencontainers.image.revision` commit is in this checkout's history, and `deploy/runtime` is
unchanged since that commit, so the result matches a from-source build. It takes minutes; the
from-source build overruns the CI job's 90 minutes under arm64 emulation (2026-12-04, sync to
0927203c08). Use from-source (`runtime_base: source`) when `oae` sits past the newest published
upstream image or changes `deploy/runtime`.

### CI

[`.github/workflows/oae-images.yml`](../../.github/workflows/oae-images.yml) — **OAE-owned**, not one
of upstream's dormant workflows (OAE.md "GitHub Actions"). `workflow_dispatch` only; it never fires
on push. Inputs: `ref` (default `oae`), `push` (off = dry run), `mutable_tag`, `runtime_base`
(`published`, the default, or `source`; see above), `hermes`. Publishing
pushes to GHCR using the built-in `GITHUB_TOKEN` (the job declares `packages: write`) — **no repo
secrets**. The old `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN` secrets are no longer used and can be
deleted.

## Resource notes

The `runtime-base` build compiles OpenClaw from source (pnpm install, `build:docker`, `ui:build`,
plus bridge tests) and needs a real builder: ≥ 4 CPU and ≥ 12 GiB RAM (upstream's own threshold).
On a shared host, run it in a `docker-container` buildx builder with a CPU/memory cap and limited
parallelism so it cannot crowd co-resident services:

```bash
printf '[worker.oci]\n  max-parallelism = 1\n' > /tmp/bk.toml
docker buildx create --name oae-capped --driver docker-container \
  --driver-opt cpuset-cpus=0-2 --driver-opt memory=14g --buildkitd-config /tmp/bk.toml --bootstrap
BUILDX_BUILDER=oae-capped deploy/oae/images/build-images.sh --only runtime-base
```

Upstream's CI uses `max-parallelism = 2` on large dedicated runners. On a small shared box (e.g. the
Oracle testbed: 4 vCPU / 23 GiB running the AgentGateway), two heavy Node stages at once exhaust a
14 GiB cap, so use `max-parallelism = 1` — the heavy stages then run one at a time within the cap.

Proven on the Oracle testbed (2026-11-13, native arm64): controller, `runtime-base` (OpenClaw
built from source) and the full `runtime` (Claude Code 2.1.312 + OpenClaw 2026.10.8 + Teams) all
built from the `oae` commit with the capped builder and no impact on the co-resident AgentGateway.
A build box without Node supplies the pins via env (`NODE_BASE_IMAGE`, `OPENCLAW_COMMIT`,
`OPENCLAW_SOURCE_SHA256`, `OPENCLAW_BUILD_TIMESTAMP`).

## After publishing

1. **Set each new package Public (one-time, manual, per package).** A freshly published GHCR package
   is private by default. The repo is public, so each `open-agents-enterprise-*` package must be made
   Public once — then the cluster pulls anonymously (no pull secret, no Docker Hub pull rate limit).
   Container-package visibility is **not** settable through the REST API or `GITHUB_TOKEN`; use the
   web UI: `https://github.com/users/oidebrett/packages/container/<package>/settings` →
   _Danger Zone_ → _Change visibility_ → Public, for each of `open-agents-enterprise-controller`,
   `-runtime-base`, `-runtime`, and (if built) `-runtime-hermes`. Confirm with a logged-out pull:

   ```bash
   docker logout ghcr.io; docker pull ghcr.io/oidebrett/open-agents-enterprise-runtime:<tag>
   ```

2. Verify on the Oracle testbed (`docs/oae/testbed.md`) via `oae-upgrade`, pinned to the new images
   by digest.
3. Only then pin the new commit and image digests in manidae-cloud (`oce.py`) and deploy preprod —
   the same release gate as an upstream sync (`oae-upstream-sync` skill, step 3).
