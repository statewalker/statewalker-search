// The memory and the time a converted model takes: pnpm run measure <folder>
import { openModel } from "../src/index.js";
import { folderSource } from "../src/node.js";

const [dir, cache] = process.argv.slice(2);
if (!dir) throw new Error("usage: measure <model folder> [cache bytes]");
const memory = () => {
  (globalThis as { gc?(): void }).gc?.();
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return (heapUsed + arrayBuffers) / 1e6;
};
const text = "How do I undo a mistake after deleting a paragraph of my notes? ";
const before = memory();
let from = performance.now();
const model = await openModel(folderSource(dir), cache ? { cacheBytes: Number(cache) } : {});
console.log(
  `open: ${(performance.now() - from).toFixed(0)} ms, ${(memory() - before).toFixed(1)} MB`,
);
from = performance.now();
await model.embed(text);
console.log(`first text: ${(performance.now() - from).toFixed(1)} ms`);
// a block of about 800 characters, in words from all over the vocabulary
const words = Array.from({ length: 20_000 }, (_, i) => ((i * 7919) % 46_656).toString(36));
from = performance.now();
for (let i = 0; i < 1000; i++)
  await model.embed(text.repeat(10) + words.slice(i, i + 20).join(" "));
console.log(`1,000 blocks: ${(performance.now() - from).toFixed(0)} ms`);
console.log(`memory after: ${(memory() - before).toFixed(1)} MB`);
