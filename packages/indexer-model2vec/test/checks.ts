// What the package promises, checked with no test library, so that Node, workerd and a browser run
// the same (hosts.test.ts): it answers what does not hold.
//
// The fixtures are two small models, of some 200 tokens and 64 dimensions, cut from potion-base-8M
// (tiny.json) and blink-multilingual-64M (tiny-multilingual.json), and the vectors the Python
// library (model2vec 0.13.0) gives with them.

import { convertModel } from "../src/convert.js";
import { type EmbeddingModel, type ModelSource, openModel } from "../src/index.js";

export interface Fixture {
  config: { normalize: boolean; max_length: number | null };
  tokenizer: unknown;
  safetensors: string;
  texts: { text: string; vector: number[] }[];
  /** A long text's vector when the model has no limit (`max_length` null). */
  unlimited: { text: string; vector: number[] };
}

export const published = (fixture: Fixture) => ({
  name: "tiny",
  revision: "r1",
  config: fixture.config,
  tokenizer: fixture.tokenizer,
  safetensors: Uint8Array.from(atob(fixture.safetensors), (c) => c.charCodeAt(0)),
});

/** A source over files in memory, which keeps what was read. */
export function memorySource(files: Map<string, Uint8Array>) {
  const reads: { file: string; bytes: number }[] = [];
  const source: ModelSource = {
    async read(file, range) {
      const bytes = files.get(file);
      if (!bytes) throw new Error(`No ${file}`);
      const part = range ? bytes.slice(range.offset, range.offset + range.length) : bytes;
      reads.push({ file, bytes: part.length });
      return part;
    },
  };
  return { source, reads };
}

export const cosine = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let [dot, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const [x, y] = [a[i] as number, b[i] as number];
    dot += x * y;
    aa += x * x;
    bb += y * y;
  }
  return dot / Math.sqrt(aa * bb);
};

/** The texts whose vector is not the Python library's. */
export async function wrongVectors(model: EmbeddingModel, fixture: Fixture): Promise<string[]> {
  const wrong: string[] = [];
  for (const { text, vector } of fixture.texts) {
    const made = await model.embed(text);
    const none = vector.every((x) => x === 0);
    const same = none
      ? made === undefined
      : made?.length === vector.length && cosine(made, vector) > 0.9995;
    if (!same) wrong.push(`${JSON.stringify(text.slice(0, 60))}: ${made && cosine(made, vector)}`);
  }
  return wrong;
}

export async function check(...fixtures: Fixture[]): Promise<string[]> {
  const wrong: string[] = [];
  for (const fixture of fixtures) {
    const { files } = await convertModel(published(fixture), { maxFileBytes: 5000 });
    wrong.push(...(await wrongVectors(await openModel(memorySource(files).source), fixture)));
  }
  return wrong;
}
