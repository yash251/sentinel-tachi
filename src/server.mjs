// Dashboard + service-agent host. One process serves:
//   - the service agents' paid 402 endpoints (/agent/:slug/signal)
//   - the dashboard (/) and its API (/api/*)
//   - a live run of the autonomous agent, streamed over SSE (/api/stream)
import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeApp } from "./agents/service-agent.mjs";
import { runDemo } from "./demo.mjs";
import { contract, deployments, addr } from "./contracts.mjs";
import { actor } from "./evm.mjs";
import { PROVIDERS, providerEndpoint, POLICY, ONE, BASE_URL } from "./config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 8787);

const registry = contract("AgentRegistry");
const guard = contract("PolicyGuard");
const token = contract("PaymentToken");

const app = makeApp(); // mounts /agent/:slug/signal
app.use(express.json());
app.use(express.static(path.join(root, "public")));

let running = false;

app.get("/api/world", async (req, res) => {
  try {
    const owner = actor(process.env.OWNER_KEY);
    const world = fs.existsSync(path.join(root, "world.json"))
      ? JSON.parse(fs.readFileSync(path.join(root, "world.json"), "utf8"))
      : null;
    // live reputation per provider
    const ids = (await registry.read("discover", ["btc-risk-signal"])).map((x) => Number(x));
    const providers = [];
    for (const id of ids) {
      const a = await registry.read("agents", [BigInt(id)]);
      const [ownerAddr, payTo, capability, endpoint, pricePerCall, jobs, ratingSum, active] = a;
      const meta = PROVIDERS.find((p) => providerEndpoint(p.slug) === endpoint);
      const allowlisted = world ? world.allowlisted.map((x) => x.toLowerCase()).includes(String(payTo).toLowerCase()) : false;
      providers.push({
        id, name: meta?.name || endpoint, slug: meta?.slug, blurb: meta?.blurb,
        payTo, capability, endpoint,
        price: Number(BigInt(pricePerCall) / ONE),
        jobs: Number(jobs), ratingSum: Number(ratingSum),
        ratingBps: Number(jobs) ? Math.round((Number(ratingSum) * 10000) / (Number(jobs) * 5)) : 0,
        active, allowlisted,
      });
    }
    const spent = await guard.read("spentInWindow", [owner.address]);
    const receipts = await guard.read("receiptCount", []);
    const ownerBal = await token.read("balanceOf", [owner.address]);
    let vault = null;
    if (addr.MockVault) {
      const v = contract("MockVault");
      vault = {
        btcPct: Number(await v.read("btcBps", [])) / 100,
        minPct: Number(await v.read("minBps", [])) / 100,
        maxPct: Number(await v.read("maxBps", [])) / 100,
        maxDriftPct: Number(await v.read("maxDriftBps", [])) / 100,
      };
    }
    res.json({
      network: deployments.network, chainId: deployments.chainId, explorer: deployments.explorer,
      contracts: deployments.contracts,
      owner: owner.address, agent: world?.agent, evaluator: world?.evaluator,
      policy: { perCallCapAUSD: Number(POLICY.perCallCapAUSD), budgetCapAUSD: Number(POLICY.budgetCapAUSD) },
      spentAUSD: Number(BigInt(spent) / ONE),
      receipts: Number(receipts),
      ownerBalanceAUSD: Number(BigInt(ownerBal) / ONE),
      vault,
      providers,
    });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// Last saved run (so the UI shows content without a live run)
app.get("/api/run", (req, res) => {
  const f = path.join(root, "run.json");
  if (!fs.existsSync(f)) return res.json({ steps: [] });
  res.type("json").send(fs.readFileSync(f, "utf8"));
});

// Live streaming run over Server-Sent Events
app.get("/api/stream", async (req, res) => {
  if (running) return res.status(409).json({ error: "a run is already in progress" });
  running = true;
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders?.();
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send("hello", { startedAt: Date.now() });
  try {
    await runDemo((step) => send("step", step), { baseUrl: `http://localhost:${PORT}` });
    send("done", { finishedAt: Date.now() });
  } catch (e) {
    send("error", { message: String(e) });
  } finally {
    running = false;
    res.end();
  }
});

app.listen(PORT, () => {
  console.log(`Sentinel dashboard:   http://localhost:${PORT}`);
  console.log(`Service agents live:  ${BASE_URL}/agent/<slug>/signal`);
});
