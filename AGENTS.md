<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Makerverse agent rules

## Required reading

Read `docs/architecture.mdx` before changing API routes, server actions, data access, authentication, email automation, or cart holds. Read `docs/setup.mdx` before changing environment variables or verification commands.

## Non-negotiables

1. Do not create or edit `.sql` migrations in this repository. Schema migrations, database functions, views, triggers, and Row-Level Security policies belong only in `sunshade-db-platform`.
2. Every Supabase query or mutation must check the returned `{ error }` before using data or reporting success.
3. Never expose `SUPABASE_SERVICE_ROLE_KEY`, webhook secrets, cron secrets, NFC keys, or real personal data to browser code, logs, Git, or documentation examples.
4. Do not invent runtime metrics, seed fake production data, or hardcode machine-specific filesystem paths.
5. Mock data is allowed only outside production when `NEXT_PUBLIC_USE_MOCKS=true`. `MAKERVERSE_OFFLINE_MOCKS=1` and `NEXT_PUBLIC_OFFLINE_MOCKS=1` disable live Supabase clients for zero-secret local development, but they do not independently enable mock data. New data-access paths must keep successful empty database results empty; the current vendor-schedule exception is documented in `docs/architecture.mdx`.
6. Never trust client-supplied user IDs, shopper session headers, email ownership, or `user_metadata` roles as proof of identity or privilege.
7. Administrative authorization must use a configured service/admin credential or Supabase Auth plus `app_metadata.role` values `admin` or `service_role`.
8. Shopper demand signals and hold mutations must follow the server-side identity rules in `lib/auth/shopperAuth.ts`.
9. Direct shopper-side `cart_holds` mutations are forbidden. Holds go through the server Redis reservation path and service-side ledger writes.
10. `GET /api/unsubscribe` must remain read-only. Subscription deactivation belongs only in the explicit POST path.
11. Pull requests should target `staging`.
12. Documentation-only passes may write only `docs/**`, root Markdown files, and `.env.example`.

## Verification baseline

Run these commands before opening a pull request:

```powershell
npx tsc --noEmit
npm run lint
npm test
npm run build
```

Run `npm run dod:ui` as well when changing UI behavior or accessibility-sensitive components.
