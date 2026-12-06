# Sign in with your company login (Microsoft, Google, Okta, …)

OAE always signs people in through its own Keycloak (realm `oae` on a managed appliance; see
[`sso-design.md`](sso-design.md)). To let people use their existing company account instead of a
Keycloak password, add that company login to Keycloak once. Nothing in OAE changes: the console,
`/apps`, every Agent's own page and the Claude Gateway all sign in through Keycloak, so they all pick
it up.

When exactly one company login is set up, people never see Keycloak: the appliance's login theme
(`oae`, installed by `oae-keycloak-bundle`) sends them straight to it. With two or more, Keycloak shows
one button per login.

This takes about ten minutes per provider and needs an administrator of the company's identity
provider. Throughout, `<host>` is the console host (`<server name>.<managed domain>`).

## Before you start

1. **Open the Keycloak admin console to yourself.** It is closed to the internet by default. On the
   manidae deployment page, open the **Keycloak admin** card, add your own IP address (for example
   `203.0.113.7/32`) and save; the same card shows the admin address
   (`https://keycloak.<host>/admin/`) and its sign-in (user `admin`). Close it again when you finish.
2. Sign in, and choose realm **`oae`** from the realm list at the top left. Never change realm
   `master`.

Each provider below has two halves: register OAE with the provider, and add the provider in
Keycloak. The provider needs OAE's **redirect URI**, which has this form:

```
https://keycloak.<host>/realms/oae/broker/<alias>/endpoint
```

**Copy it from Keycloak rather than typing it.** Start adding the provider in Keycloak first (the
_Add_ form for the provider type), fill in the **alias**, and copy the read-only **Redirect URI**
field at the top of that form into the provider's app registration; then finish both halves. The
managed domain differs between appliances (for example `nemoclaw.dpdns.org` and
`nemoclaw2.dpdns.org`), so a URI built by hand from an older appliance's address is the most common
cause of a failed first sign-in.

## Microsoft Entra ID (Microsoft 365, Azure)

**In the Microsoft Entra admin center** (entra.microsoft.com), as a tenant administrator:

1. _App registrations → New registration_.
   - Name: for example `OAE (<server name>)`.
   - Supported account types: **Accounts in this organizational directory only** (single tenant).
   - Redirect URI: **Web**, the Redirect URI copied from Keycloak (alias `entra`):
     `https://keycloak.<host>/realms/oae/broker/entra/endpoint`.
2. On the app's _Overview_, note the **Application (client) ID** and the **Directory (tenant) ID**.
3. _Certificates & secrets → New client secret_; note its **Value** right away (shown once; not the
   Secret ID). Note its expiry date: sign-in stops when it expires.
4. _API permissions → Add a permission → Microsoft Graph → Delegated_: `openid`, `profile`, `email`
   (`User.Read` is already there), then **Grant admin consent**.
5. Optional, to choose who may sign in: _Enterprise applications_ → the same app → _Properties_ →
   **Assignment required = Yes**, then _Users and groups_ → add the people or groups.

One app registration can serve several appliances: add each one's redirect URI under
_Authentication → Web_.

**In Keycloak**, realm `oae`:

1. _Identity providers → **OpenID Connect v1.0**_. Do not pick _Microsoft_: it uses Microsoft's
   multi-tenant sign-in, which lets any Microsoft account in, personal ones included.
   - Alias: **`entra`**. Display name: `Microsoft`.
   - Discovery endpoint:
     `https://login.microsoftonline.com/<tenant id>/v2.0/.well-known/openid-configuration`
   - Client authentication: **Client secret sent as post**; client ID and secret from above.
   - _Add_.
2. On the provider's settings: _Scopes_ `openid profile email`, **Trust email** on. Optional:
   _Prompt_ **select_account** so Microsoft shows its account chooser each time (otherwise someone
   already signed in to Microsoft goes straight through). _Save_.
3. _Mappers → Add mapper_: name `email from sign-in name`, type **Attribute Importer**, claim
   `preferred_username`, user attribute `email`, sync mode **Force**. Entra only sends `email` for
   people with a mailbox; their sign-in name is always there.

## Google (Google Workspace)

**In the Google Cloud console** (console.cloud.google.com), in a project owned by your Workspace:

