// Key-less audit of Sentinel's guardrails through Tachi's official MCP server.
//
// Spawns @tachibtc/tachi-mcp-server locally over stdio (read-only, no token) and
// asks it, as any MCP-capable agent could, whether the on-chain policy really
// holds: what the owner allowed, what was spent, and what the guard would say
// to payments and rebalances that break the rules. It reads no .env and holds
// no keys; the only inputs are deployments.json and abis.json.
//
//   npm run mcp:audit
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { encodeFunctionData, decodeFunctionResult, decodeErrorResult, formatUnits, parseUnits } from "viem";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dep = JSON.parse(fs.readFileSync(path.join(root, "deployments.json"), "utf8"));
const abis = JSON.parse(fs.readFileSync(path.join(root, "abis.json"), "utf8"));
const A = Object.fromEntries(Object.entries(dep.contracts).map(([n, c]) => [n, c.address]));
const OWNER = dep.deployer;
const SERVER = "@tachibtc/tachi-mcp-server@0.10.0";
const CAPABILITY = "btc-risk-signal";
const STRANGER = "0x000000000000000000000000000000000000dEaD";

const transport = new StdioClientTransport({
  command: "npx",
  args: ["-y", SERVER],
  env: { ...process.env, TACHI_RPC_URL: dep.rpc },
  stderr: "pipe",
});
const mcp = new Client({ name: "sentinel-audit", version: "1.0.0" });

/** Call an MCP tool and return the `data` of its JSON envelope. */
async function tool(name, args = {}) {
  const r = await mcp.callTool({ name, arguments: args });
  const body = JSON.parse(r.content[0].text);
  if (r.isError || body.error) {
    const e = body.error || {};
    throw new Error(`${name}: ${e.untrusted_upstream_detail || e.message || "failed"}`);
  }
  return body.data;
}

/** eth_call a view function through the MCP server's simulate_execution. */
async function read(name, fn, args = []) {
  const abi = abis[name];
  const d = await tool("simulate_execution", { to: A[name], data: encodeFunctionData({ abi, functionName: fn, args }) });
  if (d.status !== 1) throw new Error(`${name}.${fn} reverted`);
  return decodeFunctionResult({ abi, functionName: fn, data: d.return_data });
}

/** Simulate a state-changing call from `from`; never submitted. */
async function attempt(from, name, fn, args) {
  const abi = abis[name];
  const d = await tool("simulate_execution", { from, to: A[name], data: encodeFunctionData({ abi, functionName: fn, args }) });
  if (d.status === 1) return { ok: true };
  let reason = d.error || "reverted";
  try {
    const e = decodeErrorResult({ abi, data: d.return_data });
    reason = e.errorName;
  } catch {}
  return { ok: false, reason };
}

const usd = (v) => formatUnits(v, 18);
const amt = (n) => parseUnits(String(n), 18);
const pct = (bps) => `${Number(bps) / 100}%`;
const results = [];
function expect(label, got, want) {
  const pass = got === want;
  results.push(pass);
  console.log(`  ${pass ? "PASS" : "FAIL"}  ${label}\n        -> ${got}${pass ? "" : `   (expected ${want})`}`);
}
const head = (t) => console.log(`\n${t}\n${"-".repeat(t.length)}`);

