// OAE: which OAE workload serves an Agent. Hermes and Claude Gateway Agents are Embedded OpenClaw
// revisions to OCE (harness "openclaw", like Claude Code's `claude-cli`), so upstream's admission,
// credential delivery and database constraints apply to them unchanged; the model policy's
// `agentRuntime.id` selects the OAE workload (packages/occ/src/configured-harness.ts maps it).
import type { AgentRevision, OpenClawConfigurationDocument } from "@openclaw-enterprise/contracts";

/** The `agentRuntime.id` the Configuration's primary model selects, if any. */
export function selectedAgentRuntime(
  configuration: Readonly<OpenClawConfigurationDocument> | undefined,
): string | undefined {
  const defaults = (configuration?.agents as { defaults?: Record<string, unknown> } | undefined)
    ?.defaults;
  const selected = defaults?.model;
  const primary =
    typeof selected === "string"
      ? selected
      : (selected as { primary?: unknown } | undefined)?.primary;
  if (typeof primary !== "string") {
    return undefined;
  }
  const policy = (
    defaults?.models as Record<string, { agentRuntime?: { id?: unknown } }> | undefined
  )?.[primary];
  const id = policy?.agentRuntime?.id;
  return typeof id === "string" ? id : undefined;
}

/**
 * Whether an Embedded revision runs the OAE workload `runtime`. A revision admitted before OAE
 * moved onto the OpenClaw harness named the workload as its harness id; both are recognised.
 */
export function isOaeRuntimeRevision(
  revision: Pick<AgentRevision, "harness" | "configuration">,
  runtime: string,
): boolean {
  if (revision.harness?.id === runtime) {
    return true;
  }
  return (
    revision.harness?.id === "openclaw" &&
    revision.harness.mode === "embedded" &&
    selectedAgentRuntime(revision.configuration) === runtime
  );
}