1. _APIs & Services → OAuth consent screen_: user type **Internal** (only your Workspace's people),
   app name `OAE`, your support email. No extra scopes are needed.
2. _APIs & Services → Credentials → Create credentials → OAuth client ID_:
   - Application type: **Web application**.
   - Authorized redirect URI: the Redirect URI copied from Keycloak (alias `google`):
     `https://keycloak.<host>/realms/oae/broker/google/endpoint`.
3. Note the **Client ID** and **Client secret**.

**In Keycloak**, realm `oae`:

1. _Identity providers → **Google**_.
   - Alias: **`google`** (the default).
   - Client ID and client secret from above.
   - **Hosted domain**: your Workspace domain (for example `example.com`), so only accounts of that
     domain are accepted, even if the consent screen were later made External.
   - _Add_.
2. **Trust email** on (Google verifies addresses). Optional: _Prompt_ **select_account** for the
   account chooser. _Save_.

Google always sends a verified `email`, so no mapper is needed.

## Any other OpenID Connect provider (Okta, Auth0, Ping, Keycloak, …)

**At the provider:** create a **web** (confidential) OIDC application with the authorization-code
flow, redirect URI `https://keycloak.<host>/realms/oae/broker/<alias>/endpoint`, scopes `openid`,
`profile` and `email`. Note its client ID, client secret and issuer (or discovery URL). Assign the
people or groups who may sign in.

**In Keycloak**, realm `oae`: _Identity providers → **OpenID Connect v1.0**_, the alias you chose, the
discovery endpoint (`<issuer>/.well-known/openid-configuration`), the client ID and secret, client
authentication as the provider expects (usually _Client secret sent as post_ or _as basic auth_).
Turn **Trust email** on only if the provider verifies email addresses. If its ID token has no
`email` claim, add an _Attribute Importer_ mapper from the claim that holds it.

SAML providers work too: _Identity providers → SAML v2.0_, with the same alias rule.

## Check it

1. Open `https://auth.agents.<host>/apps` in a private window. You should land on the company login
   (or on Keycloak's page with one button per login, if you added more than one), then on "My apps".
2. Keycloak creates the person's account at that first sign-in. Only then can the console's
   **People** card find them by email: ask people to sign in once before you give them Agents.
3. Signing in grants nothing by itself. Give people Agents in the console (_Agent → Access →
   People_); see [`admin-guide.md`](admin-guide.md). To use the **console** itself with their company
   login, an administrator links an OAE account to them (`oae-user add`, admin guide).
4. Close the Keycloak admin console again (the **Keycloak admin** card).

## Do not

- **Do not set the Identity Provider Redirector on the realm's browser flow** (the common Keycloak
  advice for "skip the login page"). The Claude Gateway's device page only lets its form redirect to
  Keycloak, so a redirect on to the company login is silently dropped by the browser and _Continue_
  does nothing. The login theme already skips the page in a way that works everywhere.
- **Do not use a provider that admits everyone** (Entra's _Microsoft_ provider type, a Google
  consent screen of type External without a hosted domain) unless that is intended: anyone who can
  sign in there gets a Keycloak account, though still no Agent until you grant one.
- **Do not edit realm `master`**, or the clients OAE created (`oae-console`, `oae-edge`,
  `oae-edge-directory`, `oae-claude-clients`, `oae-claude-*`): the platform owns them and resets
  them when it reinstalls Keycloak.

## Troubleshooting

- **Sign-in returns to the login page with an error**: the message names the cause. A redirect URI
  mismatch at the provider (`AADSTS50011`, Google `redirect_uri_mismatch`) means the alias or host in
  the registered URI differs from Keycloak's: the error quotes the URI Keycloak sent, so register
  exactly that one (check the managed domain, for example `nemoclaw2` versus `nemoclaw`). Entra can
  take a minute to apply a changed URI.
- **The provider's page says the account is not allowed** (`AADSTS50105`, Google "org_internal"): the
  person is not assigned to the app, or is outside the Workspace.
- **Signed in automatically without being asked**: the provider remembered the person. Set _Prompt_
  to `select_account`, or sign out of the provider; Keycloak also remembers a sign-in for up to 10
  hours (`https://keycloak.<host>/realms/oae/protocol/openid-connect/logout` ends it).
- **The console says "Could not sign in"**: the person has no linked OAE account; see _Check it_,
  step 3. People who only use Agents should go to `/apps`.
