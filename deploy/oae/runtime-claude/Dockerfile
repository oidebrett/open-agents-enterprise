# OAE runtime image: OCE's published Agent runtime plus a pinned Claude Code, for OpenClaw's
# `claude-cli` agent runtime (model-scoped agentRuntime.id "claude-cli"; docs/oae/claude-harness.md).
# Nothing else changes: same OpenClaw build, user, entrypoint and layout as the base.
ARG OCE_RUNTIME_IMAGE=ghcr.io/openclaw/openclaw-enterprise-runtime@sha256:c95ab06b4f1ef109ba60f114bfe5dbf069f918634adcb046267825a4dafea401
FROM ${OCE_RUNTIME_IMAGE}

# Pinned; released 2026-10-27. Bump deliberately, never "latest".
ARG CLAUDE_CODE_VERSION=2.1.312

USER root
RUN npm install --global --no-fund --no-audit "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" \
    && npm cache clean --force \
    && claude --version
# The Agent's credential for Claude Code: OpenClaw removes it from the environment when it starts
# `claude`, so `claude` is a wrapper that passes it on (an API key, or a Claude subscription setup
# token for a personal Agent). docs/oae/claude-harness.md
COPY claude-wrapper /tmp/oae-claude/
RUN rm -f /usr/local/bin/claude && install -m 0755 /tmp/oae-claude/claude-wrapper /usr/local/bin/claude \
    && rm -rf /tmp/oae-claude \
    && claude --version
# Microsoft Teams: upstream's runtime builds and ships the @openclaw/msteams plugin from its pinned
# OpenClaw source since 0fb6b37319 (#7771, OPENCLAW_PLUGINS=codex,slack,msteams), so OAE no longer
# installs its own copy from npm. Only confirm it loads. docs/oae/teams.md
USER node
RUN HOME=/tmp/probe openclaw plugins inspect msteams >/dev/null && rm -rf /tmp/probe

# No self-update in an immutable image; no telemetry, error reporting or other non-essential
# traffic (the Agent's egress allows the Anthropic API only).
ENV DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
    DISABLE_TELEMETRY=1 \
    DISABLE_ERROR_REPORTING=1

# RFC-0044 channel egress: Compute sets HTTPS_PROXY on a Dedicated channel Gateway to its assigned
# Envoy CONNECT listener (apps/controller/.../kubernetes/index.ts). Upstream's bundled @openclaw/msteams
# plugin's Bot Framework client (JWT key fetch from login.botframework.com, and outbound replies to
# the serviceUrl under smba.trafficmanager.net) must leave through that proxy, or the per-Agent
# egress NetworkPolicy drops its direct connection (observed: `connect ECONNREFUSED …:443`). Node's
# built-in http/https and fetch/undici ignore HTTPS_PROXY unless told to; NODE_USE_ENV_PROXY=1 (Node
# >=24, and the runtime pins 24.22.1) makes them honor HTTPS_PROXY / NO_PROXY natively — the same
# env-driven routing upstream's strands-box preload carries into the Harness sandbox
# (deploy/runtime/strands-box/proxy-preload.mjs). It is a no-op wherever HTTPS_PROXY is unset, so it
# is inert in the Harness/agent Pod (which never receives HTTPS_PROXY) and active only in the channel
# Gateway. OAE-owned and add-only; no upstream launch code is touched. docs/oae/teams.md
ENV NODE_USE_ENV_PROXY=1
