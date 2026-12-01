import fs from "node:fs";
import path from "node:path";
import { renderMdxToTypst, stripAstroComponent } from "./render.mjs";

const lang = process.argv[2] ?? "en";
const contentDir = path.resolve("content", lang);
const outDir = path.resolve(process.argv[3] ?? path.join("typst", "out", lang));

if (!fs.existsSync(contentDir)) {
  console.error(`Language directory not found: ${contentDir}`);
  process.exit(1);
}

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

const allFiles = walk(contentDir);
const phonoExamplesAstro = path.join(contentDir, "PhonoExamples.astro");
const hasPhonoExamples = fs.existsSync(phonoExamplesAstro);
const phonoExamplesOut = path.join(outDir, "PhonoExamples.typ");

let count = 0;

if (hasPhonoExamples) {
  const astroSource = fs.readFileSync(phonoExamplesAstro, "utf8");
  const stripped = stripAstroComponent(astroSource);
  const typst = await renderMdxToTypst(stripped);
  fs.mkdirSync(path.dirname(phonoExamplesOut), { recursive: true });
  fs.writeFileSync(phonoExamplesOut, typst, "utf8");
  count++;
}

for (const file of allFiles) {
  if (!file.endsWith(".mdx") && !file.endsWith(".md")) continue;
  const rel = path.relative(contentDir, file);
  const outPath = path.join(outDir, rel.replace(/\.mdx?$/, ".typ"));
  const phonoExamplesIncludePath = hasPhonoExamples
    ? path
        .relative(path.dirname(outPath), phonoExamplesOut)
        .split(path.sep)
        .join("/")
    : undefined;

  const source = fs.readFileSync(file, "utf8");
  const typst = await renderMdxToTypst(source, { phonoExamplesIncludePath });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, typst, "utf8");
  count++;
}

console.log(`Generated ${count} Typst files for "${lang}" in ${outDir}`);
