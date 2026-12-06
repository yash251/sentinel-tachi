// Load deployed addresses + ABIs and expose typed-ish helpers for each contract.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodeFunctionData, decodeFunctionResult, decodeEventLog, decodeErrorResult } from "viem";
import { sendEvm, readEvm, simulate } from "./evm.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const deployments = JSON.parse(fs.readFileSync(path.join(root, "deployments.json"), "utf8"));
export const abis = JSON.parse(fs.readFileSync(path.join(root, "abis.json"), "utf8"));
export const addr = Object.fromEntries(
  Object.entries(deployments.contracts).map(([n, c]) => [n, c.address])
);

export function contract(name) {
  const address = addr[name];
  const abi = abis[name];
  return {
    name,
    address,
    abi,
    /** State-changing call sent by actor `a`. Returns { receipt, hash, link, gasUsed }.
     *  Pass { allowRevert: true } to send a call expected to revert on-chain. */
    send: (a, fn, args = [], opts = {}) => sendEvm(a, { to: address, data: encodeFunctionData({ abi, functionName: fn, args }) }, opts),
    /** Free read. Returns the decoded result. */
    read: async (fn, args = []) => {
      const data = await readEvm(address, encodeFunctionData({ abi, functionName: fn, args }));
      return decodeFunctionResult({ abi, functionName: fn, data });
    },
    /** Simulate a state-changing call (no tx). Returns { ok, reason, gasUsed }. */
    sim: async (from, fn, args = []) => {
      const r = await simulate(from, address, encodeFunctionData({ abi, functionName: fn, args }));
      let reason = r.error;
      if (!r.ok && r.returnData && r.returnData !== "0x") {
        try {
          // try to decode a custom error or Error(string)
          reason = decodeRevert(abi, r.returnData) || reason;
        } catch {}
      }
      return { ok: r.ok, reason, gasUsed: r.gasUsed };
    },
    /** Decode this contract's events out of an EVM receipt's logs. */
    events: (logs) =>
      (logs || [])
        .filter((l) => l.address?.toLowerCase() === address.toLowerCase())
        .map((l) => {
          try {
            return decodeEventLog({ abi, data: l.data, topics: l.topics });
          } catch {
            return null;
          }
        })
        .filter(Boolean),
  };
}

/** Decode a revert payload (custom error or Error(string)) into a readable reason. */
export function decodeRevert(abi, data) {
  try {
    const e = decodeErrorResult({ abi, data });
    if (e.errorName === "Error") return e.args?.[0];
    return `${e.errorName}(${(e.args || []).map((x) => x?.toString?.() ?? String(x)).join(", ")})`;
  } catch {
    return undefined;
  }
}

export { encodeFunctionData, decodeEventLog };
