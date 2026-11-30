// OAE-owned conformance cases for the Microsoft Teams Channel Driver (RFC-0044 re-home of the
// deleted slack-proxy Teams allowance). These exercise the OAE driver and its integration with
// upstream's channel-routing contract; they never weaken upstream's Slack/channel cases, which
// live in `tests/conformance/kubernetes-compute.test.mjs`.
//
// Restores the OAE channel coverage dropped when Stage 1 took upstream's conformance rewrite
// (fork commits 96a48926, 16e0b32a). docs/oae/teams.md
import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizeNetworkDestinationRules,
  type ChannelDriver,
  type NetworkDestinationRule,
} from "../../packages/contracts/src/index.ts";
import { TeamsChannelDriver } from "../../apps/controller/src/drivers/channel/teams.ts";
import { SlackChannelDriver } from "../../apps/controller/src/drivers/channel/slack.ts";
import { resolveChannelRouting } from "../../apps/controller/src/drivers/channel/routing.ts";
import { requireSupportedChannelDestinations } from "../../apps/controller/src/drivers/compute/kubernetes/channel-egress-policy.ts";
import {
  requireChannelTopology,
  EMBEDDED_DIRECT_CHANNELS,
} from "../../apps/controller/src/drivers/compute/kubernetes/configuration-rules.ts";

const dns = (name: string, match: "exact" | "subdomains"): NetworkDestinationRule => ({
  destination: { kind: "dns", name, match },
  ports: [443],
});

// The Microsoft Bot Framework / Teams hosts the deleted slack-proxy.mjs patch (fork commit
// e195013b) admitted, as the Channel Driver contract's DNS rules.
const EXPECTED_TEAMS_DESTINATIONS: readonly NetworkDestinationRule[] = [
  dns("botframework.com", "exact"),
  dns("botframework.com", "subdomains"),
  dns("smba.trafficmanager.net", "exact"),
  dns("smba.trafficmanager.net", "subdomains"),
  dns("login.microsoftonline.com", "exact"),
  dns("graph.microsoft.com", "exact"),
];

const ruleKey = (rule: NetworkDestinationRule) => JSON.stringify(rule);
const ruleSet = (rules: readonly NetworkDestinationRule[]) =>
  new Set(normalizeNetworkDestinationRules(rules).map(ruleKey));

test("the Teams Channel Driver declares the Microsoft Bot Framework egress destinations", () => {
  const driver = new TeamsChannelDriver();
  const rules = driver.enableRouting();

  // Every declared destination is a DNS rule on TCP 443 (no IP/CIDR, no other port): the runtime
  // reaches Bot Framework, Entra sign-in and Graph over HTTPS only.
  for (const rule of rules) {
    assert.equal(rule.destination.kind, "dns");
    assert.deepEqual(rule.ports, [443]);
  }

  // The declaration is valid Channel Driver output and is a supported channel destination set
  // (deployment admission runs exactly these two checks on the resolved routing).
  const normalized = normalizeNetworkDestinationRules(rules);
  assert.doesNotThrow(() => requireSupportedChannelDestinations(normalized));

  // It admits exactly the Bot Framework host set the old slack-proxy patch allowed.
  assert.deepEqual(ruleSet(rules), ruleSet(EXPECTED_TEAMS_DESTINATIONS));
});

test("channel routing resolves the msteams provider to the Teams driver's destinations", () => {
  const driver = new TeamsChannelDriver();
  const requirements = resolveChannelRouting(["msteams"], [{ provider: "msteams", driver }]);

  assert.deepEqual(requirements.providers, ["msteams"]);
  assert.deepEqual(requirements.drivers, [
    { id: "msteams-channel", implementation: "oae/msteams-channel" },
  ]);
  assert.deepEqual(
    new Set(requirements.destinations.map(ruleKey)),
    ruleSet(EXPECTED_TEAMS_DESTINATIONS),
  );
  // Admission accepts the resolved destinations unchanged.
  assert.doesNotThrow(() => requireSupportedChannelDestinations(requirements.destinations));
});

test("channel routing merges Teams beside Slack without losing either provider's destinations", () => {
  const installed = [
    { provider: "slack", driver: new SlackChannelDriver() },
    { provider: "msteams", driver: new TeamsChannelDriver() },
  ];
  const requirements = resolveChannelRouting(["msteams", "slack"], installed);

  // Providers come back sorted; both drivers resolve.
  assert.deepEqual(requirements.providers, ["msteams", "slack"]);
  assert.deepEqual([...requirements.drivers].map((entry) => entry.id).sort(), [
    "msteams-channel",
    "slack-channel",
  ]);

  const resolved = new Set(requirements.destinations.map(ruleKey));
  const slackDestinations = ruleSet(new SlackChannelDriver().enableRouting());
  for (const key of ruleSet(EXPECTED_TEAMS_DESTINATIONS)) {
    assert.ok(resolved.has(key), `missing Teams destination ${key}`);
  }
  for (const key of slackDestinations) {
    assert.ok(resolved.has(key), `missing Slack destination ${key}`);
  }
  // No destination is invented beyond the two providers' declarations.
  assert.equal(resolved.size, ruleSet(EXPECTED_TEAMS_DESTINATIONS).size + slackDestinations.size);
});

test("the Teams Channel Driver satisfies the Channel Driver contract", async () => {
  const driver: ChannelDriver = new TeamsChannelDriver();
  assert.equal(driver.capability, "channel");
  assert.equal(typeof driver.enableRouting, "function");
  assert.equal(typeof driver.lookupDirectory, "function");
  // Teams credentials are operator-managed (no live directory service is wired into OAE), so the
  // driver declares no validateCredentials and lookupDirectory reports unavailable rather than
  // contacting Microsoft. The OCC "channel" selection driver stays Slack.
  assert.equal(driver.validateCredentials, undefined);
  await assert.rejects(
    () => driver.lookupDirectory({ token: "x", kind: "users" }),
    (error: unknown) => {
      assert.equal((error as { name?: string }).name, "ChannelDirectoryError");
      assert.equal((error as { reason?: string }).reason, "unavailable");
      return true;
    },
  );
});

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
