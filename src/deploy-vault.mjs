// Deploy MockVault separately and append it to deployments.json / abis.json so
// the already-deployed core contract addresses stay stable. Wires the buyer
// agent as an authorized rebalancer under a band/drift policy.
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodeDeployData, encodeFunctionData } from "viem";
import { compileAll } from "./compile.mjs";
import { actor, sendEvm } from "./evm.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const owner = actor(process.env.OWNER_KEY);
const agent = actor(process.env.AGENT_KEY);
const art = compileAll();

const INITIAL_BTC_BPS = 6000; // 60% BTC to start
const { abi, bytecode } = art.MockVault;
const initCode = encodeDeployData({ abi, bytecode, args: [INITIAL_BTC_BPS] });
const dep = await sendEvm(owner, { initCode });
const address = dep.receipt.contract_address;
console.log(`MockVault ${address} gas=${dep.gasUsed} ${dep.link}`);

// band 20%-80%, max drift 25% per action; authorize the buyer agent
const set = async (fn, args) => {
  const { link } = await sendEvm(owner, { to: address, data: encodeFunctionData({ abi, functionName: fn, args }) });
  console.log(`  ${fn}(${args.join(",")}) ${link}`);
};
await set("setPolicy", [2000, 8000, 2500]);
await set("setAgent", [agent.address, true]);

const deployments = JSON.parse(fs.readFileSync(path.join(root, "deployments.json"), "utf8"));
deployments.contracts.MockVault = { address, deployTx: dep.link };
fs.writeFileSync(path.join(root, "deployments.json"), JSON.stringify(deployments, null, 2));

const abis = JSON.parse(fs.readFileSync(path.join(root, "abis.json"), "utf8"));
abis.MockVault = abi;
fs.writeFileSync(path.join(root, "abis.json"), JSON.stringify(abis, null, 2));
console.log("appended MockVault to deployments.json + abis.json");
