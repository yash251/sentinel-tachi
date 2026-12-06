// Shared Tachi EVM helpers: one actor = one secp256k1 key whose BIP-340 x-only
// pubkey owns VTXOs (pays gas in sats) and whose EVM address is msg.sender.
import { schnorr, secp256k1 } from "@noble/curves/secp256k1.js";
import {
  TachiClient,
  evmAddressFromPubKey,
  buildDeployTx,
  buildCallTx,
  signEVMTx,
  evmTxHash,
  maxGasFeeSats,
} from "@tachibtc/tachi-sdk-ts";

export const RPC = process.env.TACHI_RPC || "https://rpc-signet.tachibtc.com";
export const EXPLORER = "https://signet.tachibtcscan.com";
export const client = new TachiClient({ baseUrl: RPC, timeoutMs: 60000 });

/** Build an actor from a 32-byte hex private key (even-Y, see scripts/keygen). */
export function actor(hexKey) {
  const key = Uint8Array.from(Buffer.from(hexKey, "hex"));
  const pubKey = Buffer.from(schnorr.getPublicKey(key)).toString("hex"); // x-only
  const address = evmAddressFromPubKey(pubKey);
  const signer = (sigHash) => schnorr.sign(sigHash, key);
  return { key, pubKey, address, signer };
}

export async function spendable(pubKey) {
  const { vtxos } = await client.getAddressVtxos(pubKey);
  const coins = vtxos.filter((v) => !v.spent && !v.locked);
  return {
    ids: coins.map((v) => v.id),
    total: coins.reduce((s, v) => s + BigInt(v.amount), 0n),
  };
}

export async function waitForReceipt(hash, tries = 90) {
  for (let i = 0; i < tries; i++) {
    try {
      return await client.getEvmReceipt(hash);
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  throw new Error(`no receipt for ${hash}`);
}

/** Deploy init code or call a contract. Returns { receipt, hash, link }.
 *  opts.allowRevert: send even if the call would revert (to produce a real
 *  on-chain rejection artifact); the returned receipt will have status 0. */
export async function sendEvm(a, build, opts = {}) {
  const sim = await client.evmCall(
    "initCode" in build
      ? { from: a.address, data: build.initCode }
      : { from: a.address, to: build.to, data: build.data }
  );
  if (sim.status !== 1 && !opts.allowRevert) throw new Error(`simulation failed: ${sim.error || "revert"} ${sim.return_data || ""}`);
  if (sim.status === 1 && sim.gas_used > 1_000_000) throw new Error(`gas ${sim.gas_used} exceeds 1M per-tx limit`);
  // Headroom for runtime variance, but never above Tachi's hard 1M-gas/tx cap.
  // On an intended revert, sim.gas_used is partial, so floor it at a safe value.
  const base = sim.status === 1 ? sim.gas_used : Math.max(sim.gas_used || 0, 120000);
  let gasLimit = BigInt(Math.ceil(base * 1.25));
  if (gasLimit > 1_000_000n) gasLimit = 1_000_000n;
  const coins = await spendable(a.pubKey);
  const maxFee = maxGasFeeSats({ gasLimit, gasPrice: 1n });
  if (coins.total <= maxFee) throw new Error(`actor ${a.address} out of sats (have ${coins.total}, need > ${maxFee})`);
  const common = {
    inputs: coins.ids,
    outputs: [{ owner: a.pubKey, amount: coins.total - maxFee }],
    pubKey: a.pubKey,
    nonce: await client.getEvmNonce(a.pubKey),
    gasLimit,
    gasPrice: 1n,
  };
  const tx = await signEVMTx(
    "initCode" in build
      ? buildDeployTx({ ...common, initCode: build.initCode })
      : buildCallTx({ ...common, to: build.to, data: build.data }),
    a.signer
  );
  const res = await client.sendEvmTx(tx);
  if (res.result?.code !== 0) throw new Error(`rejected: ${res.result?.log}`);
  const hash = await evmTxHash(tx);
  const receipt = await waitForReceipt(hash);
  return { receipt, hash, link: `${EXPLORER}/tx/${hash}`, gasUsed: receipt.gas_used };
}

/** eth_call-style read (free, no VTXOs). */
export async function readEvm(to, data) {
  const r = await client.evmCall({ to, data });
  if (r.status !== 1) throw new Error(`read revert: ${r.error || ""} ${r.return_data || ""}`);
  return r.return_data;
}

/** Simulate a state-changing call without sending it. Returns {ok, error}. */
export async function simulate(from, to, data) {
  const r = await client.evmCall({ from, to, data });
  return { ok: r.status === 1, error: r.error, returnData: r.return_data, gasUsed: r.gas_used };
}

export { secp256k1, schnorr };
