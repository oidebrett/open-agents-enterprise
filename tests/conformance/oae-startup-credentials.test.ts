// OAE: Hermes and Claude Gateway are embedded Gateways for credential delivery, so their model key
// and Configuration bindings arrive through the Worker's gatewayStartupCredentials (upstream #8194;
// Namespace Secrets were retired in #8236).
import assert from "node:assert/strict";
import test from "node:test";

import {
  embeddedModelSourceAuth,
  startupModelSourceAuth,
} from "../../packages/contracts/src/harness-auth.ts";
import { isOaeEmbeddedGatewayHarness } from "../../packages/contracts/src/oae-harness.ts";
import { resolveOaeStartupCredentials } from "../../apps/controller/src/drivers/compute/kubernetes/oae-startup-credentials.ts";

const staticModel = {
  method: "credential_source",
  sourceId: "src_1",
  sourceType: "static",
  tokenServiceInstanceId: "ts-1",
} as never;

test("OAE embedded Gateway harnesses take the embedded model Source path", () => {
  for (const id of ["hermes", "claude-gateway"]) {
    assert.equal(isOaeEmbeddedGatewayHarness(id), true);
    assert.equal(embeddedModelSourceAuth({ id, mode: "embedded" }, staticModel), staticModel);
    assert.equal(startupModelSourceAuth({ id, mode: "embedded" }, staticModel), staticModel);
    // Only embedded: a dedicated harness of that id is not an embedded Gateway.
    assert.equal(embeddedModelSourceAuth({ id, mode: "dedicated" }, staticModel), undefined);
  }
  // Upstream behaviour is unchanged.
  assert.equal(
    embeddedModelSourceAuth({ id: "openclaw", mode: "embedded" }, staticModel),
    staticModel,
  );
  assert.equal(embeddedModelSourceAuth({ id: "codex", mode: "embedded" }, staticModel), undefined);
  assert.equal(isOaeEmbeddedGatewayHarness("openclaw"), false);
  assert.equal(isOaeEmbeddedGatewayHarness(undefined), false);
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
