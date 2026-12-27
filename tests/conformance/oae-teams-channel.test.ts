// OAE-owned conformance case for Microsoft Teams on Embedded Agents. Upstream now ships the Teams
// Channel Driver (#7771) and tests it in its own suites; OAE keeps only the Embedded exemption it
// adds: an Embedded Agent whose channels are all EMBEDDED_DIRECT_CHANNELS needs no Dedicated
// channel workload. They never weaken upstream's channel cases. docs/oae/teams.md
import assert from "node:assert/strict";
import test from "node:test";

import {
  requireChannelTopology,
  EMBEDDED_DIRECT_CHANNELS,
  OAE_EDGE_CALLBACK_CHANNELS,
} from "../../apps/controller/src/drivers/compute/kubernetes/configuration-rules.ts";
import {
  OAE_EMBEDDED_DIRECT_CHANNELS,
  oaeEmbeddedChannelSources,
} from "../../packages/occ/src/oae-embedded-channels.ts";

// OAE: msteams is a direct-egress channel. An Embedded Agent serves it over the gateway's own
// egress, so the Kubernetes Compute driver's enabledChannels() reports no managed channel routing
// for such an Agent — skipping the channel-egress guard and the per-Agent proxy binding/HTTPS_PROXY
// that would otherwise refuse the Embedded runtime's direct public egress. requireChannelTopology is
// the policy that gates this exemption; these cases pin it so the Compute-driver skip stays correct.
// docs/oae/teams.md
test("requireChannelTopology exempts Embedded Agents whose channels are all EMBEDDED_DIRECT_CHANNELS", () => {
  const createError = (setting: string, requirement: string) =>
    new Error(`${setting}: ${requirement}`);

  // msteams is the direct-egress channel the Embedded path depends on.
  assert.ok(EMBEDDED_DIRECT_CHANNELS.includes("msteams"));

  // Embedded + only direct-egress channels: allowed even with no managed channel runtime installed.
  assert.doesNotThrow(() =>
    requireChannelTopology(["msteams"], { embedded: true, channelRuntime: false }, createError),
  );

  // Embedded + a channel NOT in EMBEDDED_DIRECT_CHANNELS (slack): still requires a Dedicated workload.
  assert.throws(
    () => requireChannelTopology(["slack"], { embedded: true, channelRuntime: true }, createError),
    /dedicated Agent workload/,
  );

  // Embedded + a mix that includes a non-direct channel: not exempt (every provider must qualify).
  assert.throws(
    () =>
      requireChannelTopology(
        ["msteams", "slack"],
        { embedded: true, channelRuntime: true },
        createError,
      ),
    /dedicated Agent workload/,
  );
});

// OAE: deployment's channel Source binding check admits an Embedded Agent only when every enabled
// channel is a direct-egress channel; Slack still needs a Dedicated workload. docs/oae/teams.md
test("Embedded Agents may bind channel Sources only for direct-egress channels", () => {
  const teams = { appId: "a", tenantId: "t" };
  const values = (channels: Record<string, unknown>) => ({ channels }) as never;
  assert.deepEqual(OAE_EMBEDDED_DIRECT_CHANNELS, EMBEDDED_DIRECT_CHANNELS);
  assert.deepEqual(OAE_EDGE_CALLBACK_CHANNELS, ["msteams"]);
  assert.equal(oaeEmbeddedChannelSources("embedded", values({ msteams: teams })), true);
  assert.equal(oaeEmbeddedChannelSources("dedicated", values({ msteams: teams })), false);
  assert.equal(oaeEmbeddedChannelSources("embedded", values({ slack: {} })), false);
  assert.equal(oaeEmbeddedChannelSources("embedded", values({ msteams: teams, slack: {} })), false);
  // A disabled Slack section does not count; no enabled channel admits nothing.
  assert.equal(
    oaeEmbeddedChannelSources("embedded", values({ msteams: teams, slack: { enabled: false } })),
    true,
  );
  assert.equal(oaeEmbeddedChannelSources("embedded", values({})), false);
});
