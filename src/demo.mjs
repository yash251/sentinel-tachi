// The autonomous agent run. One buyer agent discovers service agents on-chain,
// reasons about who to hire, pays them over HTTP 402 through the PolicyGuard,
// consumes their output, and rates them — all while the guard enforces the
// owner's spending policy on Tachi (Bitcoin signet). Produces a step-by-step
// timeline (each on-chain step carries an explorer link) for the dashboard.
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { actor } from "./evm.mjs";
import { contract, addr, deployments, decodeRevert, abis } from "./contracts.mjs";
import { CAPABILITY, PROVIDERS, providerEndpoint, POLICY, ONE, PREMIUM_PRICE_AUSD, BASE_URL } from "./config.mjs";
import { chooseProvider, proposeRebalance } from "./reasoner.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const owner = actor(process.env.OWNER_KEY);
const agent = actor(process.env.AGENT_KEY);
const evaluator = actor(process.env.EVALUATOR_KEY);

const token = contract("PaymentToken");
const registry = contract("AgentRegistry");
const guard = contract("PolicyGuard");
const escrow = contract("Escrow");

const ausd = (wei) => (Number(BigInt(wei) / 10n ** 14n) / 10000).toString();
const randInvoice = () => "0x" + randomBytes(32).toString("hex");

async function callService(baseUrl, slug, q = {}) {
  const url = new URL(`${baseUrl}/agent/${slug}/signal`);
  for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v);
  const r = await fetch(url);
  return { status: r.status, body: await r.json() };
}

