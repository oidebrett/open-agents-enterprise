// OAE: harnesses that run as their own embedded Gateway workload (Hermes, Claude Gateway; OAE.md).
// Upstream delivers an embedded Gateway's static model Source and Configuration bindings at
// startup through the Worker (`gatewayStartupCredentials`, #8194) and recognises only OpenClaw as an
// embedded Gateway. These harnesses take the same path, so admission, the Worker and the Compute
// Driver treat them alike; their OAE drivers read the resolved values (oae-startup-credentials.ts).
export const OAE_EMBEDDED_GATEWAY_HARNESS_IDS: readonly string[] = ["hermes", "claude-gateway"];

export function isOaeEmbeddedGatewayHarness(id: string | undefined): boolean {
  return id !== undefined && OAE_EMBEDDED_GATEWAY_HARNESS_IDS.includes(id);
}
