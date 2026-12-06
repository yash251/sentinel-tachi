// One-time on-chain seeding of the demo world on Tachi signet:
//  - each service agent registers itself in the AgentRegistry
//  - the owner mints/holds aUSD and approves the PolicyGuard to spend it
//  - the owner sets a spending policy, allowlists provider A (NOT B), and
//    authorizes the buyer agent operator to spend under the policy
//  - provider A gets a little starting reputation so the reasoner can prefer it
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { maxUint256 } from "viem";
import { actor } from "./evm.mjs";
import { contract, addr } from "./contracts.mjs";
import { PROVIDERS, providerEndpoint, POLICY, ONE } from "./config.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const owner = actor(process.env.OWNER_KEY);
const agent = actor(process.env.AGENT_KEY);

const token = contract("PaymentToken");
const registry = contract("AgentRegistry");
const guard = contract("PolicyGuard");

const log = (s) => console.log(s);

// 1) Register both service agents (each from its own key, so owner = that agent)
const registered = [];
for (const p of PROVIDERS) {
  const a = actor(process.env[`${p.role}_KEY`]);
  const endpoint = providerEndpoint(p.slug);
  const r = await registry.send(a, "register", [p.name, p.capability, endpoint, p.priceAUSD * ONE, a.address]);
  const ev = registry.events(r.receipt.logs).find((e) => e.eventName === "AgentRegistered");
  const id = Number(ev.args.id);
  registered.push({ ...p, id, address: a.address, endpoint });
  log(`registered #${id} ${p.name} (${p.slug}) price=${p.priceAUSD} aUSD payTo=${a.address} ${r.link}`);
}

// 2) Owner funds the buyer flow: approve the guard to pull aUSD from the owner.
{
  const r = await token.send(owner, "approve", [addr.PolicyGuard, maxUint256]);
  log(`owner approved PolicyGuard to spend aUSD ${r.link}`);
}
// Fund the escrow path too: owner approves Escrow.
{
  const r = await token.send(owner, "approve", [addr.Escrow, maxUint256]);
  log(`owner approved Escrow to pull aUSD ${r.link}`);
}

// 3) Owner sets the on-chain spending policy.
{
  const r = await guard.send(owner, "setPolicy", [POLICY.budgetCapAUSD * ONE, POLICY.perCallCapAUSD * ONE, POLICY.windowSecs]);
  log(`owner set policy: budget=${POLICY.budgetCapAUSD} perCall=${POLICY.perCallCapAUSD} aUSD/day ${r.link}`);
}

// 4) Allowlist provider A ONLY (B stays blocked on purpose).
const A = registered.find((p) => p.slug === "helios");
const B = registered.find((p) => p.slug === "nyx");
{
  const r = await guard.send(owner, "setPayee", [A.address, true]);
  log(`owner allowlisted ${A.name} (${A.address}) ${r.link}`);
}

// 5) Authorize the buyer agent operator to spend under the owner's policy.
{
  const r = await guard.send(owner, "setAgent", [agent.address, true]);
  log(`owner authorized buyer agent ${agent.address} ${r.link}`);
}

// 6) Give provider A some starting reputation (owner is a default attestor).
for (const score of [5, 4, 5]) {
  const r = await registry.send(owner, "recordFeedback", [A.id, score, "0x" + "00".repeat(32), "seed"]);
  log(`seeded feedback ${score}/5 for ${A.name} ${r.link}`);
}

const world = {
  providers: registered,
  owner: owner.address,
  agent: agent.address,
  evaluator: actor(process.env.EVALUATOR_KEY).address,
  policy: { ...POLICY, budgetCapAUSD: POLICY.budgetCapAUSD.toString(), perCallCapAUSD: POLICY.perCallCapAUSD.toString(), windowSecs: POLICY.windowSecs.toString() },
  allowlisted: [A.address],
};
fs.writeFileSync(path.join(root, "world.json"), JSON.stringify(world, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
log("wrote world.json");
