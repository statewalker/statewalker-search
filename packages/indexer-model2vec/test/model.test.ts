import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { convertModel } from "../src/convert.js";
import { decodeVocabulary, encodeVocabulary } from "../src/format.js";
import { embedFn, NoKnownTokenError, openModel } from "../src/index.js";
import { folderSource } from "../src/node.js";
import { type Fixture, memorySource, published, wrongVectors } from "./checks.js";
import json from "./fixtures/tiny.json" with { type: "json" };
import jsonMultilingual from "./fixtures/tiny-multilingual.json" with { type: "json" };

const fixture = json as unknown as Fixture;
const multilingual = jsonMultilingual as unknown as Fixture;

describe("a converted model", () => {
  it("says what it was made from, and cuts its table in files of whole rows", async () => {
    const { manifest, files } = await convertModel(published(fixture), { maxFileBytes: 5000 });
    expect(manifest).toMatchObject({ name: "tiny", revision: "r1", rows: 218, dimensions: 64 });
    expect(manifest.table.map((t) => [t.row, t.rows, t.bytes])).toEqual([
      [0, 73, 4964],
      [73, 73, 4964],
      [146, 72, 4896],
    ]);
    for (const part of [...manifest.table, manifest.vocabulary])
      expect(files.get(part.file)?.length).toBe(part.bytes);
    expect(manifest.vocabulary.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a tokenizer or a table it can't read", async () => {
    const model = published(fixture);
    const tokenizer = { ...(model.tokenizer as object), model: { type: "Unigram" } };
    await expect(convertModel({ ...model, tokenizer })).rejects.toThrow(/not supported: Unigram/);
    const { added_tokens } = model.tokenizer as { added_tokens: object[] };
    const stripped = {
      ...(model.tokenizer as object),
      added_tokens: [{ ...added_tokens[0], lstrip: true }],
    };
    await expect(convertModel({ ...model, tokenizer: stripped })).rejects.toThrow(/is lstrip/);
  });

  it("keeps every token as it is, line ends and backslashes too", () => {
    const tokens = ["a", "", "\n", "\\n", "\\", "##b"];
    expect(decodeVocabulary(encodeVocabulary(tokens))).toEqual(tokens);
  });
});

describe("the vectors", () => {
  it("are the Python library's, in any language, with code and emoji", async () => {
    const { files } = await convertModel(published(fixture));
    expect(await wrongVectors(await openModel(memorySource(files).source), fixture)).toEqual([]);
  });

  it("are the Python library's with a multilingual model, its Chinese and Japanese words too", async () => {
    const { files, manifest } = await convertModel(published(multilingual));
    expect(manifest.tokenizer).toMatchObject({
      stripAccents: false,
      cutWordsAt: 100,
      added: [
        [0, 2],
        [200, 12],
      ],
    });
    expect(await wrongVectors(await openModel(memorySource(files).source), multilingual)).toEqual(
      [],
    );
  });

  it("count the whole of a text when the model has no limit", async () => {
    const model = published(fixture);
    const { files } = await convertModel({
      ...model,
      config: { ...model.config, max_length: null },
    });
    const opened = await openModel(memorySource(files).source);
    const { unlimited } = fixture;
    expect(await wrongVectors(opened, { ...fixture, texts: [unlimited] })).toEqual([]);
    const limited = await openModel(memorySource((await convertModel(model)).files).source);
    expect(await wrongVectors(limited, { ...fixture, texts: [unlimited] })).toHaveLength(1);
  });

  it("are the same from a folder", async () => {
    const dir = await mkdtemp(join(tmpdir(), "model2vec-"));
    const { files } = await convertModel(published(fixture), { maxFileBytes: 5000 });
    for (const [file, bytes] of files) await writeFile(join(dir, file), bytes);
    expect(await wrongVectors(await openModel(folderSource(dir)), fixture)).toEqual([]);
  });

  it("are the same with nearly no cache, and read nothing twice with one", async () => {
    const { files } = await convertModel(published(fixture));
    const small = memorySource(files);
    const model = await openModel(small.source, { cacheBytes: 1 });
    expect(await wrongVectors(model, fixture)).toEqual([]);
    const large = memorySource(files);
    const cached = await openModel(large.source);
    await cached.embed("again");
    const before = large.reads.length;
    await cached.embed("again");
    expect(large.reads.length).toBe(before);
  });

  it("try a failed read again", async () => {
    const { files } = await convertModel(published(fixture));
    const { source } = memorySource(files);
    let fail = true;
    const model = await openModel({
      read: async (file, range) => {
        if (range && fail) throw new Error("offline");
        return source.read(file, range);
      },
    });
    await expect(model.embed("again")).rejects.toThrow("offline");
    fail = false;
    expect(await model.embed("again")).toHaveLength(64);
  });

  it("a text with no known word has none", async () => {
    const { files } = await convertModel(published(fixture));
    const model = await openModel(memorySource(files).source);
    expect(await model.embed("  ")).toBeUndefined();
    expect(model.id).toBe("tiny@r1");
    await expect(embedFn(model)("  ")).rejects.toThrow(NoKnownTokenError);
    expect(await embedFn(model)("again")).toHaveLength(64);
  });
});
