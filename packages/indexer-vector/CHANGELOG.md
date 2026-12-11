# @statewalker/indexer-vector

## 0.1.7

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: README.md, dist/access.d.ts, dist/access.d.ts.map, dist/access.js, dist/config.d.ts, 9 more
- Updated dependencies
  - @statewalker/indexer-api@0.1.6

## 0.1.6

### Patch Changes

- Release of the changes since the last published version:
  - @statewalker/indexer-api ^0.1.4 -> ^0.1.5

## 0.1.5

### Patch Changes

- 1fc38ec: Internal refactor, no behaviour change: the SQL full-text and vector retrievers share one block-table module; the `idx_*` table names (unchanged) come from one set of helpers; the DuckDB and PGlite dialects share the embedding literal, the ISO-639-1 language map and the path-filter/`topK` SQL assembly; the full-text, vector and n-gram access handles are thin wrappers over one generic factory. New additive exports: `newSubIndexAccess`, `SubIndexAccess`, `SubIndexAccessOptions` (`@statewalker/indexer-api`); `sqlDocsTableName`, `sqlFtsTableName`, `sqlVectorTableName`, `sqlVectorIndexName`, `sqlSubIndexPrefix`, `buildSearchFilterSql`, `SearchFilterSql`, `embeddingToLiteral`, `ISO_639_1_LANGUAGE_NAMES` (`@statewalker/indexer-core`).
- bfee517: Index-level `metadata` from `createIndex` is saved in the manifest by both indexer builders and by indexer-sqlite, so `getIndex(name).metadata` and `getIndexNames()` return it after a reopen or reload. The indexer-vector README documents that SQL backends do not store per-block `metadata`.
- 665c112: RRF no longer gives the top-rank bonus to items of zero- or negative-weight lists, and returns nothing for a negative `topK`. SQLite sub-indexes throw after `close()` on every read and report a wrong-size query embedding with the shared `Expected dimensionality` error. The modality access handles' `get` throws (and `tryGet` returns `undefined`) when the named binding is of another type, as documented.
- Updated dependencies [1fc38ec]
- Updated dependencies [32b213c]
  - @statewalker/indexer-api@0.1.4

## 0.1.4

### Patch Changes

- Release of the changes since the last published version:
  - files changed: dist/access.js, dist/access.js.map, src/access.ts

## 0.1.3

### Patch Changes

- Release of the changes since the last published version:
  - files changed: README.md
- Updated dependencies
  - @statewalker/indexer-api@0.1.3

## 0.1.2

### Patch Changes

- Release of the changes since the last published version:
  - files changed: README.md
- Updated dependencies
  - @statewalker/indexer-api@0.1.2
