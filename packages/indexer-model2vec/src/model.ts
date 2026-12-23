import type { EmbedFn } from "@statewalker/indexer-api";
import { decodeVocabulary, FORMAT, type ModelManifest } from "./format.js";
import { newTable } from "./table.js";
import { newWordPiece } from "./wordpiece.js";

/** Where a model's files are: a folder, a bucket, a page's assets. */
export interface ModelSource {
  /** The file's bytes, or `length` of them from `offset`. */
  read(file: string, range?: { offset: number; length: number }): Promise<Uint8Array>;
}

export interface EmbeddingModel {
  /** `<name>@<revision>`: what a vector sub-index stores as its `model`. Vectors of two models
   * can't be compared. */
  readonly id: string;
  readonly dimensionality: number;
  readonly manifest: ModelManifest;
  /** The text's vector; undefined when the model knows none of its words. */
  embed(text: string): Promise<Float32Array | undefined>;
}

export interface OpenModelOptions {
  /** How much of the table stays in memory (16 MB); `Infinity` for all that was read. */
  cacheBytes?: number;
}

/** Opens the model whose files `source` reads: its vocabulary now, its vectors as texts need
 * them. */
export async function openModel(
  source: ModelSource,
  { cacheBytes = 16 * 1024 * 1024 }: OpenModelOptions = {},
): Promise<EmbeddingModel> {
  const text = async (file: string) => new TextDecoder().decode(await source.read(file));
  const manifest = JSON.parse(await text("manifest.json")) as ModelManifest;
  if (manifest.format !== FORMAT)
    throw new Error(`Not a model of the format ${FORMAT}: ${manifest.format}`);
  const { unknown, dimensions } = manifest;
  const maxTokens = manifest.maxTokens ?? Number.POSITIVE_INFINITY;
  const vocabulary = decodeVocabulary(await text(manifest.vocabulary.file));
  const tokenizer = newWordPiece(vocabulary, manifest.tokenizer, unknown);
  const table = newTable(source, manifest, cacheBytes);
  const maxChars = maxTokens * manifest.medianTokenChars;

  return {
    id: `${manifest.name}@${manifest.revision}`,
    dimensionality: dimensions,
    manifest,
    async embed(text) {
      const ids = tokenizer
        .encode(startOf(text, maxChars))
        .slice(0, maxTokens)
        .filter((id) => id !== unknown);
      if (!ids.length) return undefined;
      const sum = await table.sum(ids);
      const length = Math.sqrt(sum.reduce((all, x) => all + x * x, 0));
      if (!length) return undefined;
      const by = manifest.normalize ? length : ids.length;
      return Float32Array.from(sum, (x) => x / by);
    },
  };
}

/** The first `chars` characters of `text` (not half of one). */
function startOf(text: string, chars: number): string {
  if (text.length <= chars) return text;
  let end = 0;
  for (let n = 0; n < chars && end < text.length; n++)
    end += (text.codePointAt(end) as number) > 0xffff ? 2 : 1;
  return text.slice(0, end);
}

/** A text the model knows no word of, given to an `EmbedFn`. */
export class NoKnownTokenError extends Error {
  constructor(readonly model: string) {
    super(`The model ${model} knows no word of this text: it has no vector`);
    this.name = "NoKnownTokenError";
  }
}

/** The model as an `EmbedFn`, which always gives a vector: it fails (`NoKnownTokenError`) for a
 * text with no known word, as a vector of zeros would be refused by an index, or match all. */
export const embedFn =
  (model: EmbeddingModel): EmbedFn =>
  async (text) => {
    const vector = await model.embed(text);
    if (!vector) throw new NoKnownTokenError(model.id);
    return vector;
  };
