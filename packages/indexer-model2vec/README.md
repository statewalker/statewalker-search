# @statewalker/indexer-model2vec

## What it is

Text embeddings from [model2vec](https://github.com/MinishLab/model2vec) models, in plain
TypeScript. It gives an `EmbedFn` for vector sub-indexes, so that indexing and search by meaning
work with no language model, no network service and no native code: in Node.js, in a browser and in
Cloudflare's runtime (workerd).

## Why it exists

A vector sub-index takes embeddings, and something has to make them. A language model behind an
address costs money, needs the network and sees the texts. A model2vec model is a table with one
vector for each token: a text's embedding is the average of its tokens' vectors. That is a lookup,
so it runs where the index runs.

It suits short texts and search beside full text. It doesn't see the order of words, so "dog bites
man" and "man bites dog" have the same vector.

## How to use

```sh
pnpm add @statewalker/indexer-model2vec
```

| Entry                                    | What it gives                                                       |
| ---------------------------------------- | ------------------------------------------------------------------- |
| `@statewalker/indexer-model2vec`         | `openModel(source)`, `embedFn(model)`                               |
| `@statewalker/indexer-model2vec/node`    | `folderSource(dir)`: a model in a folder                            |
| `@statewalker/indexer-model2vec/convert` | `convertModel(published)`: a published model as the files read here |

**Convert a model once.** In a clone of this repository, give a Hugging Face name and the commit to
take, or a folder that holds `config.json`, `tokenizer.json` and `model.safetensors`:

```sh
pnpm run convert minishlab/potion-base-8M <commit> ./models/potion-base-8M
```

The result is `manifest.json`, the vocabulary and the table of vectors, in files of at most 25 MB
(what Cloudflare takes as an asset). potion-base-8M goes from 30 MB to 7.9 MB.

**Open it where it is.** `openModel` takes a `ModelSource`, one function that reads a file or a part
of it. Over HTTP:

```ts
import { type ModelSource, openModel } from "@statewalker/indexer-model2vec";

const httpSource = (base: string): ModelSource => ({
  async read(file, range) {
    const headers: HeadersInit = range
      ? { range: `bytes=${range.offset}-${range.offset + range.length - 1}` }
      : {};
    const res = await fetch(new URL(file, base), { headers });
    if (!res.ok) throw new Error(`${file}: ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // a server that ignores ranges answers 200 with the whole file
    return range && res.status === 200
      ? bytes.subarray(range.offset, range.offset + range.length)
      : bytes;
  },
});
const model = await openModel(httpSource("https://example.com/models/potion-base-8M/"));
```

**Name the model in the index.** Vectors of two models can't be compared. `model.id` holds the name
and the revision: give it as the sub-index's `model`, and index again when it changes.

## Examples

Words and meaning in one index, in one process:

```ts
import { newNodeSqliteDb } from "@statewalker/db-sqlite-node";
import { newFullTextAccess, setFullTextConfig } from "@statewalker/indexer-fulltext";
import { embedFn, openModel } from "@statewalker/indexer-model2vec";
import { folderSource } from "@statewalker/indexer-model2vec/node";
import {
  createSqliteIndexer,
  newSqliteFullTextProvider,
  newSqliteVectorProvider,
} from "@statewalker/indexer-sqlite";
import { newVectorAccess, setVectorConfig } from "@statewalker/indexer-vector";

const model = await openModel(folderSource("./models/potion-base-8M"));
const embed = embedFn(model);

const indexer = await createSqliteIndexer({
  db: await newNodeSqliteDb({ path: "./search.sqlite" }),
  providers: [newSqliteFullTextProvider(), newSqliteVectorProvider()],
});
const params = { name: "notes" };
setFullTextConfig(params, "text", { language: "en" });
setVectorConfig(params, "meaning", { dimensionality: model.dimensionality, model: model.id });
const index = await indexer.createIndex(params);
const text = newFullTextAccess("text");
const meaning = newVectorAccess("meaning");

const block = { path: "/undo.md" as const, blockId: "1" };
const content = "Undo a mistake after deleting text.";
await text.get(index).addDocument([{ ...block, content }]);
await meaning.get(index).addDocument([{ ...block, embedding: await embed(content) }]);

const query = "take back what I erased";
const request = { topK: 10 };
text.setQuery(request, { queries: [query] });
meaning.setQuery(request, { embeddings: [await embed(query)] });
for await (const { path } of index.search(request)) console.log(path);
```

A text can have no vector: an empty one, or one whose every token is unknown to the model.
`model.embed(text)` answers `undefined` for it, and an `EmbedFn` fails with `NoKnownTokenError`.
Leave such a block out of the vector sub-index; full text still finds it.

## Internals

- **Same vectors as the Python library.** The tests compare with vectors made by model2vec 0.13.0
  from a small model cut from potion-base-8M (`test/fixtures/tiny.json`), in Node.js, in workerd,
  and in a browser when the machine has Chrome or Chromium. Vectors are kept as 8-bit integers with
  one scale for each token.
- **Memory.** The vocabulary is read at once and the vectors in pages of 64 KB, as texts need them;
  `cacheBytes` bounds the pages kept. With potion-base-8M (29,528 tokens, 256 dimensions) in
  Node.js 24: open in about 20 ms with 2.3 MB, then 1,000 blocks of about 800 characters in 0.55 s
  with 10.3 MB in all, or in 2 s with 7.3 MB when `cacheBytes` is 1 MB. `pnpm run measure <folder>`
  measures a model.
- **Models it reads.** Those with a BERT tokenizer (WordPiece); checked with potion-base-8M.
  `convertModel` refuses any other with an error that names the tokenizer's parts, such as
  `This tokenizer is not supported: Unigram, …`. The multilingual models are among those refused.
- **Dependencies.** `@statewalker/indexer-api`, for the `EmbedFn` type only.

## License

MIT
