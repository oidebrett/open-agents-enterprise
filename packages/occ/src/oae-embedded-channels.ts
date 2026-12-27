// OAE: Microsoft Teams on Embedded Agents (docs/oae/teams.md).
//
// An Embedded gateway serves Teams with its own direct egress, and its Teams app password is a
// Credential Source binding delivered with the model key. Upstream's deployment check for channel
// Source bindings assumes a Dedicated channel workload; since upstream's Teams Channel Driver
// validates that binding (#7771), the check also reaches Embedded Teams Agents. This predicate
// is the one place it admits them: every enabled channel must run without the channel runtime.
import type { OpenClawConfigurationDocument } from "@openclaw-enterprise/contracts";

import { enabledChannelEntries } from "./channel-secret-bindings.ts";

/** Mirrors EMBEDDED_DIRECT_CHANNELS in apps/controller/src/drivers/compute/kubernetes/configuration-rules.ts. */
export const OAE_EMBEDDED_DIRECT_CHANNELS: readonly string[] = ["msteams"];

/** Whether an Embedded Agent's channel Source bindings serve only direct-egress channels. */
export function oaeEmbeddedChannelSources(
  executionMode: string,
  values: Readonly<OpenClawConfigurationDocument>,
): boolean {
  if (executionMode !== "embedded") {
    return false;
  }
  const providers = enabledChannelEntries(values);
  return (
    providers.length > 0 &&
    providers.every((provider) => OAE_EMBEDDED_DIRECT_CHANNELS.includes(provider))
  );
}
