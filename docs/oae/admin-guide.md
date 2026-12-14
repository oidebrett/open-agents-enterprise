# Open Agents Enterprise — administrator guide

How an administrator runs OAE day to day: people and access, Agents and their models, how people
reach their Agents (browser, phone, desktop), and channels such as Microsoft Teams. Everything here
is done in the browser, under your own sign-in, so OCE checks and audits it as you. A server shell
is only for the platform operator (installs, upgrades, break-glass).

Design background: [edge-design.md](edge-design.md) (access), [claude-harness.md](claude-harness.md)
(Claude Code), [teams.md](teams.md) (Microsoft Teams).

## 1. The pieces

| Address                                     | What it is                                                          | Who uses it                       |
| ------------------------------------------- | ------------------------------------------------------------------- | --------------------------------- |
| `https://<console host>/console/`           | The OCE console: Agents, Configurations, Secrets, People            | Administrators                    |
| `https://auth.agents.<console host>/apps`   | "My apps": a person's Agents, and their phone / desktop connections | Everyone                          |
| `https://agent-<id>.agents.<console host>/` | One Agent's own web UI (OpenClaw Control UI or Hermes dashboard)    | People granted that Agent         |
| Your SSO provider (Keycloak, Entra ID, …)   | Who people are                                                      | Administrators manage users there |

Two kinds of sign-in:

- **Recovery administrator**: the email and password from installation
  (`/root/oce-access.txt` on the server). Password sign-in always works for this one account, even
  when SSO is down. Keep the password safe.
- **Everyone else**: **SSO** ("Continue with SSO" on the console, or any Agent address). People
  exist in your SSO directory; OAE never creates SSO users.

## 2. Add a person

1. **Create them in your SSO directory** (for Keycloak: the realm's _Users → Add user_, with a
   verified email). OAE's directory client can only read users, never create them.
2. In the console open the **Agent → Access** tab. The **People** card lists who can use it.
3. Enter their **email**, choose a level and select **Give access**:
   - **User**: chat with the Agent in its web UI and connect their own apps.
   - **Operator**: also change and redeploy the Agent, and approve devices in its UI.
4. Access takes effect within about a minute (the edge syncs every minute). An Operator grant
   redeploys the Agent once so its gateway admits them. A page of the Agent's UI that was already
   open keeps its old access until it reconnects: once the redeploy has finished, reload it (the
   Devices page otherwise still says "this browser needs approval to change them").
5. Send them `https://auth.agents.<console host>/apps`. After signing in they see their Agents
   with links to each web UI.

To remove someone, select **Remove access** on their row. Their browser sessions and connected apps
stop working within a minute.

If the People card says the directory is unavailable, the installation has no read-only directory
client (see section 8); the platform operator can still grant with `oae-user` (break-glass).

## 3. Create an Agent

Console → **Agents → Create Agent**. Choose a **Provider**, then a **Harness**:

| Provider                               | Harness         | What runs                                                        |
| -------------------------------------- | --------------- | ---------------------------------------------------------------- |
| OpenAI                                 | **Codex**       | OpenAI's Codex agent in its own Pod (Dedicated)                  |
| OpenAI / Anthropic / OpenAI-compatible | **OpenClaw**    | OpenClaw's own agent loop with that model (Embedded)             |
| Anthropic                              | **Claude Code** | OpenClaw's gateway with every turn run by Claude Code (Embedded) |
| OpenAI / Anthropic / OpenAI-compatible | **Hermes**      | Hermes Agent (Embedded)                                          |

- **Model credential**: paste the key (it becomes a static **Credential Source**, held by
  TokenService), or pick an existing one. Each Agent may use only the Sources granted to it; the
  console grants the one you pick.
- **OpenAI-compatible**: any HTTPS endpoint ending in `/v1` (a model gateway, NVIDIA, a
  self-hosted server). Its key is sent only to that host.
