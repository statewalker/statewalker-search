# @statewalker/indexer-vector

## What it is

The vector (embedding) modality for `@statewalker/indexer-api`: the sub-index types (`VectorIndex`, `VectorBlock`, `VectorQuery`, `VectorResult`), the `VectorProvider` interface that backends implement, config helpers for `CreateIndexParams`, and `newVectorAccess(name)`, a typed handle bound to one sub-index name. The modality type string is `"vector"` (`VECTOR_TYPE`).

## Why it exists

The kernel addresses sub-indexes by name and stores queries and results as `unknown`. This package adds the vector types and a handle that reads and writes the sub-index, its config, its sub-query and its sub-result under one name. Several vector sub-indexes (for example content embeddings and summary embeddings, or two embedding models) can coexist on one index.

## How to use

```sh
pnpm add @statewalker/indexer-vector
```

One entry point, `@statewalker/indexer-vector`. Platform-neutral.

- `setVectorConfig(params, name, { dimensionality, model, metadata? })` before `indexer.createIndex(params)`.
- `newVectorAccess(name)` returns `{ name, get, tryGet, setConfig, getConfig, setQuery, getQuery, getResult }`.

## Examples

```ts
import { newVectorAccess, setVectorConfig } from "@statewalker/indexer-vector";

const params = { name: "docs" };
setVectorConfig(params, "semantic", { dimensionality: 384, model: "all-MiniLM-L6-v2" });
const index = await indexer.createIndex(params);

const vec = newVectorAccess("semantic");
await vec
  .get(index)
  .addDocument([{ path: "/docs/a", blockId: "1", embedding: await embed("hello world") }]);

const request = { topK: 10 };
vec.setQuery(request, { embeddings: [await embed("hello")], topK: 50 });
for await (const r of index.search(request)) {
  console.log(r.path, r.blockId, "rrf:", r.score, "cosine:", vec.getResult(r)?.score);
}
```

Implement a provider in a backend:

```ts
import { VECTOR_TYPE, type VectorProvider } from "@statewalker/indexer-vector";

export const myProvider: VectorProvider = {
  type: VECTOR_TYPE,
  create: (config) => new MyVectorIndex(config), // must implement VectorIndex
};
```

## Internals

- `setVectorConfig` writes `params.subIndexes[name] = { type: "vector", ...config }`.
- `VectorBlock.embedding` and `VectorQuery.embeddings` are `Float32Array`. Their length must equal `dimensionality`; all current backends throw `Expected dimensionality 384, got 768` (with your numbers) on `addDocument` and on `search` otherwise.
- **Block `metadata` is kept only in memory.** `MemVectorIndex` (the in-memory backends) stores `VectorBlock.metadata` and returns it from `getDocumentsBlocks`; DuckDB, PGlite and SQLite store only the path, block id and embedding, so `getDocumentsBlocks` returns blocks without `metadata`. Keep per-block metadata in a full-text sub-index or your own store when you use a SQL backend.
- `VectorQuery` is `{ embeddings, topK?, paths? }`. With several embeddings, every current backend keeps each block's best similarity across them (not a sum). `topK` here is what the sub-index uses (the top-level `topK` only cuts the fused list). Without `paths`, the sub-query gets the top-level `paths`.
- **A zero query vector has no direction.** Cosine similarity is undefined for it, and backends differ: the in-memory index and SQLite score every block 0, DuckDB scores -1. Do not search with an all-zero embedding.
- `VectorResult` is `{ path, blockId, score }` with a similarity score (cosine in all current backends).
- `model` is stored with the sub-index so a caller can detect that saved vectors came from another model and reinitialise the sub-index (`indexer.getIndex(name, { subIndexes: { semantic: { type: "vector", ... } } })`).
- Dependencies: `@statewalker/indexer-api` only.

## License

MIT
