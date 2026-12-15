// OAE: Hermes and Claude Gateway take their model key and Configuration bindings (e.g. the Teams
// app password) from the values the Worker resolves for an embedded Gateway at startup
// (`gatewayStartupCredentials`, upstream #8194), the same delivery embedded OpenClaw uses. Upstream
// retired Namespace Secrets (#8236), so these drivers no longer read a Kubernetes Secret by reference.
// These Agents are Embedded OpenClaw revisions to OCE (oae-runtime.ts), so the Worker resolves them.
import type { ComputeRevisionContext } from "@openclaw-enterprise/contracts";

const RESOLVE_TIMEOUT_MS = 60_000;

/**
 * The startup credentials by environment name, base64-encoded as Secret data. `modelEnvironment`
 * names the model key's destination; it must not collide with a Configuration binding.
 */
export async function resolveOaeStartupCredentials(
  context: ComputeRevisionContext | undefined,
  modelEnvironment: string,
  fail: (message: string) => Error,
): Promise<Record<string, string>> {
  const delivery = context?.gatewayStartupCredentials;
  if (delivery === undefined) {
    throw fail(
      "This Agent needs its model key from a ready static Credential Source (Harness authentication).",
    );
  }
  const resolved = await delivery.resolve(
    AbortSignal.timeout(RESOLVE_TIMEOUT_MS),
    modelEnvironment,
  );
  const out: Record<string, string> = {};
  for (const [name, item] of Object.entries(resolved)) {
    if (typeof item?.value !== "string" || item.value.length === 0) {
      throw fail(`The credential for ${name} has no value.`);
    }
    out[name] = Buffer.from(item.value).toString("base64");
  }
  if (out[modelEnvironment] === undefined) {
    throw fail("The model key was not delivered.");
  }
  return out;
}
