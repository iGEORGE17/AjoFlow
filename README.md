# Turborepo starter

This Turborepo starter is maintained by the Turborepo core team.

## Using this example

Run the following command:

```sh
npx create-turbo@latest
```

## What's inside?

This Turborepo includes the following packages/apps:

### Apps and Packages

- `docs`: a [Next.js](https://nextjs.org/) app
- `web`: another [Next.js](https://nextjs.org/) app
- `@repo/ui`: a stub React component library shared by both `web` and `docs` applications
- `@repo/eslint-config`: `eslint` configurations (includes `@next/eslint-plugin-next` and `eslint-config-prettier`)
- `@repo/typescript-config`: `tsconfig.json`s used throughout the monorepo

Each package/app is 100% [TypeScript](https://www.typescriptlang.org/).

## Local PostgreSQL

All apps read a single `.env` file at the repo root. Start the database and create the schema:

```sh
docker compose up -d postgres
pnpm --filter server db:migrate
```

Start the API with `pnpm --filter server dev`. The server reads the database settings from `.env`; Compose uses the same settings for PostgreSQL. The database data is stored in a named Docker volume.

## Database (Drizzle ORM)

The server uses [Drizzle ORM](https://orm.drizzle.team). The schema lives in `apps/server/src/database/schema.ts`; SQL migrations generated from it live in `apps/server/drizzle`. The server never changes the schema on startup.

Run these from `apps/server` (or with `pnpm --filter server ...`):

| Command | What it does |
| --- | --- |
| `pnpm db:migrate` | Apply pending migrations |
| `pnpm db:generate --name <change_name>` | Generate a SQL migration from changes to `schema.ts` |
| `pnpm db:generate:custom --name <change_name>` | Create an empty SQL migration to write by hand |
| `pnpm db:check` | Check the migration folder for conflicts |

To change the schema: edit `schema.ts`, run `db:generate`, review the SQL it wrote to `drizzle/`, then `db:migrate`. Commit the schema change and the generated files together. Migrations only go forward; to undo one, write a new migration.

Every table must call `.enableRLS()` in `schema.ts`, because Supabase exposes the `public` schema through its Data API using the public publishable key. `test/schema.spec.ts` fails if a table is missing it. The server connects as the table owner and is not affected by RLS.

Money columns hold integer kobo as `bigint` and are strings in TypeScript and in API responses.

### Tests

```sh
pnpm --filter server test       # unit tests, no database needed
pnpm --filter server test:e2e   # end-to-end API tests, needs local Postgres
```

The end-to-end tests in `apps/server/test/e2e` boot the real API against a throwaway database per test file (created on your local Postgres, migrated, and dropped afterwards). Start Postgres first with `docker compose up -d postgres`. They only connect through the `DB_*` settings, never `DATABASE_URL`, and refuse a non-local `DB_HOST`. Every response is also checked for password hashes. CI runs both suites on pull requests.

### Production (Supabase)

The [Database migrations workflow](.github/workflows/database-migrations.yml) handles this:

- **Pull requests** that touch `apps/server`: fails if `schema.ts` changed without a generated migration, applies every migration to an empty Postgres, and runs the server tests.
- **Pushes to `main`**: after those checks pass, applies pending migrations to production. Runs never overlap: the workflow queues them, and the migration script holds a Postgres advisory lock.

One-time setup: in GitHub, go to Settings > Environments, create `production`, and add a `DATABASE_URL` secret with the Supabase **Session pooler** string (port 5432). Optionally add `DB_SSL_CA`, and add yourself as a required reviewer so migrations wait for approval.

Vercel deploys the same push in parallel, so new code can go live slightly before its migration finishes. Keep migrations backward compatible: add columns and tables first, and remove old ones in a later release.

To apply migrations by hand instead:

```sh
cd apps/server
DATABASE_URL='postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres' pnpm db:migrate
```

Use the Supabase **Session pooler** string (port 5432) for migrations; the advisory lock needs a stable connection. The app itself uses the Transaction pooler (port 6543), set as `DATABASE_URL` in the Vercel server environment.

### Billing (Paystack)

Workspace plans (Starter, Professional, Business) are set in `apps/server/src/billing/plans.ts`: monthly price, running circles and members per circle. Starter is free; paid plans are bought a month at a time through Paystack and fall back to Starter when they run out. Limits apply to new things only: opening a circle or adding members past the plan. Circles already running carry on.

Billing is off until the server has a Paystack secret key. Without it, the Subscription page shows the plans and says online payment isn't set up. To switch it on, in the Vercel **server** environment:

- `PAYSTACK_SECRET_KEY`: from Paystack's dashboard, Settings > API Keys & Webhooks. Use the test key (`sk_test_…`) first; card payments then use Paystack's test cards.
- In the same Paystack page, set the **Webhook URL** to `https://<your-domain>/api/v1/billing/paystack/webhook`. The plan also switches on when the organizer returns from checkout, so the webhook is a backstop for anyone who closes the tab after paying.

A plan only switches on after the server confirms the charge with Paystack (or receives it through the signed webhook) for exactly the plan's price.

### Help & support

Support requests sent from Help & support are stored in AjoFlow; the person who sent one sees replies there and in Notifications. Set these in the Vercel **server** environment:

- `SUPPORT_ADMIN_EMAILS`: comma-separated emails of AjoFlow's support team. Those accounts get a Support inbox (`/help/inbox`) to read, reply to and resolve everyone's requests, and are notified of new ones. Their replies are signed "AjoFlow Support".
- `SUPPORT_EMAIL` and `SUPPORT_WHATSAPP` (e.g. `+234 800 000 0000`): shown on the page as ways to reach support. Each is hidden until it's set.

### Sign-in protection and password reset

Five wrong passwords for one account within 15 minutes pause sign-in for that account until the window passes; a successful sign-in or a password reset clears the count. Wrong current passwords while signed in (changing the password, deactivating) are limited the same way, and an account can be sent three reset emails an hour. Limits are counted per account in the database (`auth_attempts`), not per IP: requests reach the API through the web app's proxy, so many people can share an address.

"Forgot password?" emails a one-time link that expires after an hour (only its hash is stored); using it signs out every session. It's switched off, with the page pointing people to support instead, until these are set in the Vercel **server** environment:

- `RESEND_API_KEY`: from [Resend](https://resend.com), after verifying the domain you send from.
- `EMAIL_FROM`: e.g. `AjoFlow <no-reply@yourdomain.com>`, on that verified domain.
- `APP_URL`: the web app's address, e.g. `https://ajoflow.example.com`. Reset links are built from it, never from the request.

Accounts that signed up with only a phone number can't get a reset email; support can help them.

### Utilities

This Turborepo has some additional tools already setup for you:

- [TypeScript](https://www.typescriptlang.org/) for static type checking
- [ESLint](https://eslint.org/) for code linting
- [Prettier](https://prettier.io) for code formatting

### Build

To build all apps and packages, run the following command:

With [global `turbo`](https://turborepo.dev/docs/getting-started/installation#global-installation) installed (recommended):

```sh
cd my-turborepo
turbo build
```

Without global `turbo`, use your package manager:

```sh
cd my-turborepo
npx turbo build
pnpm exec turbo build
pnpm exec turbo build
```

You can build a specific package by using a [filter](https://turborepo.dev/docs/crafting-your-repository/running-tasks#using-filters):

With [global `turbo`](https://turborepo.dev/docs/getting-started/installation#global-installation) installed:

```sh
turbo build --filter=docs
```

Without global `turbo`:

```sh
npx turbo build --filter=docs
pnpm exec turbo build --filter=docs
pnpm exec turbo build --filter=docs
```

### Develop

To develop all apps and packages, run the following command:

With [global `turbo`](https://turborepo.dev/docs/getting-started/installation#global-installation) installed (recommended):

```sh
cd my-turborepo
turbo dev
```

Without global `turbo`, use your package manager:

```sh
cd my-turborepo
npx turbo dev
pnpm exec turbo dev
pnpm exec turbo dev
```

You can develop a specific package by using a [filter](https://turborepo.dev/docs/crafting-your-repository/running-tasks#using-filters):

With [global `turbo`](https://turborepo.dev/docs/getting-started/installation#global-installation) installed:

```sh
turbo dev --filter=web
```

Without global `turbo`:

```sh
npx turbo dev --filter=web
pnpm exec turbo dev --filter=web
pnpm exec turbo dev --filter=web
```

### Remote Caching

> [!TIP]
> Vercel Remote Cache is free for all plans. Get started today at [vercel.com](https://vercel.com/signup?utm_source=remote-cache-sdk&utm_campaign=free_remote_cache).

Turborepo can use a technique known as [Remote Caching](https://turborepo.dev/docs/core-concepts/remote-caching) to share cache artifacts across machines, enabling you to share build caches with your team and CI/CD pipelines.

By default, Turborepo will cache locally. To enable Remote Caching you will need an account with Vercel. If you don't have an account you can [create one](https://vercel.com/signup?utm_source=turborepo-examples), then enter the following commands:

With [global `turbo`](https://turborepo.dev/docs/getting-started/installation#global-installation) installed (recommended):

```sh
cd my-turborepo
turbo login
```

Without global `turbo`, use your package manager:

```sh
cd my-turborepo
npx turbo login
pnpm exec turbo login
pnpm exec turbo login
```

This will authenticate the Turborepo CLI with your [Vercel account](https://vercel.com/docs/concepts/personal-accounts/overview).

Next, you can link your Turborepo to your Remote Cache by running the following command from the root of your Turborepo:

With [global `turbo`](https://turborepo.dev/docs/getting-started/installation#global-installation) installed:

```sh
turbo link
```

Without global `turbo`:

```sh
npx turbo link
pnpm exec turbo link
pnpm exec turbo link
```

## Useful Links

Learn more about the power of Turborepo:

- [Tasks](https://turborepo.dev/docs/crafting-your-repository/running-tasks)
- [Caching](https://turborepo.dev/docs/crafting-your-repository/caching)
- [Remote Caching](https://turborepo.dev/docs/core-concepts/remote-caching)
- [Filtering](https://turborepo.dev/docs/crafting-your-repository/running-tasks#using-filters)
- [Configuration Options](https://turborepo.dev/docs/reference/configuration)
- [CLI Usage](https://turborepo.dev/docs/reference/command-line-reference)