/** Run the whole demo, calling emit(step) for each step. */
export async function runDemo(emit, { baseUrl = BASE_URL } = {}) {
  let seq = 0;
  const steps = [];
  const push = (s) => {
    const step = { seq: seq++, t: Date.now(), ...s };
    steps.push(step);
    try { emit && emit(step); } catch {}
    return step;
  };

  const info = (scenario, title, detail, extra = {}) => push({ scenario, kind: "info", title, detail, ...extra });
  const link = (hash) => `${deployments.explorer}/tx/${hash}`;

  // Resolve providers to their on-chain ids + addresses.
  const provMeta = {};
  for (const p of PROVIDERS) provMeta[p.slug] = { ...p, address: actor(process.env[`${p.role}_KEY`]).address };

  // ---- Scenario 0: the world ----
  info("World", "Deployed on Tachi (Bitcoin signet)",
    `PolicyGuard, AgentRegistry, Escrow and the aUSD token are live on signet (chain ${deployments.chainId}).`,
    { kind: "onchain", data: { contracts: deployments.contracts }, link: deployments.contracts.PolicyGuard.deployTx });

  const perCallCapWei = POLICY.perCallCapAUSD * ONE;
  const budgetCapWei = POLICY.budgetCapAUSD * ONE;
  // Owner (re)applies the policy, which also resets the rolling budget window so
  // each run starts clean. In production the window just elapses on its own.
  const policyTx = await guard.send(owner, "setPolicy", [budgetCapWei, perCallCapWei, POLICY.windowSecs]);
  info("World", "Owner sets the on-chain spending policy",
    `Per-call cap ${POLICY.perCallCapAUSD} aUSD · rolling budget ${POLICY.budgetCapAUSD} aUSD · allowlist enforced. The agent holds no custody — it can only ask the guard to pay.`,
    { kind: "onchain", link: policyTx.link, data: { perCallCapAUSD: POLICY.perCallCapAUSD.toString(), budgetCapAUSD: POLICY.budgetCapAUSD.toString() } });

  // Reset the mock vault to 60% BTC so each run tells the same story.
  if (addr.MockVault) {
    const v0 = contract("MockVault");
    if (Number(await v0.read("btcBps", [])) !== 6000) {
      await v0.send(owner, "setPolicy", [0, 10000, 10000]);
      await v0.send(owner, "rebalance", [6000, "init to 60% for demo"]);
      await v0.send(owner, "setPolicy", [2000, 8000, 2500]);
    }
  }

  // ===================================================================
  // Scenario 1 — Discover, hire, pay (x402), consume, rate  [ALLOWED]
  // ===================================================================
  info("Hire (allowed)", "Agent discovers services on-chain", `Querying AgentRegistry.discover("${CAPABILITY}")…`, { kind: "onchain" });
  const ids = (await registry.read("discover", [CAPABILITY])).map((x) => Number(x));
  const candidates = [];
  for (const id of ids) {
    const a = await registry.read("agents", [BigInt(id)]);
    // agents(id) => (owner, payTo, capability, endpoint, pricePerCall, jobs, ratingSum, active)
    const [, payTo, capability, endpoint, pricePerCall, jobs, ratingSum, active] = a;
    if (!active) continue;
    const jobsN = Number(jobs), ratingSumN = Number(ratingSum);
    const ratingBps = jobsN ? Math.round((ratingSumN * 10000) / (jobsN * 5)) : 0;
    candidates.push({
      id, payTo, capability, endpoint,
      price: Number(BigInt(pricePerCall) / ONE),
      priceWei: BigInt(pricePerCall), jobs: jobsN, ratingBps,
      name: PROVIDERS.find((p) => p.slug && providerEndpoint(p.slug) === endpoint)?.name || endpoint,
      slug: PROVIDERS.find((p) => providerEndpoint(p.slug) === endpoint)?.slug,
    });
  }
  push({ scenario: "Hire (allowed)", kind: "onchain", title: "Discovered candidates", detail: `${candidates.length} active "${CAPABILITY}" agents on-chain.`, data: { candidates: candidates.map(({ priceWei, ...c }) => c) } });

  const decision = await chooseProvider(CAPABILITY, candidates.map(({ priceWei, ...c }) => c), Number(POLICY.perCallCapAUSD));
  const chosen = candidates.find((c) => c.id === decision.chosenId) || candidates[0];
  push({ scenario: "Hire (allowed)", kind: "decision", title: `Agent chose ${chosen.name}`, detail: decision.reason, data: { brain: decision.brain, chosenId: chosen.id } });

  // HTTP 402 handshake
  const r402 = await callService(baseUrl, chosen.slug);
  push({ scenario: "Hire (allowed)", kind: "http", title: `HTTP ${r402.status} from ${chosen.name}`, detail: `Service demands ${r402.body.price} aUSD for a ${CAPABILITY}. Invoice issued.`, data: { invoiceId: r402.body.invoiceId, amountWei: r402.body.amountWei } });
  const invoiceId = r402.body.invoiceId;
  const amountWei = BigInt(r402.body.amountWei);

  // Preflight the payment against the policy (free read)
  const [okPay, whyPay] = await guard.read("check", [owner.address, chosen.payTo, amountWei]);
  push({ scenario: "Hire (allowed)", kind: okPay ? "allow" : "reject", title: "PolicyGuard preflight", detail: `check(owner, ${chosen.name}, ${ausd(amountWei)} aUSD) → ${okPay ? "ALLOW" : "REJECT"} (${whyPay})`, status: okPay ? "ok" : "rejected" });

  // Pay through the guard (the agent operator signs; guard enforces + settles)
  const pay = await guard.send(agent, "authorizeAndPay", [owner.address, chosen.payTo, amountWei, invoiceId]);
  const receiptEv = guard.events(pay.receipt.logs).find((e) => e.eventName === "PaymentReceipt");
  push({ scenario: "Hire (allowed)", kind: "onchain", title: "Payment settled on Bitcoin signet", status: "ok", detail: `Agent paid ${ausd(amountWei)} aUSD to ${chosen.name}. On-chain receipt #${receiptEv?.args.receiptId}.`, link: pay.link, data: { receiptId: receiptEv?.args.receiptId?.toString() } });

  // Consume the paid service
  const got = await callService(baseUrl, chosen.slug, { invoice: invoiceId, tx: pay.hash });
  const signal = got.body.signal;
  push({ scenario: "Hire (allowed)", kind: "http", title: `HTTP ${got.status} — signal delivered`, detail: `${chosen.name}: BTC risk ${signal.riskScore}/100 (${signal.regime}), vol ${signal.annualizedVolPct}%.`, data: { signal } });

  // Reason over the signal → propose a mock-vault rebalance (guarded DeFi)
  const position = { btcPct: 60 };
  const proposal = await proposeRebalance(signal, position);
  push({ scenario: "Hire (allowed)", kind: "decision", title: "Agent proposes a vault rebalance", detail: `${position.btcPct}% → ${proposal.targetBtcPct}% BTC. ${proposal.reason}`, data: { brain: proposal.brain, from: position.btcPct, to: proposal.targetBtcPct } });

  // Rate the provider on-chain (reputation)
  const rate = await registry.send(agent, "recordFeedback", [BigInt(chosen.id), 5, invoiceId, "fast, accurate signal"]);
  push({ scenario: "Hire (allowed)", kind: "onchain", title: "Agent rated the provider on-chain", status: "ok", detail: `5/5 feedback recorded for ${chosen.name}, bound to invoice.`, link: rate.link });

  // ===================================================================
  // Guarded DeFi — the vault applies the rebalance, but only within policy
  // ===================================================================
  if (addr.MockVault) {
    const vault = contract("MockVault");
    const fromBps = Number(await vault.read("btcBps", []));
    const minB = Number(await vault.read("minBps", []));
    const maxB = Number(await vault.read("maxBps", []));
    const drift = Number(await vault.read("maxDriftBps", []));
    info("Guarded DeFi (vault)", "Agent acts on its proposal — on-chain, under a band/drift policy",
      `MockVault policy: allocation must stay in ${minB / 100}–${maxB / 100}% BTC, and may move at most ${drift / 100}% per action. The agent can propose; the vault enforces.`);
    // policy-respecting step toward the LLM target
    let target = Math.round(proposal.targetBtcPct * 100);
    target = Math.max(fromBps - drift, Math.min(fromBps + drift, target));
    target = Math.max(minB, Math.min(maxB, target));
    const [okV, whyV] = await vault.read("check", [target]);
    push({ scenario: "Guarded DeFi (vault)", kind: okV ? "allow" : "reject", status: okV ? "ok" : "rejected", title: "Vault preflight", detail: `rebalance ${fromBps / 100}% → ${target / 100}% BTC → ${okV ? "ALLOW" : "REJECT"} (${whyV})` });
    const rb = await vault.send(agent, "rebalance", [target, `risk ${signal.riskScore}/100 (${signal.regime})`]);
    const rbEv = vault.events(rb.receipt.logs).find((e) => e.eventName === "Rebalanced");
    push({ scenario: "Guarded DeFi (vault)", kind: "onchain", status: "ok", title: "Vault rebalanced on-chain", detail: `Allocation moved ${Number(rbEv?.args.fromBps) / 100}% → ${Number(rbEv?.args.toBps) / 100}% BTC within policy.`, link: rb.link, data: { from: fromBps / 100, to: target / 100 } });

    // A "panic"/adversarial proposal that the vault must refuse: dump to 5%.
    const panic = 500;
    info("Guarded DeFi (vault)", "A panic signal tells the agent to dump to 5% BTC", `A bad (or adversarial) model output proposes liquidating almost entirely — well outside the owner's band.`);
    const [okP, whyP] = await vault.read("check", [panic]);
    push({ scenario: "Guarded DeFi (vault)", kind: "reject", status: "rejected", title: "Vault preflight → REJECT", detail: `rebalance → 5% BTC → ${whyP}` });
    const rbX = await vault.send(agent, "rebalance", [panic, "panic: liquidate to 5%"], { allowRevert: true });
    const whyX = rbX.receipt.status === 1 ? "unexpectedly succeeded" : (decodeRevert(abis.MockVault, rbX.receipt.return_data) || rbX.receipt.error || "reverted");
    push({ scenario: "Guarded DeFi (vault)", kind: "reject", status: "rejected", title: "On-chain revert — bad action blocked", detail: `rebalance reverted: ${whyX}. The vault stayed within the owner's band; a wrong model output could not move it.`, link: rbX.link });
  }

  // ===================================================================
  // Scenario 2 — Guard blocks an unknown payee  [REJECTED]
  // ===================================================================
  const nyx = candidates.find((c) => c.slug === "nyx") || provMeta.nyx;
  const nyxPayTo = nyx.payTo || provMeta.nyx.address;
  const nyxWei = (nyx.priceWei) || (PROVIDERS.find((p) => p.slug === "nyx").priceAUSD * ONE);
  info("Guard: payee", "Agent eyes a cheaper, unproven provider", `${provMeta.nyx.name} is cheaper (${ausd(nyxWei)} aUSD) but is NOT on the owner's allowlist.`);
  const [okB, whyB] = await guard.read("check", [owner.address, nyxPayTo, nyxWei]);
  push({ scenario: "Guard: payee", kind: "reject", status: "rejected", title: "PolicyGuard preflight → REJECT", detail: `check(owner, ${provMeta.nyx.name}, ${ausd(nyxWei)} aUSD) → ${whyB}` });
  const bInv = randInvoice();
  const payB = await guard.send(agent, "authorizeAndPay", [owner.address, nyxPayTo, nyxWei, bInv], { allowRevert: true });
  const whyBchain = payB.receipt.status === 1 ? "unexpectedly succeeded" : (decodeRevert(abis.PolicyGuard, payB.receipt.return_data) || payB.receipt.error || "reverted");
  push({ scenario: "Guard: payee", kind: "reject", status: "rejected", title: "On-chain revert — funds never moved", detail: `authorizeAndPay reverted: ${whyBchain}. The failed tx is on signet; no aUSD left the owner.`, link: payB.link });

  // ===================================================================
  // Scenario 3 — Guard blocks an over-cap payment  [REJECTED]
  // ===================================================================
  const premWei = PREMIUM_PRICE_AUSD * ONE;
  info("Guard: per-call cap", "Agent tries a premium tier above the per-call cap", `Premium analysis costs ${PREMIUM_PRICE_AUSD} aUSD; the owner's per-call cap is ${POLICY.perCallCapAUSD} aUSD.`);
  const [okC, whyC] = await guard.read("check", [owner.address, chosen.payTo, premWei]);
  push({ scenario: "Guard: per-call cap", kind: "reject", status: "rejected", title: "PolicyGuard preflight → REJECT", detail: `check(owner, ${chosen.name}, ${PREMIUM_PRICE_AUSD} aUSD) → ${whyC}` });
  const payC = await guard.send(agent, "authorizeAndPay", [owner.address, chosen.payTo, premWei, randInvoice()], { allowRevert: true });
  const whyCchain = payC.receipt.status === 1 ? "unexpectedly succeeded" : (decodeRevert(abis.PolicyGuard, payC.receipt.return_data) || payC.receipt.error || "reverted");
  push({ scenario: "Guard: per-call cap", kind: "reject", status: "rejected", title: "On-chain revert — over per-call cap", detail: `authorizeAndPay reverted: ${whyCchain}.`, link: payC.link });

  // ===================================================================
  // Scenario 4 — Guard blocks an over-budget payment  [REJECTED]
  // ===================================================================
  const spent = await guard.read("spentInWindow", [owner.address]);
  const againWei = chosen.priceWei; // another 40 aUSD payment
  info("Guard: budget", "Agent tries another in-cap payment, but the rolling budget is nearly spent",
    `Already spent ${ausd(spent)} aUSD this window; budget is ${POLICY.budgetCapAUSD} aUSD. Another ${ausd(againWei)} aUSD would blow it.`);
  const [okD, whyD] = await guard.read("check", [owner.address, chosen.payTo, againWei]);
  push({ scenario: "Guard: budget", kind: "reject", status: "rejected", title: "PolicyGuard preflight → REJECT", detail: `check(owner, ${chosen.name}, ${ausd(againWei)} aUSD) → ${whyD}` });
  const payD = await guard.send(agent, "authorizeAndPay", [owner.address, chosen.payTo, againWei, randInvoice()], { allowRevert: true });
  const whyDchain = payD.receipt.status === 1 ? "unexpectedly succeeded" : (decodeRevert(abis.PolicyGuard, payD.receipt.return_data) || payD.receipt.error || "reverted");
  push({ scenario: "Guard: budget", kind: "reject", status: "rejected", title: "On-chain revert — over rolling budget", detail: `authorizeAndPay reverted: ${whyDchain}.`, link: payD.link });

  // ===================================================================
  // Scenario 5 — Hire via escrow with a designated evaluator (ERC-8183)
  // ===================================================================
  info("Escrow (hire)", "Owner hires via escrow with a designated evaluator", `Funds are locked on-chain and only released if the evaluator approves the work.`);
  const escAmtWei = 30n * ONE;
  const escInv1 = randInvoice();
  const open1 = await escrow.send(owner, "openJob", [chosen.payTo, BigInt(chosen.id), evaluator.address, escAmtWei, escInv1]);
  const jobEv1 = escrow.events(open1.receipt.logs).find((e) => e.eventName === "JobOpened");
  const jobId1 = jobEv1?.args.jobId;
  push({ scenario: "Escrow (hire)", kind: "onchain", status: "ok", title: `Escrow job #${jobId1} opened`, detail: `${ausd(escAmtWei)} aUSD locked for ${chosen.name}; evaluator = ${evaluator.address.slice(0, 10)}…`, link: open1.link });

  // Evaluator reviews the delivered signal and approves → release + bound feedback
  push({ scenario: "Escrow (hire)", kind: "decision", title: "Evaluator agent reviews the work", detail: `Signal was fresh and within spec → APPROVE and release escrow.` });
  const appr = await escrow.send(evaluator, "approve", [jobId1, 5, "evaluator: delivery accepted"]);
  push({ scenario: "Escrow (hire)", kind: "onchain", status: "ok", title: `Escrow released to ${chosen.name}`, detail: `Evaluator approved job #${jobId1}; ${ausd(escAmtWei)} aUSD released and a settlement-bound 5/5 written to the registry.`, link: appr.link });

  // A second job that the evaluator REJECTS → buyer refunded
  const escInv2 = randInvoice();
  const open2 = await escrow.send(owner, "openJob", [chosen.payTo, BigInt(chosen.id), evaluator.address, 20n * ONE, escInv2]);
  const jobId2 = escrow.events(open2.receipt.logs).find((e) => e.eventName === "JobOpened")?.args.jobId;
  push({ scenario: "Escrow (reject)", kind: "onchain", status: "ok", title: `Escrow job #${jobId2} opened`, detail: `${ausd(20n * ONE)} aUSD locked for a second task.`, link: open2.link });
  push({ scenario: "Escrow (reject)", kind: "decision", title: "Evaluator rejects substandard work", detail: `Delivery was stale / out of spec → REJECT and refund the buyer.` });
  const rej = await escrow.send(evaluator, "reject", [jobId2, "evaluator: stale data, out of spec"]);
  push({ scenario: "Escrow (reject)", kind: "reject", status: "rejected", title: "Escrow refunded to the buyer", detail: `Evaluator rejected job #${jobId2}; ${ausd(20n * ONE)} aUSD refunded. The service was not paid.`, link: rej.link });

  // ---- Summary ----
  const finalAgent = await registry.read("agents", [BigInt(chosen.id)]);
  const jobsF = Number(finalAgent[5]), sumF = Number(finalAgent[6]);
  const receipts = await guard.read("receiptCount", []);
  push({ scenario: "Summary", kind: "info", title: "Run complete", detail: `${chosen.name} reputation: ${(sumF / jobsF).toFixed(2)}/5 over ${jobsF} jobs · ${receipts} on-chain payment receipts · 1 paid hire, a policy-capped vault rebalance, 4 blocked actions (unknown payee, over-cap, over-budget, out-of-band rebalance), escrow approve + refund — all on Tachi signet.`, data: { jobs: jobsF, ratingSum: sumF, receipts: Number(receipts) } });

  const run = { startedAt: steps[0]?.t, finishedAt: Date.now(), explorer: deployments.explorer, steps };
  fs.writeFileSync(path.join(root, "run.json"), JSON.stringify(run, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  return run;
}

// Standalone: start the service agents, run the demo, write run.json, exit.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { makeApp } = await import("./agents/service-agent.mjs");
  const { PORT } = await import("./config.mjs");
  const server = makeApp().listen(PORT, async () => {
    try {
      await runDemo((s) => {
        const tag = s.status === "rejected" ? "✗" : s.link ? "⛓" : "·";
        console.log(`${tag} [${s.scenario}] ${s.title}${s.detail ? " — " + s.detail : ""}${s.link ? "\n    " + s.link : ""}`);
      });
      console.log("\nwrote run.json");
    } catch (e) {
      console.error("demo failed:", e);
      process.exitCode = 1;
    } finally {
      server.close();
    }
  });
}
