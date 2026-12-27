// OAE: upstream's Microsoft Teams editor (./teams.mts), on Embedded Agents too.
//
// OAE runs Teams on Embedded Agents (OpenClaw, Claude Code, Hermes) with the gateway's own direct
// egress (EMBEDDED_DIRECT_CHANNELS in drivers/compute/kubernetes/configuration-rules.ts), so the
// Channels card must not refuse Teams there. Upstream's editor is used as is; this layer only
// marks it `embedded` and adds the Agent's Bot Framework messaging endpoint when the OAE edge can
// name it (docs/oae/teams.md). It replaced OAE's own editor (channels/msteams.mts) when upstream
// added Teams for Dedicated Agents (#7771).
import { element } from "../dom.mjs";
import type { ChannelDrawerContext, ChannelProvider } from "./shared-ui.mjs";
import { teams } from "./teams.mjs";

type TeamsConfig = Parameters<(typeof teams)["appendFields"]>[1];

function appendEndpoint(body: HTMLFormElement, context: ChannelDrawerContext) {
  const endpoint = element(
    "p",
    { className: "hint", id: "msteams-endpoint" },
    "In your Azure Bot (Settings → Configuration), set the Messaging endpoint to this Agent's address followed by /api/messages.",
  );
  body.append(endpoint);
  void context.messagingEndpoint?.().then(
    (url) => {
      if (url) {
        endpoint.replaceChildren(
          "In your Azure Bot (Settings → Configuration), set the Messaging endpoint to ",
          element("code", {}, url),
          ". Microsoft calls it without signing in; the plugin verifies Microsoft's signed token on every request.",
        );
      }
    },
    () => {},
  );
}

export const oaeTeams = {
  ...teams,
  embedded: true,
  appendFields(body: HTMLFormElement, config: TeamsConfig, context: ChannelDrawerContext) {
    teams.appendFields(body, config, context);
    appendEndpoint(body, context);
  },
} satisfies ChannelProvider<TeamsConfig>;
