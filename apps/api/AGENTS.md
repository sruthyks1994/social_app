# AGENTS.md

Gather's backend: a NestJS 12 modular monolith on PostgreSQL + PostGIS. Read `README.md` for how it is laid out and `../../docs/architecture/overview.md` for why.

## NestJS 12

This app's version of NestJS is likely newer than what you know. https://docs.nestjs.com/llms.txt indexes its documentation, with a markdown page per chapter.

Nest's packages are ESM only, and this project is ESM too: relative imports end in `.js`, `__dirname` doesn't exist (use `import.meta.dirname`), and tests run on Vitest, so mocks are `vi.fn()`, not `jest.fn()`.

## Project conventions

- **Dependency injection uses explicit `@Inject(Token)`** on every constructor parameter. Scripts run through `tsx`/esbuild, which doesn't emit decorator metadata, so implicit type-based injection would break the seed script.
- **Module boundaries:** a module writes only to its own Postgres schema. To read another domain, use that module's exported service or a view it publishes in `db/migrations`. `messaging` and `notifications` never add foreign keys into other schemas.
- **SQL:** write queries with Drizzle's `sql` template (values become bind parameters — never interpolate strings with `sql.raw`). Use `rows()` / `one()` from `platform/db/database.ts`. Alias columns to camelCase in SQL.
- **Transactions:** inside `db.transaction(tx => …)` every query must use `tx`, never `this.db` — the embedded database is a single connection and would deadlock. Throwing inside a transaction rolls it back; commit security responses (like revoking sessions) before throwing.
- **Side effects** (notifications, sockets, push) go through `enqueue(tx, event, payload)` in `platform/outbox/outbox.ts`, not inline. Handlers must be idempotent.
- **Validation:** `@Body(new Zod(schema))` with `.strict()` schemas. Errors use `{ error, message, issues? }`.
- **Privacy rules:** never return phone numbers, birth year, raw coordinates or verification provider data from user-facing endpoints. Snap every stored person position with `snapToGrid`; return distances to people with `distanceBucket`.
- **Migrations:** add a new numbered file in `db/migrations`; never edit one that has shipped.

## Testing

`npm run test:all` runs unit tests (`src/**/*.spec.ts`) and the e2e suite (`test/*.e2e-spec.ts`, whole app on an in-memory PGlite). Cover the behaviour you change with focused tests. Also run `npm run typecheck` and `npm run lint`.
