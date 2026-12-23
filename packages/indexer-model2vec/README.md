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
pnpm run convert minishlab/blink-multilingual-64M 6107aafa513a61d25f7604a2f392f1c0caeca0c9 ./models/multilingual
pnpm run convert minishlab/blink-8M ba7762055430a762ddaa820f27ce1595a8832783 ./models/english
```

The result is `manifest.json`, the vocabulary and the table of vectors, in files of at most 25 MB
(what Cloudflare takes as an asset). blink-multilingual-64M goes from 256 MB to
67 MB, and blink-8M from 31 MB to 8 MB.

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
const model = await openModel(httpSource("https://example.com/models/multilingual/"));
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

const model = await openModel(folderSource("./models/multilingual"));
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
  from two small models cut from potion-base-8M and blink-multilingual-64M (`test/fixtures/`), in
  Node.js, in workerd, and in a browser when the machine has Chrome or Chromium. The whole blink
  models were compared once on 1,899 texts in 15 languages: every cosine was above 0.9999.
  Vectors are kept as 8-bit integers with one scale for each token.
- **Memory.** The vocabulary is read at once and the vectors in pages of 64 KB, as texts need them;
  `cacheBytes` (16 MB) bounds the pages kept. In Node.js 24, `pnpm run measure <folder>`, with
  blocks of about 800 characters whose words come from all over the vocabulary:

  | Model                  | Tokens  | Files | Open   | 1,000 blocks | Memory after |
  | ---------------------- | ------- | ----- | ------ | ------------ | ------------ |
  | blink-multilingual-64M | 250,000 | 67 MB | 130 ms | 0.4 s        | 44 MB        |
  | blink-8M               | 30,000  | 8 MB  | 20 ms  | 0.4 s        | 11 MB        |

- **Models it reads.** Those with a BERT tokenizer (WordPiece), such as blink-8M,
  blink-multilingual-64M and potion-base-8M. `convertModel` refuses any other with an error that
  names the tokenizer's parts, such as `This tokenizer is not supported: Unigram, …` for
  potion-multilingual-128M.
- **Dependencies.** `@statewalker/indexer-api`, for the `EmbedFn` type only.

## License

MIT
