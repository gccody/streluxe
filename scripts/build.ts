import { build, type BuildOutput } from "bun";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const src = resolve(root, "src");
const dist = resolve(root, "dist");

const dev = process.env.STRELUXE_DEV === "1";
if (!dev) rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// Built files carry a hash of their content in the name, so browsers can keep
// them for good and still get the new ones right after a deploy.
const options = {
  outdir: resolve(dist, "static"),
  naming: "[name]-[hash].[ext]",
  minify: !dev,
  sourcemap: dev ? "inline" : "none",
} as const;

const [scripts, styles] = await Promise.all([
  build({
    ...options,
    entrypoints: [resolve(src, "app/entry.tsx")],
    target: "browser",
    format: "esm",
    // The player and hls.js are only fetched by people who press Play.
    splitting: true,
    define: { "process.env.NODE_ENV": dev ? '"development"' : '"production"' },
  }),
  build({
    ...options,
    entrypoints: [resolve(src, "styles/index.css")],
    external: ["/assets/*"],
  }),
]);

for (const result of [scripts, styles]) {
  if (result.success) continue;
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const url = (path: string): string => `/static/${basename(path)}`;
const entry = scripts.outputs.find((output) => output.kind === "entry-point")!;
const stylesheet = styles.outputs[0]!;

/** Chunks the page needs from the start, so the browser can fetch them alongside it. */
async function initialChunks(output: BuildOutput["outputs"][number]): Promise<string[]> {
  const code = await output.text();
  const names = [...code.matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map((match) => match[1]!);
  return [...new Set(names)];
}

const tags = [
  `<link rel="stylesheet" href="${url(stylesheet.path)}" />`,
  ...(await initialChunks(entry)).map((name) => `<link rel="modulepreload" href="/static/${name}" />`),
  `<script type="module" src="${url(entry.path)}"></script>`,
];
const MARKER = "<!-- build: stylesheet and scripts -->";
const html = readFileSync(resolve(src, "index.html"), "utf8");
if (!html.includes(MARKER)) throw new Error(`src/index.html has no "${MARKER}"`);
writeFileSync(resolve(dist, "index.html"), html.replace(MARKER, tags.join("\n    ")));

cpSync(resolve(src, "manifest.webmanifest"), resolve(dist, "manifest.webmanifest"));
cpSync(resolve(root, "assets"), resolve(dist, "assets"), { recursive: true });

// Only discard stale development chunks after the new index is in place.
if (dev) {
  const current = new Set([...scripts.outputs, ...styles.outputs].map((output) => basename(output.path)));
  const dir = resolve(dist, "static");
  for (const file of readdirSync(dir)) {
    if (!current.has(file) && /\.(css|js)$/.test(file)) rmSync(resolve(dir, file), { force: true });
  }
}

const FOREVER = "Cache-Control: public, max-age=31536000, immutable";
writeFileSync(
  resolve(dist, "_headers"),
  [
    "/*",
    "  Content-Security-Policy: frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    "  X-Content-Type-Options: nosniff",
    ...(dev ? ["  Cache-Control: no-store"] : ["/static/*", `  ${FOREVER}`, "/assets/fonts/*", `  ${FOREVER}`]),
    "",
  ].join("\n"),
);

for (const output of [...scripts.outputs, ...styles.outputs]) {
  const size = (output.size / 1024).toFixed(1).padStart(7);
  const zipped = (Bun.gzipSync(await output.arrayBuffer()).byteLength / 1024).toFixed(1);
  console.log(`${size} KB  ${`(${zipped} gzipped)`.padEnd(17)} dist${url(output.path)}`);
}
console.log("Copied index.html, manifest.webmanifest and assets/ to dist/");
