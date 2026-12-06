// Deploy the four contracts to Tachi (Bitcoin signet) from the OWNER key and
// wire them together. Writes deployments.json consumed by the agents + UI.
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodeDeployData, encodeFunctionData } from "viem";
import { compileAll } from "./compile.mjs";
import { actor, sendEvm, readEvm, EXPLORER } from "./evm.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const owner = actor(process.env.OWNER_KEY);
const art = compileAll();
console.log("deployer (OWNER):", owner.address);

async function deploy(name, args = []) {
  const { abi, bytecode } = art[name];
  const initCode = encodeDeployData({ abi, bytecode, args });
  const { receipt, link, gasUsed } = await sendEvm(owner, { initCode });
  const address = receipt.contract_address;
  console.log(`  ${name.padEnd(14)} ${address}  gas=${gasUsed}  ${link}`);
  return { name, address, abi, deployTx: link };
}

async function call(a, to, abi, functionName, args) {
  const data = encodeFunctionData({ abi, functionName, args });
  const { link, gasUsed } = await sendEvm(a, { to, data });
  console.log(`  ${functionName}(${args.join(",").slice(0, 48)}) gas=${gasUsed} ${link}`);
  return link;
}

console.log("Deploying contracts...");
const ONE = 10n ** 18n;
const token = await deploy("PaymentToken", [1_000_000n * ONE]);
const registry = await deploy("AgentRegistry", []);
const guard = await deploy("PolicyGuard", [token.address]);
const escrow = await deploy("Escrow", [token.address, registry.address]);

console.log("Wiring...");
// let the escrow write settlement-bound feedback into the registry
await call(owner, registry.address, registry.abi, "setAttestor", [escrow.address, true]);

const deployments = {
  network: "tachi-signet",
  chainId: 1413695561,
  rpc: process.env.TACHI_RPC || "https://rpc-signet.tachibtc.com",
  explorer: EXPLORER,
  deployedAt: new Date().toISOString(),
  deployer: owner.address,
  contracts: {
    PaymentToken: { address: token.address, deployTx: token.deployTx },
    AgentRegistry: { address: registry.address, deployTx: registry.deployTx },
    PolicyGuard: { address: guard.address, deployTx: guard.deployTx },
    Escrow: { address: escrow.address, deployTx: escrow.deployTx },
  },
};
fs.writeFileSync(path.join(root, "deployments.json"), JSON.stringify(deployments, null, 2));
// abis for the agents/UI
const abis = Object.fromEntries(Object.entries(art).map(([n, c]) => [n, c.abi]));
fs.writeFileSync(path.join(root, "abis.json"), JSON.stringify(abis, null, 2));
console.log("wrote deployments.json + abis.json");
