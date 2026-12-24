// Run after Vite in CI and after GoReleaser in the release job. Keep the
// summary outside both the embedded frontend and the published archives.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../internal/web/dist/", import.meta.url));
const archives = process.argv.slice(2).sort();
let webBytes = 0;
let fontBytes = 0;
for (const name of fs.readdirSync(web, { recursive: true })) {
  const file = fs.lstatSync(path.join(web, name));
  if (!file.isFile()) continue;
  webBytes += file.size;
  if (/\.woff2?$/i.test(name)) fontBytes += file.size;
}

function row(name, bytes) {
  console.log(`| ${name} | ${bytes} | ${(bytes / 2 ** 20).toFixed(2)} |`);
}

console.log("## Core package sizes\n");
console.log("| Component | Bytes | MiB |\n| --- | ---: | ---: |");
row("Embedded SPA", webBytes);
row("Fonts included in SPA", fontBytes);
for (const file of archives) row(path.basename(file), fs.statSync(file).size);
