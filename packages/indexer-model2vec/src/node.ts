import { open, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ModelSource } from "./model.js";

/** The model whose files are in the folder `dir`. */
export const folderSource = (dir: string): ModelSource => ({
  async read(file, range) {
    if (!range) return readFile(join(dir, file));
    const handle = await open(join(dir, file));
    try {
      const bytes = new Uint8Array(range.length);
      const { bytesRead } = await handle.read(bytes, 0, range.length, range.offset);
      return bytes.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  },
});