- **Claude Code with a Claude subscription** (personal Agents only): instead of an Anthropic API
  key, the person may paste a token from `claude setup-token` (it starts `sk-ant-oat`). The Agent
  then uses that person's Claude plan, so it must stay **one person's** Agent: the People card
  refuses a second person, and the edge refuses everyone if two are ever granted. Use API keys for
  shared Agents.
- **Execution mode**: Embedded runs the agent inside its gateway Pod; Dedicated (Codex) runs it in
  a separate Pod. Anthropic, OpenAI-compatible, Claude Code and Hermes are Embedded.

Then **Deploy** with **Development mode** selected. Every OAE Agent kind is Embedded, and since
OCE retired Namespace Secrets (upstream #8236) it refuses an Embedded deploy without that opt-in:
tools inside an Embedded gateway can read its startup credentials, so use keys you can revoke.
Every deploy is a new immutable version; the Agent page shows its status and logs.

## 4. How people reach their Agents

- **Browser**: the Agent's address (from `/apps`, or **Open Agent** on its console page). They sign
  in with SSO and land in the Agent's own UI as themselves.
- **OpenClaw mobile app**: at `/apps` the person chooses **Connect the mobile app**, then scans
  the QR code in the OpenClaw app (Settings → Gateway) within the minutes shown. The phone pairs on
  its own with limited access (chat and phone features, never administration). Each code works
  once and for one Agent.
- **Hermes Desktop**: at `/apps` the person chooses **Connect Hermes Desktop** and copies the URL
  and session token into Hermes Desktop **Settings → Gateways → Saved connections** (choose
  **Session token**, not Sign in; the Primary gateway form offers only an identity-provider
  sign-in).
- Each person can see and **Disconnect** their apps at `/apps`. Removing their access stops their
  apps too.

Operators approve extra device requests (for example a phone asking to act as a node, shown as
**Approval needed**) in the Agent's own UI, **Settings → Devices**. A User sees the requests but
cannot approve them; after making someone an Operator, wait for the Agent's redeploy and reload its
page before they approve. The phone keeps working for chat meanwhile; only its device features
(camera, location, notifications, …) wait for the approval.

## 5. Channels: Microsoft Teams

Teams works for OpenClaw (Embedded and Dedicated) and Hermes Agents.

**In Microsoft Azure** (once per bot):

1. _Create a resource_ → **Azure Bot**: pricing **F0** (free), type **Single Tenant**, _Create new
   Microsoft App ID_.
2. _Settings → Configuration_: note the **Microsoft App ID** and **App Tenant ID**.
3. _Manage Password → Certificates & secrets → New client secret_: copy the **Value** (shown once).

**In the console**, Agent → **Configuration → Channels → Microsoft Teams**:

1. Enable it; enter the App ID and Tenant ID.
2. **Teams app password**: create a Credential Source with the client secret value (or pick one).
3. **Direct messages**: _Anyone in the bot's tenant_, _only listed Entra user IDs_, _pairing_
   (approve each new person in the Agent), or _disabled_.
4. Save, then **Deploy** the new version (Development mode).
5. Copy the **messaging endpoint** the card shows (`https://agent-…/api/messages`) into the Azure
   Bot's _Settings → Configuration → Messaging endpoint_, and Apply.

**Test**: the Azure Bot's **Test in Web Chat** (OpenClaw answers there; Hermes answers only in the
Teams app). **In Teams**: add the _Microsoft Teams_ channel to the Azure Bot and install the bot
for your users. That needs a Microsoft 365 licence that includes Teams and custom apps allowed by
your Teams administrator (Teams admin center → Teams apps).

The messaging endpoint is the only address on an Agent that skips SSO: Microsoft cannot sign in,
so the Teams plugin checks Microsoft's signature on every request instead.

## 6. Channels: Slack

Agent → **Configuration → Channels → Slack** (Socket Mode). Slack needs a **Dedicated** Agent
(Codex). Create a Slack app with Socket Mode, then bind its app token and bot token as Credential
Sources on the card and choose channels and people. See the OCE guide `docs/guides/integrations/slack.md`.

