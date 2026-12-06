// Writes a static snapshot of the dashboard's data into public/data/ so that
// public/ can be hosted without the server (GitHub Pages). The hosted page
// replays this recorded run; it never signs or sends anything.
//
// Run while `npm run serve` is up:  npm run snapshot
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.env.SNAPSHOT_URL || "http://localhost:8787";

async function get(p) {
  const r = await fetch(base + p);
  if (!r.ok) throw new Error(`${p} -> HTTP ${r.status}`);
  return r.json();
}

const world = await get("/api/world");
if (world.error) throw new Error(world.error);
const run = await get("/api/run");
if (!run.steps?.length) throw new Error("no recorded run yet: run `npm run demo` first");

world.snapshotAt = new Date().toISOString();

const out = path.join(root, "public", "data");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "world.json"), JSON.stringify(world, null, 2) + "\n");
fs.writeFileSync(path.join(out, "run.json"), JSON.stringify(run, null, 2) + "\n");
console.log(`snapshot: ${run.steps.length} steps, state at ${world.snapshotAt} -> public/data/`);
