# Pinha Book API

The backend for the Pinha Book cloud (paid sync and book storage), the store
receipts and the first-party analytics. Fastify 5, Postgres 17, Drizzle ORM,
Zod, jose, and Node's native type stripping (`--experimental-strip-types`).
Same tools and conventions as `C:\www\Bardofolk\bardofolk-api`.

It serves the desktop app (`../src`, Electron), the mobile app (`../mobile`,
Expo), the future web reader, and the backoffice (`../backoffice`).

## Language

**Code is written in English, always — a hard rule from the product owner.**
Variables, functions, types, files, folders, tables, columns, enum values,
JSON fields, URL paths and CSS classes: never Portuguese. **Portuguese stays in the comments** and in
`userMessage`, which is content. The apps localize by `code` (pt, en, es);
`userMessage` is only the fallback.

Comments explain *why*, not *what*.

## Product rules are not invented here

They live in `../docs/CONTA-E-ASSINATURA.md` and
`../docs/DADOS-E-RASTREAMENTO.md`, and the privacy promise in
`../PRIVACIDADE.md`. A rule, schema, event or retention change updates those
documents and `README.md` **in the same delivery**.

## Structure

- `src/server.ts` — builds the Fastify instance. `src/main.ts` only listens.
- `src/routes/` — HTTP only: parse with Zod, authorize, call a module, shape
  the reply. No query in a route.
- `src/modules/` — business rules. Every function takes the database first.
- `src/auth/` — providers, sessions, the Apple web flow, the backoffice door.
- `src/stores/` — receipt verification per store. They return a
  `VerifiedPurchase`; only `modules/entitlements.ts` writes `entitlement`.
- `src/storage/` — bytes on disk and signed URLs. Nothing else touches files.
- `src/analytics/` — `events.ts` is the closed list (plain data, copied by the
  apps), `ingest.ts` the guards, `retention.ts` the rollup and partition drop.
- `src/db/schema.ts` — the single schema. `events` is partitioned by month in
  the hand-edited migration `0000`; Drizzle only knows its columns.

## Coding rules

1. **No personal data where it does not need to be.** No names. Email only
   encrypted (`lib/crypto.ts`) and as an HMAC. The backoffice sees pseudonyms.
   Analytics props are enums, ranged ints or booleans. The only text is the
   `title` and `author` of `book_reading_updated`, and events about someone's
   reading (`requiresAccount`) need a session and the account's consent.
2. **Every backoffice action leaves a trail**, reads included: `recordAdminAudit`
   in the same transaction when there is one.
3. **Never trust the client for money or identity.** Entitlements come only
   from a store-verified purchase; `user_id` on events comes only from the
   session; social profiles only from a verified ID token.
4. **Errors are `DomainError`** with a stable `code`. Responses go through `ok()`.
5. **Secrets come from `src/env.ts`**, validated at boot. Never read
   `process.env` elsewhere. Never log a token, a receipt, a body or a URL query.
6. **Correlated subqueries inside a Drizzle `sql` template do not correlate**
   (Bardofolk rule 8). Write the table aliases by hand.
7. **Never put a `Date` inside a raw `sql` template**; and cast numeric params
   in date arithmetic (`current_date - ${n}::int`), or Postgres reads
   `date - date`.
8. **Every job is repeatable.** It runs on every instance, every hour. Club
   notices leave right away through `jobs/pushLoop.ts`, woken by `notify()`;
   never poll the database on a short timer, production sleeps when idle.
9. **Ids are `z.guid()`, never `z.uuid()`.** Zod 4's `uuid()` refuses ids outside
   RFC 9562 that Zod 3 accepted. Every array in a request body has a `.max()`:
   Zod checks it before the items, so an oversized list costs one error.
10. **Drizzle errors carry the query values.** Never log `err.message` of a
    database failure: log `{ err }` (the server serializer cleans it) or
    `unwrapDbError(err)`, from `lib/dbErrors.ts`. Postgres `code` is there too.

## Tests

`npm test` runs module tests against the real Postgres, in series, plus route
tests through `app.inject`. `src/test/setup.ts` switches the process to
`NODE_ENV=test`, swaps the Apple root for the test chain in
`src/stores/fixtures/`, and enables local Google/Apple keys
(`useTestProviderKeys` refuses outside tests).

A new module ships with its test file. For every security guard, break the
code once on purpose and confirm its test fails.

## Commands

```sh
npm run env:local
npm run db:up
npm run db:migrate
npm run db:seed -- --demo
npm run dev
npm run typecheck
npm test
npm run smoke      # HTTP smoke test, 35 steps
```

## Before anything real

Accounts, keys, domains, store products, prices and deploys belong to the
product owner. Stop and ask before creating or using any of them.