## 7. Day-to-day checks

- **Who did what**: OCE's audit log names the person who made each change; the platform's own
  background sync appears as a service principal.
- **An Agent will not start**: Agent page → status and logs. Common causes: a wrong or out-of-credit
  model key, or the Namespace's Pod quota (stop Agents you do not use).
- **Someone cannot open an Agent**: check the People card, wait a minute for the sync, and check
  they exist (and are enabled) in your SSO directory.
- **Teams does not answer**: the bot's messaging endpoint must be the one on the Teams card, and
  the Agent's version with Teams must be deployed.

## 8. Single sign-on: Keycloak, and your company login (Entra ID)

Single sign-on is optional. Without it only the recovery administrator signs in (password), and
people, `/apps` and the People card are unavailable. With it, everyone signs in through a
**Keycloak realm**, which can itself hand sign-in to your company's identity provider.

**When deploying with manidae-cloud**, the Open Agents Enterprise form has a **Single sign-on**
choice. Pick **Keycloak** and fill in:

| Field                                   | Value                                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Keycloak Realm URL                      | `https://<keycloak host>/realms/<realm>` (HTTPS, port 443)                                                   |
| Sign-In Button Name                     | Shown as "Continue with …" (default: SSO)                                                                    |
| Console Client ID / Secret              | Confidential client, redirect `https://<console host>/api/auth/providers/oidc/callback`                      |
| Edge Client ID / Secret                 | Confidential client, redirect `https://auth.agents.<console host>/callback`                                  |
| Directory Client ID / Secret (optional) | Service-account-only client with `realm-management` → `view-users`, so the People card finds people by email |

The form checks these before creating the server; the secrets are stored write-only.

**Step by step** (installing Keycloak, the realm and clients by script or by hand, every form
value, users): [`deploy/oae/central-sso/README.md`](../../deploy/oae/central-sso/README.md); company
logins (Entra ID, Google, Okta): [`sso-providers.md`](sso-providers.md).

**Creating the realm and clients.** On the machine that runs Keycloak (Docker container
`oae-sso-keycloak-1`, admin login in `~/.config/oae-sso/keycloak.env`), run
`deploy/oae/central-sso/oae-realm.sh <realm> https://<console host>`. It creates the realm and the
three clients with the settings OCE requires (confidential, standard flow only, PKCE S256, RS256
ID tokens, no direct grants) and writes each client's issuer, ID and secret to
`~/.config/oae-sso/<realm>-client.json`, `-edge-client.json` and `-directory-client.json`: copy
those values into the form. By hand, mirror those settings in _Clients → Create client_, and for
the directory client enable only _Service accounts_ and assign `realm-management` → `view-users`.

**Your company login through Keycloak (Microsoft Entra ID, Google, Okta, …).** OAE only ever talks
to Keycloak, so nothing changes on the OAE side: add the company login to the realm as an identity
provider, step by step in [`sso-providers.md`](sso-providers.md). On a managed appliance, when it is
the only one, people go straight to it (the login theme skips Keycloak's page). Keycloak creates
each person at their first sign-in, so ask people to sign in once before you give them Agents.

## 9. For the platform operator

These need a server shell and are not part of daily administration.

- **Installation**: manidae-cloud's _Open Agents Enterprise_ package; single sign-on as in
  section 8.
- **Break-glass** (SSO down): `oae-user add <email> <sso subject>`,
  `oae-user grant <email> <agent> [user|operator]`, `oae-user list`. Changes are made as the
  recovery administrator.
- **Recovery password lost**: OCE's `auth-maintain reset-recovery-password`
  (`docs/guides/deploy/auth-maintenance.md`; stops the API for a minute).
- **Changing the Agent runtime image**: render the profile, `helm upgrade`, **and** update the
  `occ-installation-startup` Secret from the rendered `installation.yaml`, then restart the API and
  worker; redeploy Agents to pick it up.
