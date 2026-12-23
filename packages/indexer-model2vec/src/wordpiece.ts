import type { WordPieceConfig } from "./format.js";

export interface Tokenizer {
  /** The ids of the text's tokens; an unknown word is `unknown`, or nothing without one. */
  encode(text: string): number[];
}

const CONTROL = /[\p{Cc}\p{Cf}\p{Cn}\p{Co}\p{Cs}]/u;
// but the three JavaScript counts as spaces and BERT drops: a word goes on after them
const SPACE = /[^\S\v\f\uFEFF]/u;
// BERT's: every ASCII sign too ("$", "+", "`"), which Unicode counts as symbols
const PUNCTUATION = /[!-/:-@[-`{-~\p{P}]/u;
const CHINESE =
  /[\u{4E00}-\u{9FFF}\u{3400}-\u{4DBF}\u{20000}-\u{2A6DF}\u{2A700}-\u{2B73F}\u{2B740}-\u{2B81F}\u{2B920}-\u{2CEAF}\u{F900}-\u{FAFF}\u{2F800}-\u{2FA1F}]/u;

export function newWordPiece(
  vocabulary: readonly string[],
  config: WordPieceConfig,
  unknown?: number,
): Tokenizer {
  const ids = new Map<string, number>();
  vocabulary.forEach((token, id) => {
    if (token) ids.set(token, id);
  });
  const added = newAdded(vocabulary, config.added);

  /** The words of `text`, normalized, each sign a word of its own. */
  function* words(text: string): Generator<string> {
    let word = "";
    // as the original does it: cleaned, spaced and decomposed, then lowered by character, so that
    // a final sigma is the same letter as any other
    const plain = config.stripAccents ? text.normalize("NFD") : text;
    for (const char of plain) {
      if (SPACE.test(char)) {
        if (word) yield word;
        word = "";
        continue;
      }
      if (config.cleanText && (char === "\u{FFFD}" || CONTROL.test(char))) continue;
      if (config.stripAccents && /\p{Mn}/u.test(char)) continue;
      if (PUNCTUATION.test(char) || (config.chineseChars && CHINESE.test(char))) {
        if (word) yield word;
        word = "";
        yield char;
        continue;
      }
      word += config.lowercase ? char.toLowerCase() : char;
    }
    if (word) yield word;
  }

  /** The longest known pieces of `word`, from its start; the unknown token when one is missing. */
  function pieces(word: string, out: number[]): void {
    const chars = [...word];
    const found: number[] = [];
    for (let start = 0; start < chars.length && chars.length <= config.maxWordChars; ) {
      let end = chars.length;
      let id: number | undefined;
      for (; end > start; end--) {
        const piece = chars.slice(start, end).join("");
        id = ids.get(start ? config.prefix + piece : piece);
        if (id !== undefined) break;
      }
      if (id === undefined) break;
      found.push(id);
      start = end;
      if (start === chars.length) {
        out.push(...found);
        return;
      }
    }
    if (unknown !== undefined) out.push(unknown);
  }

  function cut(word: string, out: number[]): void {
    const at = config.cutWordsAt;
    const chars = at && word.length > at ? [...word] : undefined;
    if (!at || !chars) pieces(word, out);
    else for (let i = 0; i < chars.length; i += at) pieces(chars.slice(i, i + at).join(""), out);
  }

  return {
    encode(text) {
      const out: number[] = [];
      let from = 0;
      const rest = (to: number) => {
        if (to > from) for (const word of words(text.slice(from, to))) cut(word, out);
      };
      for (const { at, length, id } of added(text)) {
        rest(at);
        out.push(id);
        from = at + length;
      }
      rest(text.length);
      return out;
    },
  };
}

/** Finds the added tokens in a text: from its start, the longest one at each place. */
function newAdded(vocabulary: readonly string[], runs: WordPieceConfig["added"]) {
  const ids = new Map<string, number>();
  // the lengths of those that start with a character, the longest first
  const lengths = new Map<string, number[]>();
  for (const [first, count] of runs)
    for (let id = first; id < first + count; id++) {
      const token = vocabulary[id];
      if (!token) continue;
      ids.set(token, id);
      const start = token[0] as string;
      const known = lengths.get(start) ?? [];
      if (!known.includes(token.length)) known.push(token.length);
      lengths.set(start, known);
    }
  for (const known of lengths.values()) known.sort((a, b) => b - a);

  return function* (text: string): Generator<{ at: number; length: number; id: number }> {
    if (!ids.size) return;
    for (let at = 0; at < text.length; at++)
      for (const length of lengths.get(text[at] as string) ?? []) {
        const id = ids.get(text.slice(at, at + length));
        if (id === undefined) continue;
        yield { at, length, id };
        at += length - 1;
        break;
      }
  };
}
