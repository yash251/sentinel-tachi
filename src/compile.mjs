// Compile every contract in /contracts with solc, targeting Tachi's EVM (cancun),
// with the optimizer on so deploys stay under the 1,000,000 gas-per-tx limit.
import solc from "solc";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "contracts");

export function compileAll() {
  const sources = {};
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith(".sol")) sources[f] = { content: fs.readFileSync(path.join(dir, f), "utf8") };
  }
  const input = {
    language: "Solidity",
    sources,
    settings: {
      evmVersion: "cancun",
      optimizer: { enabled: true, runs: 1 }, // optimize for deploy size (1M gas/tx cap)
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const out = JSON.parse(solc.compile(JSON.stringify(input)));
  const errs = (out.errors || []).filter((e) => e.severity === "error");
  if (errs.length) {
    throw new Error("solc errors:\n" + errs.map((e) => e.formattedMessage).join("\n"));
  }
  const artifacts = {};
  for (const file of Object.keys(out.contracts || {})) {
    for (const name of Object.keys(out.contracts[file])) {
      const c = out.contracts[file][name];
      artifacts[name] = { abi: c.abi, bytecode: "0x" + c.evm.bytecode.object };
    }
  }
  return artifacts;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = compileAll();
  for (const [n, c] of Object.entries(a)) {
    console.log(n.padEnd(16), (c.bytecode.length / 2 - 1), "bytes");
  }
  fs.writeFileSync(path.join(root, "artifacts.json"), JSON.stringify(a));
  console.log("wrote artifacts.json");
}
