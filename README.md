# Furqan

A word-focused Qur'an reading app. Next.js 14 (App Router), MySQL/Prisma (`furqan_app`), static Quran JSON (`public/quran/`), NextAuth (Google/GitHub), next-intl (ar/en), Tailwind/shadcn.

## Architecture at a glance

| Layer | Purpose | Env var / Source | Client / Loader |
|---|---|---|---|
| Static Quran JSON | Read-only Qur'an content & per-edition layouts | `public/quran/` (`npm run generate:quran`) | `app/lib/quran/static-data.ts` |
| `furqan_app` MySQL | User/interaction data (local port `3308`) | `APP_DATABASE_URL` | `appPrisma` (`app/utils/db.ts`) |

## Local setup

1. **Environment** — copy the template and fill in the secrets (`NEXTAUTH_SECRET` via `openssl rand -base64 32`, OAuth creds):
   ```bash
   cp .env.example .env.local
   ```
   Optionally `cp compose.env.example .env` to override docker-compose defaults (ports/credentials).

2. **Database** — start MySQL (`furqan_app` on `:3308`) + phpMyAdmin (`http://localhost:8081`):
   ```bash
   docker compose up -d
   ```

3. **Install deps** — `postinstall` generates `@/app/generated/app-client`:
   ```bash
   npm install
   ```

4. **App schema** — apply versioned migrations to `furqan_app`:
   ```bash
   dotenv -e .env.local -- npx prisma migrate deploy --schema prisma/app/schema.prisma
   ```

5. **Run** the dev server on [http://localhost:3000](http://localhost:3000):
   ```bash
   npm run dev
   ```

## Commands

```bash
npm run dev                  # dev server (port 3000)
npm run build                # prisma migrate deploy + production build
npm run lint                 # ESLint
npm run type-check           # TypeScript type-check
npm test                     # Vitest unit tests
npm run prisma-generate      # regenerate app Prisma client
npm run app-migrate-dev      # create & apply furqan_app migration
npm run app-studio           # Prisma Studio for furqan_app
npm run generate:quran       # regenerate static Quran JSON from QDC API (DB-free)
npm run extract-translations # sync i18n keys
```

## Documentation

- Active architectural decisions: [`docs/architecture/DECISIONS.md`](docs/architecture/DECISIONS.md)
- ADR history: [`docs/architecture/adr/`](docs/architecture/adr/)
- Standards (API, components, database, i18n, styling): [`docs/standards/`](docs/standards/)
- Task plans: [`docs/plans/`](docs/plans/)
