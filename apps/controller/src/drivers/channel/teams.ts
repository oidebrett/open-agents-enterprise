// OAE: Microsoft Teams Channel Driver (OpenClaw's msteams plugin, Bot Framework).
//
// RFC-0044 replaced the bundled Slack proxy's host allowance with per-Agent Envoy channel egress
// driven by each Channel Driver's `enableRouting()`. OAE's Teams-on-Dedicated-Agents feature used
// to patch `slack-proxy.mjs` to admit the Microsoft Bot Framework hosts (fork commit e195013b,
// now gone with the file). This driver re-homes that allowance onto upstream's contract: a Channel
// Driver registered for the `msteams` provider whose `enableRouting()` declares the Bot Framework /
// Teams destinations the runtime reaches.
//
// It is read-only and declarative. OAE's Teams console editor
// (`apps/controller/src/console/channels/msteams.mts`) enters the bot's App ID, Tenant ID and the
// MSTEAMS_APP_PASSWORD Secret binding by hand; there is no Microsoft directory picker, so this
// driver declares no `validateCredentials` (Teams readiness is operator-managed, next to the model
// key) and its `lookupDirectory` answers `unavailable`. It is a bundled `drivers.channel`
// selection (`msteams-channel`, drivers/channel/index.ts), so OCC's deploy admission, which refuses
// a channel with no installed Driver, admits Teams Agents. The appPassword Secret binding is still enforced generically by
// `requireChannelSecretBindings` (CHANNEL_SECRET_INPUTS.msteams). docs/oae/teams.md
import type {
  ChannelDirectoryLookupInput,
  ChannelDirectoryResult,
  ChannelDriver,
  ErrorDetail,
  JSONSchema,
  NetworkDestinationRule,
} from "@openclaw-enterprise/contracts";
import { ChannelDirectoryError } from "@openclaw-enterprise/occ";
import { deepFreeze } from "@openclaw-enterprise/utils";

// Closed and empty, like Slack's: Teams has no settings and no directory lookup fields yet.
const EMPTY_SCHEMA: JSONSchema = deepFreeze({
  type: "object",
  additionalProperties: false,
  properties: {},
});

// The hosts the deleted slack-proxy.mjs patch (fork commit e195013b) admitted for Microsoft Teams,
// expressed as the Channel Driver contract's DNS destination rules (no wildcards): Bot Framework's
// token and connector services, Microsoft Entra sign-in and Microsoft Graph, each on TCP 443.
//   - botframework.com (exact + subdomains): covers login.botframework.com and api.botframework.com
//   - smba.trafficmanager.net (exact + subdomains): the regional Bot Connector service URLs
//   - login.microsoftonline.com (exact): Microsoft Entra OAuth token endpoint
//   - graph.microsoft.com (exact): Microsoft Graph
const SUBDOMAIN_HOSTS: readonly string[] = ["botframework.com", "smba.trafficmanager.net"];
const EXACT_HOSTS: readonly string[] = [
  "botframework.com",
  "smba.trafficmanager.net",
  "login.microsoftonline.com",
  "graph.microsoft.com",
];

/** A declarative Channel Driver for Microsoft Teams (Bot Framework) egress. */
export class TeamsChannelDriver implements ChannelDriver {
  readonly capability = "channel" as const;
  readonly id = "msteams-channel";
  readonly implementation = "oae/msteams-channel";

  /** `drivers.channel[].configuration` for `msteams-channel` has no settings. */
  static readonly configurationSchema: JSONSchema = EMPTY_SCHEMA;

  static validateConfiguration(): readonly ErrorDetail[] {
    return [];
  }

  /** No Teams directory lookup is wired, so `context` accepts no fields. */
  directoryContextSchema(): JSONSchema {
    return EMPTY_SCHEMA;
  }

  enableRouting(): readonly NetworkDestinationRule[] {
    return [
      ...EXACT_HOSTS.map((name): NetworkDestinationRule => ({
        destination: { kind: "dns" as const, name, match: "exact" as const },
        ports: [443],
      })),
      ...SUBDOMAIN_HOSTS.map((name): NetworkDestinationRule => ({
        destination: { kind: "dns" as const, name, match: "subdomains" as const },
        ports: [443],
      })),
    ];
  }

  // Teams has no runtime directory service wired into OAE: the console editor takes Microsoft Entra
  // user object IDs by hand, so a lookup naming `msteams` gets `unavailable`; the contract requires
  // the method to exist.
  async lookupDirectory(_input: ChannelDirectoryLookupInput): Promise<ChannelDirectoryResult> {
    throw new ChannelDirectoryError("unavailable");
  }
}
