// The files of a converted model (convert.ts writes them, model.ts reads them):
//
//   manifest.json   what follows
//   vocabulary.txt  each token, by its id, split by "\n" ("\n" and "\\" in a token are escaped)
//   table-<n>.bin   the rows one after another, in pieces of whole rows; a row is its scale
//                   (32-bit float, little-endian), then a signed byte for each dimension
//
// A scale for each row, not one for the table: rows differ much in length, and the short ones
// (the frequent words) would keep two or three bits of the eight.

export const FORMAT = "model2vec-int8/2";

export interface FilePart {
  file: string;
  bytes: number;
  sha256: string;
}

export interface TablePart extends FilePart {
  /** Its first row. */
  row: number;
  rows: number;
}

/** BERT's tokenizer: words and punctuation, then the longest known pieces of each word. */
export interface WordPieceConfig {
  type: "wordpiece";
  cleanText: boolean;
  chineseChars: boolean;
  stripAccents: boolean;
  lowercase: boolean;
  /** What starts a piece that continues a word. */
  prefix: string;
  /** Words are cut in parts of this many characters, each a word of its own. */
  cutWordsAt?: number;
  /** A longer word is unknown. */
  maxWordChars: number;
  /** The tokens found in the text as they are, before anything else, as runs of ids: the first one
   * and how many (`[UNK]`; the 30,000 Chinese and Japanese words of a multilingual model). */
  added: [first: number, count: number][];
}

export interface ModelManifest {
  format: typeof FORMAT;
  /** The published model and the revision it was made from. */
  name: string;
  revision: string;
  license?: string;
  dimensions: number;
  rows: number;
  /** Whether a vector's length is 1. */
  normalize: boolean;
  /** Only the first tokens of a text count: the text's first `maxTokens` × `medianTokenChars`
   * characters, then its first `maxTokens` tokens, known or not. All of it when null. */
  maxTokens: number | null;
  medianTokenChars: number;
  /** The token that stands for an unknown word: it has no vector. */
  unknown?: number;
  tokenizer: WordPieceConfig;
  vocabulary: FilePart;
  table: TablePart[];
}

/** Bytes of a row. */
export const rowBytes = (dimensions: number) => 4 + dimensions;

export const encodeVocabulary = (tokens: readonly string[]): string =>
  tokens.map((t) => t.replace(/\\/g, "\\\\").replace(/\n/g, "\\n")).join("\n");

export const decodeVocabulary = (text: string): string[] =>
  text.split("\n").map((t) => t.replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c)));
