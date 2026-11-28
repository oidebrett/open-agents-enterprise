// OAE: a console-fixture Compute Driver that registers the Microsoft Teams Channel Driver beside
// Slack, so a Teams-enabled Agent is admissible in the Console browser fixture.
//
// The shared console fixture (`console-app.mjs`) builds its Compute with Slack as the only
// installed Channel Driver (`channel-egress.ts` `slackChannelDrivers`), so a Configuration that
// enables `channels.msteams` is refused as "not a supported channel". Production registers Teams
// in `composition/installation-config.ts`; this mirrors that for the fixture without editing the
// upstream helpers. It reproduces console-app's own Compute overrides so behaviour matches the
// default fixture in every respect but the added Teams provider. docs/oae/teams.md
import { kubernetesNamespaceName } from "../../apps/controller/src/drivers/compute/kubernetes/index.ts";
import { createTestKubernetesComputeDriver } from "./kubernetes-compute.ts";
import { slackChannelDrivers } from "./channel-egress.ts";
import { TeamsChannelDriver } from "../../apps/controller/src/drivers/channel/teams.ts";
import { openShellNamespaceObjects } from "./openshell-workspace-protocol.ts";

/**
 * A console-ready Kubernetes Compute Driver with Slack *and* the OAE Teams Channel Driver
 * installed. Pass the result as `createConsoleAppFixture(t, { computeDriver })`.
 */
export function teamsConsoleComputeDriver({
  implementation = "test-memory-lifecycle",
  discoverHarnessModels = async () => [],
  resolveSandboxNamespace = async (namespace) => ({
    ...namespace,
    name: kubernetesNamespaceName(namespace.id),
  }),
} = {}) {
  const namespaceObjects = openShellNamespaceObjects();
  const driver = createTestKubernetesComputeDriver("console-compute", {
    gatewayRuntime: true,
    privateStatus: true,
    // An Installation with runtime.channelEgress, as a Dedicated-Agent channel needs.
    channelRuntime: true,
    routed: true,
  });

  return Object.assign(driver, {
    implementation,
    // OAE: Slack plus the Teams Channel Driver, so `channels.msteams` resolves to an installed
    // provider (deployment admission's "supported channel" check).
    channelDrivers: Object.freeze([
      ...slackChannelDrivers,
      { provider: "msteams", driver: new TeamsChannelDriver() },
    ]),
    // The remaining overrides match console-app.mjs's own fixture Compute exactly: simulate
    // Gateway/transport credentials and namespace/revision lifecycle without a cluster.
    requiresAgentRuntimeCredentials: undefined,
    agentProvisioning: undefined,
    discoverHarnessModels,
    async ensureNamespace(namespace) {
      return { namespaceId: namespace.id, namespaceReady: true };
    },
    async deleteNamespace(namespace) {
      return { namespaceId: namespace.id, namespaceDeleted: true };
    },
    resolveSandboxNamespace,
    async resolveSandboxNamespaceContext(namespace, signal) {
      return {
        namespace: await resolveSandboxNamespace(namespace),
        kubernetes: namespaceObjects,
        signal,
      };
    },
    async checkNamespaceDeletion(namespace) {
      return { namespaceId: namespace.id, deletionAllowed: true };
    },
    async prepareRevision(revision) {
      return {
        namespaceId: revision.namespaceId,
        agentId: revision.agentId,
        revisionId: revision.id,
        ready: true,
      };
    },
    async retireRevision() {},
  });
}
