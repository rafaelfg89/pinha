# Pinha Book backoffice

The internal panel: Vite 8, React 19, TypeScript, React Router, plain CSS,
oxlint. Same conventions as `C:\www\Bardofolk\bardofolk-backoffice`. It reads
the API's `/v1/admin/*` routes and nothing else.

## Language

**Code is written in English, always — a hard rule from the product owner.**
Components, functions, variables, types, files, CSS classes and URL paths
(`/retention`, `/users`…) are never Portuguese. Portuguese stays only in
comments and on-screen copy.

## Rules

1. **Every API call goes through `src/lib/`.** A `fetch` inside a screen is a
   duplicated contract. Types in `src/lib/metrics.ts` mirror
   `../api/src/modules/metrics.ts`; change both in the same delivery.
2. **No personal data on screen.** People appear as pseudonyms (`L-XXXXXX`),
   books as formats. The only exception is B07 (Leitura): titles, aggregated,
   and only with the minimum number of readers the API enforces. Opening an
   account, exporting and deleting are admin-only and audited by the API — the
   screen says so.
3. **Charts follow the data-viz rules**: series colors from the validated
   reference palette in `tokens.css` (brand colors are for chrome only), one
   axis, thin marks, hover tooltip on every mark, direct labels, and a
   "Ver como tabela" under every chart.
4. **Product rules live in `../docs/DADOS-E-RASTREAMENTO.md`** (screens
   B01–B07). Do not invent a metric; add it to the document first.

## Commands

```sh
npm run dev        # http://localhost:5174 (API on :3340)
npm run typecheck
npm run lint
npm test
```

Verify screens in the browser, not by reading the file back.
