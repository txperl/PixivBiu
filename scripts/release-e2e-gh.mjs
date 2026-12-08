#!/usr/bin/env node
// `gh` stand-in for scripts/release-update-e2e.mjs: the release workflow's own
// step scripts run unchanged against the loopback GitHub. Implements only the
// `gh release` subcommands and flags .github/workflows/release.yml uses, and
// fails loudly on anything else so a workflow change cannot slip past it.
import fs from "node:fs";
import path from "node:path";

const base = process.env.E2E_GITHUB_URL;
if (!base) throw new Error("E2E_GITHUB_URL is not set");

function parse(argv) {
  const [group, command, tag, ...rest] = argv;
  if (group !== "release" || !command || !tag) throw new Error(`unsupported gh invocation: ${argv.join(" ")}`);
  const flags = { patterns: [], files: [] };
  const valued = new Set(["--repo", "--json", "--jq", "--pattern", "--dir", "--title", "--notes", "--notes-file"]);
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (valued.has(arg)) {
      const value = rest[++i];
      if (arg === "--pattern") flags.patterns.push(value);
      else flags[arg.slice(2)] = value;
    } else if (arg === "--draft" || arg === "--prerelease" || arg === "--latest" || arg === "--clobber") {
      flags[arg.slice(2)] = true;
    } else if (/^--(draft|prerelease|latest)=(true|false)$/.test(arg)) {
      const [name, value] = arg.slice(2).split("=");
      flags[name] = value === "true";
    } else if (arg.startsWith("-")) {
      throw new Error(`unsupported gh flag: ${arg}`);
    } else {
      flags.files.push(arg);
    }
  }
  if (!flags.repo) throw new Error("gh release without --repo");
  return { command, tag, flags };
}

async function api(method, route, body, raw = false) {
  const response = await fetch(`${base}/__admin/${route}`, {
    method,
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    headers: raw ? { "content-type": "application/octet-stream" } : { "content-type": "application/json" },
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${await response.text()}`);
  return raw === "bytes" ? Buffer.from(await response.arrayBuffer()) : response.json();
}

const glob = (pattern) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`);

async function main() {
  const { command, tag, flags } = parse(process.argv.slice(2));
  const route = `${flags.repo}/releases/${encodeURIComponent(tag)}`;
  const release = command === "create" ? undefined : await api("GET", route);
  if (command !== "create" && !release) {
    process.stderr.write("release not found\n");
    process.exit(1);
  }

  if (command === "view") {
    const view = {
      isDraft: release.draft,
      name: release.name,
      body: release.body,
      assets: release.assets.map((name) => ({ name })),
    };
    const fields = (flags.json ?? "").split(",").filter(Boolean);
    for (const field of fields) if (!(field in view)) throw new Error(`unsupported --json field ${field}`);
    const jq = { ".isDraft": () => String(view.isDraft), ".name": () => view.name, ".body": () => view.body, "[.assets[].name]": () => JSON.stringify(view.assets.map((a) => a.name)) };
    if (!jq[flags.jq]) throw new Error(`unsupported --jq ${flags.jq}`);
    process.stdout.write(`${jq[flags.jq]()}\n`);
    return;
  }
  if (command === "create") {
    if (!flags.draft) throw new Error("the workflow only creates drafts");
    await api("POST", `${flags.repo}/releases`, { tag, name: flags.title ?? tag, body: flags.notes ?? "", draft: true });
    return;
  }
  if (command === "download") {
    const matchers = flags.patterns.map(glob);
    const names = release.assets.filter((name) => matchers.some((m) => m.test(name)));
    if (names.length === 0) throw new Error(`no assets match ${flags.patterns.join(", ")}`);
    const dir = flags.dir ?? ".";
    fs.mkdirSync(dir, { recursive: true });
    for (const name of names) {
      fs.writeFileSync(path.join(dir, name), await api("GET", `${route}/assets/${encodeURIComponent(name)}`, undefined, "bytes"));
    }
    return;
  }
  if (command === "upload") {
    for (const file of flags.files) {
      const name = path.basename(file);
      if (release.assets.includes(name) && !flags.clobber) throw new Error(`asset ${name} already exists`);
      await api("PUT", `${route}/assets/${encodeURIComponent(name)}`, fs.readFileSync(file), true);
    }
    return;
  }
  if (command === "edit") {
    const patch = {};
    if (flags.title !== undefined) patch.name = flags.title;
    if (flags["notes-file"] !== undefined) patch.body = fs.readFileSync(flags["notes-file"], "utf8");
    for (const key of ["draft", "prerelease", "latest"]) if (flags[key] !== undefined) patch[key] = flags[key];
    await api("PATCH", route, patch);
    return;
  }
  throw new Error(`unsupported gh release ${command}`);
}

main().catch((error) => {
  process.stderr.write(`gh (e2e shim): ${error.message}\n`);
  process.exit(1);
});
