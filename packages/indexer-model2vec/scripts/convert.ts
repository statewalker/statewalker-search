// A published model as the files this package reads:
//   pnpm run convert <folder or Hugging Face name> <revision> <output folder> [name]
// A name is downloaded at that revision (a commit); a folder holds the model's three files,
// and its own name is the model's when none is given.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { convertModel } from "../src/convert.js";

const [from, revision, out, name] = process.argv.slice(2);
if (!from || !revision || !out)
  throw new Error("usage: convert <folder or Hugging Face name> <revision> <output folder> [name]");
const local = existsSync(from);
const read = async (file: string): Promise<Uint8Array> => {
  if (local) return readFile(join(from, file));
  const res = await fetch(`https://huggingface.co/${from}/resolve/${revision}/${file}`);
  if (!res.ok) throw new Error(`${file}: ${res.status} ${res.statusText}`);
  return new Uint8Array(await res.arrayBuffer());
};
const json = async (file: string) => JSON.parse(new TextDecoder().decode(await read(file)));
const { manifest, files } = await convertModel({
  name: name ?? (local ? basename(from) : from),
  revision,
  config: await json("config.json"),
  tokenizer: await json("tokenizer.json"),
  safetensors: await read("model.safetensors"),
});
await mkdir(out, { recursive: true });
for (const [file, bytes] of files) await writeFile(join(out, file), bytes);
const total = [...files.values()].reduce((sum, b) => sum + b.length, 0);
console.log(`${manifest.name}: ${manifest.rows} tokens, ${files.size} files, ${total} bytes`);
