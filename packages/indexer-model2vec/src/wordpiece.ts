import type { WordPieceConfig } from "./format.js";

export interface Tokenizer {
  /** The ids of the text's tokens; an unknown word is `unknown`, or nothing without one. */
  encode(text: string): number[];
}

const CONTROL = /[\p{Cc}\p{Cf}\p{Cn}\p{Co}\p{Cs}]/u;
const SPACE = /\s/u;
// BERT's: every ASCII sign too ("$", "+", "`"), which Unicode counts as symbols
const PUNCTUATION = /[!-/:-@[-`{-~\p{P}]/u;
const CHINESE =
  /[\u{4E00}-\u{9FFF}\u{3400}-\u{4DBF}\u{20000}-\u{2A6DF}\u{2A700}-\u{2B73F}\u{2B740}-\u{2B81F}\u{2B920}-\u{2CEAF}\u{F900}-\u{FAFF}\u{2F800}-\u{2FA1F}]/u;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function newWordPiece(
  vocabulary: readonly string[],
  config: WordPieceConfig,
  unknown?: number,
): Tokenizer {
  const ids = new Map<string, number>();
  vocabulary.forEach((token, id) => {
    if (token) ids.set(token, id);
  });
  const specialIds = new Map(Object.entries(config.special));
  const special = [...specialIds.keys()].sort((a, b) => b.length - a.length);
  const specials = special.length ? new RegExp(`(${special.map(escaped).join("|")})`) : undefined;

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

  return {
    encode(text) {
      const out: number[] = [];
      for (const part of specials ? text.split(specials) : [text]) {
        const id = specialIds.get(part);
        if (id !== undefined && part) out.push(id);
        else for (const word of words(part)) pieces(word, out);
      }
      return out;
    },
  };
}
