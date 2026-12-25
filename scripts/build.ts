import { build } from "bun";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(resolve(dist, "assets"), { recursive: true });

const result = await build({
  entrypoints: [resolve(root, "src/main.ts")],
  outdir: dist,
  naming: "app.[ext]",
  target: "browser",
  format: "esm",
  minify: true,
  sourcemap: "none",
  define: {
    "process.env.NODE_ENV": '"production"',
  },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

cpSync(resolve(root, "src/index.html"), resolve(dist, "index.html"));
cpSync(resolve(root, "src/styles.css"), resolve(dist, "styles.css"));
cpSync(resolve(root, "assets/icon.svg"), resolve(dist, "assets/icon.svg"));

const output = result.outputs[0];
console.log(`Built ${output.path.replace(root + "/", "")} (${(output.size / 1024).toFixed(1)} KB)`);
console.log("Copied index.html, styles.css and assets/icon.svg to dist/");
