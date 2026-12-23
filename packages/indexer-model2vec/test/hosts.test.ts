// The checks of checks.ts where the platform runs: workerd (Cloudflare's runtime), and a browser
// when the machine has Chrome or Chromium.

import { existsSync } from "node:fs";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { chromium } from "playwright-core";
import { expect, it } from "vitest";

const CHROME = [
  process.env.CHROME_PATH,
  "/opt/pw-browsers/chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((path) => path && existsSync(path));

async function bundled(contents: string): Promise<string> {
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: import.meta.dirname, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    target: "es2022",
  });
  return outputFiles[0]?.text ?? "";
}
const IMPORTS = `import { check } from "./checks.ts"; import tiny from "./fixtures/tiny.json"; import multilingual from "./fixtures/tiny-multilingual.json";`;

it("gives the same vectors in workerd", async () => {
  const mf = new Miniflare({
    modules: true,
    compatibilityDate: "2026-01-01",
    script: await bundled(
      `${IMPORTS} export default { fetch: async () => Response.json(await check(tiny, multilingual)) };`,
    ),
  });
  try {
    const res = await mf.dispatchFetch("http://local/");
    expect(await res.json()).toEqual([]);
  } finally {
    await mf.dispose();
  }
}, 30_000);

it.skipIf(!CHROME)(
  "gives the same vectors in a browser",
  async () => {
    const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] });
    try {
      const page = await browser.newPage();
      // a secure context, for its digests
      await page.route("http://localhost/", (r) =>
        r.fulfill({ body: "<p>", contentType: "text/html" }),
      );
      await page.goto("http://localhost/");
      const script = await bundled(`${IMPORTS} globalThis.checked = check(tiny, multilingual);`);
      await page.addScriptTag({ content: script, type: "module" });
      await page.waitForFunction(() => "checked" in globalThis);
      expect(
        await page.evaluate(() => (globalThis as never as { checked: unknown }).checked),
      ).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  30_000,
);
