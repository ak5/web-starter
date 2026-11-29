# ak5-web

## Project options

<!-- PROFILE -->

## Local setup

Review the mise configuration before trusting it.

    mise trust
    mise install
    pnpm install --frozen-lockfile
    pnpm dev:init
    pnpm db:migrate
    pnpm create:admin admin@example.test adminname '<local-password>'
    pnpm dev:auto

Read the URLs in .env.dev-slot. Sign in to the admin portal and use **Users → Invite** to create your first user. See docs/development/setup.md for details and docs/development/start-project.md for adopting starter fixes.

Public registration is invite-only unless REGISTRATION_MODE=open. See docs/operations for configuring hosted email, MCP, and private attachments when deploying to Cloudflare.

For Codex, [configure MCP per checkout](docs/operations/codex-mcp.md#install-in-this-checkout).
