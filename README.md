# Makerverse

Makerverse is the SunShade Systems phygital commerce service. It helps makers sell limited physical goods, run timed drops, reserve stock, operate a vendor booth console, and send drop alert email.

## Documentation

The Fumadocs-ready documentation set lives in [`docs/`](docs/):

- [`docs/index.mdx`](docs/index.mdx) — plain-language overview, environments, capabilities, and system neighbors.
- [`docs/architecture.mdx`](docs/architecture.mdx) — data flows, schema contracts, API endpoints, authentication rules, and off-limits boundaries.
- [`docs/setup.mdx`](docs/setup.mdx) — zero-secret setup, environment variables, and verification commands.
- [`docs/meta.json`](docs/meta.json) — sidebar ordering for the mounted documentation portal.

## Quick start

Use Node.js 22. From the repository root in PowerShell:

```powershell
npm ci
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

Open `http://localhost:3000`. The default `.env.example` uses zero-secret offline mock mode.

## Verification

Before opening a pull request, run:

```powershell
npx tsc --noEmit
npm run lint
npm test
npm run build
```

Target pull requests at `staging`. Do not add SQL migrations to this repository; schema migrations belong in `sunshade-db-platform`.
