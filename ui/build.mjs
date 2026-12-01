import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { build } from "esbuild";

const entries = [
  { entry: "src/dashboard/main.tsx", outfile: "dist/dashboard.js" },
  { entry: "src/study/main.tsx", outfile: "dist/study.js" },
];

for (const target of entries) {
  const entryPath = resolve(target.entry);
  if (!existsSync(entryPath)) continue;
  await build({
    entryPoints: [entryPath],
    outfile: resolve(target.outfile),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    minify: true,
    jsx: "automatic",
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    legalComments: "eof",
  });
}