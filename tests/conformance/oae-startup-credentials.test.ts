// OAE: Hermes and Claude Gateway are Embedded OpenClaw revisions to OCE, so their model key and
// Configuration bindings arrive through the Worker's gatewayStartupCredentials (upstream #8194;
// Namespace Secrets were retired in #8236).
import assert from "node:assert/strict";
import test from "node:test";

import { isClaudeGatewayRevision } from "../../apps/controller/src/drivers/compute/kubernetes/claude-gateway.ts";
import { isHermesRevision } from "../../apps/controller/src/drivers/compute/kubernetes/hermes.ts";
import { resolveOaeStartupCredentials } from "../../apps/controller/src/drivers/compute/kubernetes/oae-startup-credentials.ts";

const staticModel = {
  method: "credential_source",
  sourceId: "src_1",
  sourceType: "static",
  tokenServiceInstanceId: "ts-1",
} as never;

const revision = (runtime: string, harness = { id: "openclaw", mode: "embedded" }) =>
  ({
    harness,
    configuration: {
      agents: {
        defaults: {
          model: "anthropic/claude-haiku-4-5",
          models: { "anthropic/claude-haiku-4-5": { agentRuntime: { id: runtime } } },
        },
      },
    },
  }) as never;

test("OAE workloads are Embedded OpenClaw revisions selected by agentRuntime", () => {
  assert.equal(isHermesRevision(revision("hermes")), true);
  assert.equal(isClaudeGatewayRevision(revision("claude-gateway")), true);
  // Each wrapper claims only its own runtime; OpenClaw and Claude Code reach upstream's driver.
  for (const other of ["openclaw", "claude-cli"]) {
    assert.equal(isHermesRevision(revision(other)), false);
    assert.equal(isClaudeGatewayRevision(revision(other)), false);
  }
  assert.equal(isHermesRevision(revision("claude-gateway")), false);
  assert.equal(isClaudeGatewayRevision(revision("hermes")), false);
  // Only Embedded: a Dedicated revision is never an OAE workload.
  assert.equal(isHermesRevision(revision("hermes", { id: "openclaw", mode: "dedicated" })), false);
  // A revision admitted with the earlier OAE harness id is still recognised.
  assert.equal(isHermesRevision(revision("hermes", { id: "hermes", mode: "embedded" })), true);
});

const fail = (message: string) => new Error(message);
const context = (resolved: Record<string, { value: string; sourceVersion?: string }>) =>
  ({
    harnessAuth: staticModel,
    gatewayStartupCredentials: {
      authorize: async () => {},
      resolve: async (_signal: AbortSignal, modelEnvironment?: string) => {
        assert.equal(modelEnvironment, "OPENAI_API_KEY");
        return resolved;
      },
    },
  }) as never;

test("resolved startup credentials come back base64-encoded, as Secret data", async () => {
  const out = await resolveOaeStartupCredentials(
    context({
      OPENAI_API_KEY: { value: "sk-test", sourceVersion: "1" },
      MSTEAMS_APP_PASSWORD: { value: "pw", sourceVersion: "2" },
    }),
    "OPENAI_API_KEY",
    fail,
  );
  assert.deepEqual(out, {
    OPENAI_API_KEY: Buffer.from("sk-test").toString("base64"),
    MSTEAMS_APP_PASSWORD: Buffer.from("pw").toString("base64"),
  });
});

test("without startup delivery or a model key, the Agent is refused with an actionable message", async () => {
  await assert.rejects(
    resolveOaeStartupCredentials({ harnessAuth: staticModel } as never, "OPENAI_API_KEY", fail),
    /ready static Credential Source/,
  );
  await assert.rejects(
    resolveOaeStartupCredentials(context({}), "OPENAI_API_KEY", fail),
    /model key was not delivered/,
  );
  await assert.rejects(
    resolveOaeStartupCredentials(
      context({ OPENAI_API_KEY: { value: "", sourceVersion: "1" } }),
      "OPENAI_API_KEY",
      fail,
    ),
    /has no value/,
  );
});
