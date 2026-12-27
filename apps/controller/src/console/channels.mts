// OAE: upstream's Teams editor, also on Embedded Agents (docs/oae/teams.md).
import { oaeTeams } from "./channels/oae-teams.mjs";
import { slack } from "./channels/slack.mjs";
import { renderChannelSection } from "./channels/shared-ui.mjs";

export const CHANNEL_PROVIDERS = [slack, oaeTeams];

export function renderChannels(options: Parameters<typeof renderChannelSection>[0]) {
  return renderChannelSection(options, CHANNEL_PROVIDERS);
}
