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
# Microsoft Teams channel plugin, bundled beside OCE's Slack (OCE's image ships only Slack), so the
# gateway discovers it as a stock extension. Pinned to the newest release whose plugin-SDK imports the image's OpenClaw exports
# (2026.12.14 for OpenClaw 8ed97a8 = 2026.12.14, upstream 0fb6b37319; 2026.12.6 for OpenClaw 779f305,
# upstream e4d5307a3d; was 2026.11.9 for OpenClaw 67f2936,
# whose build lacked ./plugin-sdk/agent-control-runtime that npm 2026.11.10 imports) and checked
# against npm's integrity; its development-only workspace entries are dropped before the install.
# docs/oae/teams.md
ARG MSTEAMS_VERSION=2026.12.14
ARG MSTEAMS_INTEGRITY=sha512-aGIm7R3cXzcvYKz+wWq/dzghA21mcnHwH4r2ZKUhQKA58mqbA8vZhTcPrHljbSC+BOoiQRLQ2pax9dVTqHZl1g==
RUN set -e; mkdir -p /tmp/msteams && cd /tmp/msteams \
    && npm pack "@openclaw/msteams@${MSTEAMS_VERSION}" --silent >/dev/null \
    && test "sha512-$(openssl dgst -sha512 -binary "openclaw-msteams-${MSTEAMS_VERSION}.tgz" | base64 -w0)" = "${MSTEAMS_INTEGRITY}" \
    && tar xzf "openclaw-msteams-${MSTEAMS_VERSION}.tgz" && cd package \
    && node -e 'const fs=require("fs"),p=JSON.parse(fs.readFileSync("package.json"));delete p.devDependencies;delete p.peerDependencies;fs.writeFileSync("package.json",JSON.stringify(p,null,2))' \
    && npm install --omit=dev --omit=peer --no-fund --no-audit --ignore-scripts --legacy-peer-deps \
    && npm cache clean --force \
    && cp -a /tmp/msteams/package /app/node_modules/openclaw/dist/extensions/msteams \
    && rm -rf /tmp/msteams
USER node
RUN HOME=/tmp/probe openclaw plugins inspect msteams >/dev/null && rm -rf /tmp/probe
# `plugins inspect` passes even when the channel cannot start: also require every plugin-SDK subpath
# the plugin imports to be exported by this OpenClaw.
RUN node -e 'const fs=require("fs"),path=require("path");const root="/app/node_modules/openclaw";\
const ex=new Set(Object.keys(require(root+"/package.json").exports));const need=new Set();\
(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);\
if(e.isDirectory())walk(f);else if(/\.(c|m)?js$/.test(e.name))for(const m of fs.readFileSync(f,"utf8")\
.matchAll(/openclaw\/(plugin-sdk\/[a-z0-9-]+)/g))need.add("./"+m[1]);}})(root+"/dist/extensions/msteams/dist");\
const miss=[...need].filter(k=>!ex.has(k));if(miss.length){console.error("msteams needs unexported "+miss);process.exit(1)}'

# No self-update in an immutable image; no telemetry, error reporting or other non-essential
# traffic (the Agent's egress allows the Anthropic API only).
ENV DISABLE_AUTOUPDATER=1 \
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 \
    DISABLE_TELEMETRY=1 \
    DISABLE_ERROR_REPORTING=1

# RFC-0044 channel egress: Compute sets HTTPS_PROXY on a Dedicated channel Gateway to its assigned
# Envoy CONNECT listener (apps/controller/.../kubernetes/index.ts). The bundled @openclaw/msteams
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
