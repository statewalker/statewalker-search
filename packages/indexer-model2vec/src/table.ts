import { type ModelManifest, rowBytes } from "./format.js";
import type { ModelSource } from "./model.js";

/** Rows read from the model's files as they are needed, in pages; the pages last used stay in
 * memory, up to `cacheBytes`. */
export function newTable(source: ModelSource, manifest: ModelManifest, cacheBytes: number) {
  const size = rowBytes(manifest.dimensions);
  /** A page holds whole rows, about 64 KB. */
  const perPage = Math.max(1, Math.floor(65_536 / size));
  const pages = new Map<number, Promise<Uint8Array>>();
  const kept = Math.max(1, Math.floor(cacheBytes / (perPage * size)));

  async function read(page: number): Promise<Uint8Array> {
    const from = page * perPage;
    const to = Math.min(from + perPage, manifest.rows);
    const bytes = new Uint8Array((to - from) * size);
    for (const part of manifest.table) {
      const start = Math.max(from, part.row);
      const end = Math.min(to, part.row + part.rows);
      if (start >= end) continue;
      const length = (end - start) * size;
      const got = await source.read(part.file, { offset: (start - part.row) * size, length });
      if (got.length !== length)
        throw new Error(`${part.file}: ${got.length} bytes read, ${length} expected`);
      bytes.set(got, (start - from) * size);
    }
    return bytes;
  }

  function pageOf(page: number): Promise<Uint8Array> {
    const known = pages.get(page);
    // last used last
    pages.delete(page);
    const bytes = known ?? read(page);
    pages.set(page, bytes);
    // a failed read is tried again
    if (!known) bytes.catch(() => pages.get(page) === bytes && pages.delete(page));
    return bytes;
  }

  return {
    /** The sum of `rows`, a row counted as often as it is named. */
    async sum(rows: readonly number[]): Promise<Float64Array> {
      const times = new Map<number, number>();
      for (const row of rows) times.set(row, (times.get(row) ?? 0) + 1);
      const wanted = new Map<number, [row: number, times: number][]>();
      for (const [row, n] of times) {
        const page = Math.floor(row / perPage);
        const list = wanted.get(page);
        if (list) list.push([row, n]);
        else wanted.set(page, [[row, n]]);
      }
      const sum = new Float64Array(manifest.dimensions);
      await Promise.all(
        [...wanted].map(async ([page, list]) => {
          const bytes = await pageOf(page);
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          for (const [row, n] of list) {
            const at = (row - page * perPage) * size;
            const scale = view.getFloat32(at, true) * n;
            for (let d = 0; d < sum.length; d++)
              sum[d] = (sum[d] as number) + view.getInt8(at + 4 + d) * scale;
          }
        }),
      );
      // the pages of one text may be more than are kept: dropped once it is done
      for (const page of pages.keys()) {
        if (pages.size <= kept) break;
        pages.delete(page);
      }
      return sum;
    },
  };
}
