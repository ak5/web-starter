# Connect an MCP client

MCP is optional. The web and admin portals each serve `/mcp` and issue OAuth
credentials for their own URL. Use your regular account on the web portal or
your admin account on the admin portal.

## Install in this checkout

For local development, start the MCP-enabled stack:

```sh
AK5_MCP_LOCAL=1 nice -n 10 pnpm dev:auto
```

Copy the [example Codex config](../../.codex/config.example.toml) to
`.codex/config.toml`. If you already have one, merge the two
`mcp_servers` sections into it. Set the URLs using the web and admin ports
from `.env.dev-slot`. Use `127.0.0.1` for local OAuth. For a hosted
environment with MCP enabled, use its web and admin HTTPS URLs ending
in `/mcp` instead. Keep only the roles you use.

Open this repository as a trusted Codex project. From its root, check and
authorize the servers you configured:

```sh
codex mcp list
codex mcp login starter-user
codex mcp login starter-admin
```

Codex reads `.codex/config.toml` only in trusted projects. Git ignores the
checkout-specific config and OAuth credentials are managed by Codex. Use
separate browser profiles for the two local roles because loopback cookies
share a host. If the dev slot changes, update the URLs and authorize the new
endpoints. See [Codex project configuration](https://developers.openai.com/codex/config-basic).

Follow the browser sign-in and consent prompts. **Read only** lets users see
their items and admins see system health. **Read and operate** also lets users
create items and admins update their own display name and email invitations to
regular users, even when public registration is closed. Existing admin clients
must reconnect to approve invitation access. Access tokens last an
hour and refresh grants last 30 days. Use **Disconnect MCP clients** in the
portal's password settings to revoke its grants. KV changes can take time to
propagate.

## Hosted setup

Create a separate Workers KV namespace for each environment where MCP should
run. Set `MCP_OAUTH_KV_NAMESPACE_ID` in that GitHub deployment environment and
use the normal hosted development and production promotion workflows. Leave the
variable unset to disable MCP. PR previews leave MCP disabled. Keep query
redaction enabled and avoid logging OAuth headers and bodies.

## Optional global installation

To use the same servers across projects, add them to your user configuration
with the CLI. Substitute your actual hosted URLs:

```sh
codex mcp add starter-user --url https://www.example.com/mcp
codex mcp add starter-admin --url https://admin.example.com/mcp
```

Use different names for global and project entries if they point to different
environments.
