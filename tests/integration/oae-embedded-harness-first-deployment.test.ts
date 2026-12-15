// OAE: an Embedded Hermes or Claude Gateway Agent deploys with a static model Credential Source
// the way Embedded OpenClaw does (upstream retired Namespace Secrets in #8236; OAE's harnesses take
// the embedded Gateway startup path, packages/contracts/src/oae-harness.ts).
import assert from "node:assert/strict";
import test from "node:test";

import { createHarnessConfiguration } from "../helpers/harness-configuration.ts";
import { prepareFixture } from "./occ-api-first-deployment-fixture.ts";
import { bindHarnessKey, createAgent } from "./occ-api-injected-fixture.ts";

function embeddedValues(runtime: string) {
  const values = createHarnessConfiguration("openclaw", "gpt-4.1") as Record<string, unknown>;
  const agents = values.agents as { defaults: { model: string; models: Record<string, unknown> } };
  agents.defaults.models = { [agents.defaults.model]: { agentRuntime: { id: runtime } } };
  return values as never;
}

for (const runtime of ["openclaw", "hermes", "claude-gateway"]) {
  for (const route of ["deploy-first", "deploy"]) {
    test(`OAE: an Embedded ${runtime} Agent's first ${route} is admitted with a static model Source`, async () => {
      const { controller, namespace } = await prepareFixture();
      const agent = await createAgent(
        controller,
        namespace.id,
        `embedded-${runtime}`,
        embeddedValues(runtime),
        {
          executionMode: "embedded",
        },
      );
      await bindHarnessKey(controller.fixture, namespace.id, agent);
      const response = await controller.request(
        "POST",
        `/namespaces/${namespace.id}/agents/${agent.id}/${route}`,
        {
          body:
            route === "deploy"
              ? { development: true }
              : {
                  key: `oae-${runtime}`,
                  development: true,
                  expectedConfigurationId: agent.configurationId,
                  expectedGeneration: 1,
                },
        },
      );
      assert.equal(
        response.status,
        202,
        `${runtime} ${route}: ${response.status} ${JSON.stringify(response.body)}`,
      );
    });
  }
}
