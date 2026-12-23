// A published model2vec model (`model.safetensors`, `tokenizer.json`, `config.json`) as the files
// this package reads (format.ts): its table in 8 bits, a quarter of its size.

import {
  encodeVocabulary,
  type FilePart,
  FORMAT,
  type ModelManifest,
  rowBytes,
  type TablePart,
  type WordPieceConfig,
} from "./format.js";

export interface PublishedModel {
  name: string;
  revision: string;
  license?: string;
  /** `config.json` */
  config: { normalize?: boolean; max_length?: number | null };
  /** `tokenizer.json` */
  tokenizer: unknown;
  /** `model.safetensors` */
  safetensors: Uint8Array;
}

/** At most this much in one file: what Cloudflare takes as an asset. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;

// biome-ignore lint/suspicious/noExplicitAny: a published JSON file
type Json = any;

export async function convertModel(
  model: PublishedModel,
  { maxFileBytes = MAX_FILE_BYTES }: { maxFileBytes?: number } = {},
): Promise<{ manifest: ModelManifest; files: Map<string, Uint8Array> }> {
  const { tokens, unknown, tokenizer } = readTokenizer(model.tokenizer as Json);
  const { rows, dimensions, row } = readTable(model.safetensors);
  if (rows !== tokens.length)
    throw new Error(`The table has ${rows} rows for ${tokens.length} tokens`);

  const files = new Map<string, Uint8Array>();
  const add = async (file: string, bytes: Uint8Array): Promise<FilePart> => {
    files.set(file, bytes);
    return { file, bytes: bytes.length, sha256: await sha256(bytes) };
  };
  const size = rowBytes(dimensions);
  const perFile = Math.floor(maxFileBytes / size);
  const table: TablePart[] = [];
  for (let first = 0; first < rows; first += perFile) {
    const count = Math.min(perFile, rows - first);
    const bytes = new Uint8Array(count * size);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < count; i++) {
      const values = row(first + i);
      const scale = values.reduce((max, x) => Math.max(max, Math.abs(x)), 0) / 127;
      view.setFloat32(i * size, scale, true);
      for (let d = 0; d < dimensions && scale; d++)
        view.setInt8(i * size + 4 + d, Math.round((values[d] as number) / scale));
    }
    table.push({ ...(await add(`table-${table.length}.bin`, bytes)), row: first, rows: count });
  }
  const lengths = tokens
    .filter(Boolean)
    .map((t) => [...t].length)
    .sort((a, b) => a - b);
  const manifest: ModelManifest = {
    format: FORMAT,
    name: model.name,
    revision: model.revision,
    ...(model.license ? { license: model.license } : {}),
    dimensions,
    rows,
    normalize: model.config.normalize ?? false,
    maxTokens: model.config.max_length === undefined ? 512 : model.config.max_length,
    medianTokenChars: lengths[Math.floor(lengths.length / 2)] ?? 1,
    ...(unknown !== undefined ? { unknown } : {}),
    tokenizer,
    vocabulary: await add("vocabulary.txt", new TextEncoder().encode(encodeVocabulary(tokens))),
    table,
  };
  files.set("manifest.json", new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`));
  return { manifest, files };
}

function readTokenizer(json: Json): {
  tokens: string[];
  unknown?: number;
  tokenizer: WordPieceConfig;
} {
  const { model, normalizer, pre_tokenizer, added_tokens = [] } = json;
  const splits: Json[] =
    pre_tokenizer?.type === "Sequence" ? pre_tokenizer.pretokenizers : [pre_tokenizer];
  const kinds = [model?.type, normalizer?.type, ...splits.map((s) => s?.type)].join(", ");
  if (!/^WordPiece, BertNormalizer, BertPreTokenizer(, FixedLength)?$/.test(kinds))
    throw new Error(`This tokenizer is not supported: ${kinds}`);
  const tokens: string[] = [];
  for (const [token, id] of Object.entries<number>(model.vocab)) tokens[id] = token;
  const added: [number, number][] = [];
  for (const token of [...added_tokens].sort((a, b) => a.id - b.id)) {
    const { content, id } = token;
    for (const option of ["normalized", "lstrip", "rstrip", "single_word"])
      if (token[option])
        throw new Error(`This tokenizer is not supported: ${content} is ${option}`);
    tokens[id] = content;
    const last = added.at(-1);
    if (last && last[0] + last[1] === id) last[1]++;
    else added.push([id, 1]);
  }
  return {
    tokens: Array.from(tokens, (t) => t ?? ""),
    unknown: tokens.includes(model.unk_token) ? tokens.indexOf(model.unk_token) : undefined,
    tokenizer: {
      type: "wordpiece",
      cleanText: normalizer.clean_text,
      chineseChars: normalizer.handle_chinese_chars,
      stripAccents: normalizer.strip_accents ?? normalizer.lowercase,
      lowercase: normalizer.lowercase,
      prefix: model.continuing_subword_prefix,
      ...(splits[1] ? { cutWordsAt: splits[1].length } : {}),
      maxWordChars: model.max_input_chars_per_word,
      added,
    },
  };
}

function readTable(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = Number(view.getBigUint64(0, true));
  const tensors: Json = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + header)));
  const others = Object.keys(tensors).filter((n) => n !== "embeddings" && n !== "__metadata__");
  // weights and a mapping of tokens to rows: a model with a reduced vocabulary
  if (others.length) throw new Error(`These tensors are not supported: ${others.join(", ")}`);
  const { dtype, shape, data_offsets } = tensors.embeddings;
  const width = { F32: 4, F16: 2 }[dtype as string];
  if (!width) throw new Error(`A table of ${dtype} is not supported`);
  const [rows, dimensions] = shape as [number, number];
  const start = 8 + header + data_offsets[0];
  return {
    rows,
    dimensions,
    row(i: number): Float64Array {
      const at = start + i * dimensions * width;
      return Float64Array.from({ length: dimensions }, (_, d) =>
        width === 4 ? view.getFloat32(at + d * 4, true) : half(view.getUint16(at + d * 2, true)),
      );
    },
  };
}

/** A 16-bit float. */
function half(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >> 10) & 0x1f;
  const fraction = bits & 0x3ff;
  if (exponent === 0) return sign * fraction * 2 ** -24;
  if (exponent === 31) return fraction ? Number.NaN : sign * Number.POSITIVE_INFINITY;
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
