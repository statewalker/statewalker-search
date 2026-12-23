// Words and meaning in one index, with nothing outside the process: the README's example.

import { newNodeSqliteDb } from "@statewalker/db-sqlite-node";
import { newFullTextAccess, setFullTextConfig } from "@statewalker/indexer-fulltext";
import {
  createSqliteIndexer,
  newSqliteFullTextProvider,
  newSqliteVectorProvider,
} from "@statewalker/indexer-sqlite";
import { newVectorAccess, setVectorConfig } from "@statewalker/indexer-vector";
import { expect, it } from "vitest";
import { convertModel } from "../src/convert.js";
import { embedFn, openModel } from "../src/index.js";
import { type Fixture, memorySource, published } from "./checks.js";
import fixture from "./fixtures/tiny.json" with { type: "json" };

it("indexes and finds blocks by words and by meaning", async () => {
  const { files } = await convertModel(published(fixture as unknown as Fixture));
  const model = await openModel(memorySource(files).source);
  const embed = embedFn(model);
  const db = await newNodeSqliteDb({ path: ":memory:" });
  const indexer = await createSqliteIndexer({
    db,
    providers: [newSqliteFullTextProvider(), newSqliteVectorProvider()],
  });
  const params = { name: "notes" };
  setFullTextConfig(params, "text", { language: "en" });
  setVectorConfig(params, "meaning", { dimensionality: model.dimensionality, model: model.id });
  const index = await indexer.createIndex(params);
  const text = newFullTextAccess("text");
  const meaning = newVectorAccess("meaning");

  const notes = {
    "/undo.md": "undo a mistake after deleting text",
    "/fox.md": "the quick brown fox jumps over a lazy dog",
  } as const;
  for (const [path, content] of Object.entries(notes) as [keyof typeof notes, string][]) {
    const block = { path, blockId: "1" };
    await text.get(index).addDocument([{ ...block, content }]);
    await meaning.get(index).addDocument([{ ...block, embedding: await embed(content) }]);
  }

  const request = { topK: 5 };
  const query = "a fox and a dog";
  text.setQuery(request, { queries: [query] });
  meaning.setQuery(request, { embeddings: [await embed(query)] });
  const found: string[] = [];
  for await (const result of index.search(request)) found.push(result.path);
  expect(found[0]).toBe("/fox.md");
  expect(meaning.getConfig(params)?.model).toBe("tiny@r1");
});