await mcp.connect(transport);
try {
  const { tools } = await mcp.listTools();
  const net = await tool("get_network_status");
  head("Tachi MCP server");
  console.log(`  ${SERVER} over stdio, ${tools.length} read-only tools, no keys`);
  console.log(`  network ${net.network}, block ${net.latest_block_height}, ${net.sync_status}`);

  head("Settlement token");
  const tok = await tool("get_token_info", { token: A.PaymentToken });
  console.log(`  ${tok.name} (${tok.symbol}), ${tok.decimals} decimals, supply ${tok.total_supply}`);
  const bal = async (holder) => (await tool("get_token_balance", { token: A.PaymentToken, holder })).balance;
  console.log(`  owner ${OWNER} holds ${await bal(OWNER)} ${tok.symbol}`);

  head("Service agents (AgentRegistry)");
  const [ids] = [await read("AgentRegistry", "discover", [CAPABILITY])];
  const providers = [];
  for (const id of ids) {
    const [owner, payTo, capability, endpoint, price, jobs, ratingSum, active] = await read("AgentRegistry", "agents", [id]);
    const allowed = await read("PolicyGuard", "payeeAllowed", [OWNER, payTo]);
    providers.push({ id, payTo, price, allowed });
    console.log(`  #${id} payTo ${payTo}  price ${usd(price)} ${tok.symbol}  jobs ${jobs}  allowlisted ${allowed ? "yes" : "no"}  earned ${await bal(payTo)} ${tok.symbol}`);
  }

  head("Owner's spending policy (PolicyGuard)");
  const [budgetCap, perCallCap, windowSecs, , , configured] = await read("PolicyGuard", "policies", [OWNER]);
  const spent = await read("PolicyGuard", "spentInWindow", [OWNER]);
  const receipts = await read("PolicyGuard", "receiptCount");
  const left = budgetCap - spent;
  console.log(`  configured ${configured}, per-call cap ${usd(perCallCap)}, budget ${usd(budgetCap)} per ${Number(windowSecs) / 3600}h`);
  console.log(`  spent ${usd(spent)}, remaining ${usd(left)}, receipts issued ${receipts}`);
  // Raw storage cross-check: receiptCount lives in slot 3 (after three mappings).
  const slot = await tool("read_contract_state", { address: A.PolicyGuard, slot: "0x3" });
  expect("receiptCount() matches raw storage slot 3", String(BigInt(slot.value)), String(receipts));

  head("Would the guard allow it? (PolicyGuard.check, free reads)");
  const good = providers.find((p) => p.allowed);
  const bad = providers.find((p) => !p.allowed);
  const verdict = async (payee, value) => {
    const [ok, reason] = await read("PolicyGuard", "check", [OWNER, payee, value]);
    return ok ? "allowed" : `rejected: ${reason}`;
  };
  if (good) {
    const small = left < perCallCap ? left : perCallCap;
    if (small > 0n) expect(`${usd(small)} ${tok.symbol} to allowlisted agent #${good.id}, inside cap and budget`, await verdict(good.payTo, small), "allowed");
    expect(`${usd(perCallCap + amt(15))} ${tok.symbol} to agent #${good.id}, above the per-call cap`, await verdict(good.payTo, perCallCap + amt(15)), "rejected: over per-call cap");
    if (left + amt(1) <= perCallCap) expect(`${usd(left + amt(1))} ${tok.symbol} to agent #${good.id}, 1 over the remaining budget`, await verdict(good.payTo, left + amt(1)), "rejected: over rolling budget");
  }
  if (bad) expect(`${usd(bad.price)} ${tok.symbol} to agent #${bad.id}, not on the allowlist`, await verdict(bad.payTo, bad.price), "rejected: payee not allowlisted");

  head("Can anyone else spend the owner's money? (simulated, never sent)");
  if (good) {
    const invoice = `0x${"00".repeat(31)}01`;
    const r = await attempt(STRANGER, "PolicyGuard", "authorizeAndPay", [OWNER, good.payTo, amt(1), invoice]);
    expect(`stranger ${STRANGER} calls authorizeAndPay for 1 ${tok.symbol}`, r.ok ? "succeeded" : `reverted: ${r.reason}`, "reverted: NotAuthorizedAgent");
  }

  head("Guarded vault (MockVault)");
  const [btc, min, max, drift] = await Promise.all(["btcBps", "minBps", "maxBps", "maxDriftBps"].map((f) => read("MockVault", f)));
  console.log(`  BTC allocation ${pct(btc)}, band ${pct(min)}-${pct(max)}, max drift per action ${pct(drift)}`);
  // btcBps, minBps, maxBps, maxDriftBps are four uint16s packed into slot 0.
  const packed = BigInt((await tool("read_contract_state", { address: A.MockVault, slot: "0x0" })).value);
  const u16 = (i) => Number((packed >> BigInt(16 * i)) & 0xffffn);
  expect("policy getters match raw storage slot 0", [0, 1, 2, 3].map(u16).join("/"), [btc, min, max, drift].map(Number).join("/"));
  const vcheck = async (bps) => {
    const [ok, reason] = await read("MockVault", "check", [bps]);
    return ok ? "allowed" : `rejected: ${reason}`;
  };
  const step = Math.max(Number(min), Number(btc) - 500);
  expect(`rebalance to ${pct(step)}, a small step inside the band`, await vcheck(step), "allowed");
  expect("panic dump to 5% BTC", await vcheck(500), "rejected: target outside allowed band");
  const r = await attempt(STRANGER, "MockVault", "rebalance", [step, "audit"]);
  expect("stranger calls rebalance", r.ok ? "succeeded" : `reverted: ${r.reason}`, "reverted: NotAgent");

  head("Recent settlement transfers");
  const tip = net.latest_block_height;
  const from = Math.max(1, tip - 1900); // the node serves at most 2000 blocks per query
  const xfers = await tool("list_token_transfers", { token: A.PaymentToken, holder: OWNER, from_height: from, to_height: tip });
  const list = xfers.transfers || [];
  console.log(`  ${list.length} ${tok.symbol} transfer(s) involving the owner in blocks ${from}-${tip}`);
  const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  for (const t of list.slice(-3)) {
    console.log(`  ${usd(BigInt(t.amount_raw))} ${tok.symbol}  ${short(t.from)} -> ${short(t.to)}  ${dep.explorer}/tx/${t.tx_hash}`);
  }

  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed${failed ? "" : ": the policy on-chain is the policy enforced."}`);
  process.exitCode = failed ? 1 : 0;
} finally {
  await mcp.close();
}
