// One-time test-sat setup: make sure every actor key holds enough VTXOs to pay
// EVM gas. On Tachi signet, gas is paid in sats from the actor's own VTXOs.
// This mints test VTXOs directly on the ledger (the faucet needs an X post);
// signet is a test network, so self-minting test sats for a demo is expected.
import "dotenv/config";
import { schnorr } from "@noble/curves/secp256k1.js";
import { buildTachiTxDeposit, signTachiTx, broadcastTachiTx } from "@tachibtc/taurus-vault-core";
import { client, actor, spendable, RPC } from "./evm.mjs";
import { secp256k1 } from "@noble/curves/secp256k1.js";

const ROLES = ["OWNER", "AGENT", "ANALYST_A", "ANALYST_B", "EVALUATOR"];
const TARGET = BigInt(process.env.FUND_TARGET || "60000"); // sats per actor

function tachiSigner(hexKey) {
  const key = Uint8Array.from(Buffer.from(hexKey, "hex"));
  return {
    publicKey: Buffer.from(secp256k1.getPublicKey(key, true)),
    signSchnorr: (h) => Buffer.from(schnorr.sign(h, key)),
    sign: (h) => Buffer.from(secp256k1.sign(h, key, { prehash: false }).toBytes()),
  };
}

for (const role of ROLES) {
  const hexKey = process.env[`${role}_KEY`];
  const a = actor(hexKey);
  const { total } = await spendable(a.pubKey);
  if (total >= TARGET) {
    console.log(`${role.padEnd(10)} ${a.address} ${total} sats — ok`);
    continue;
  }
  const need = TARGET - total;
  const xonly = Buffer.from(schnorr.getPublicKey(a.key));
  const nonce = BigInt(Date.now()) + BigInt(Math.floor(Math.random() * 1e6));
  const draft = buildTachiTxDeposit({ userXOnly: xonly, amountSats: need, nonce, feeSats: 1n });
  const tx = await signTachiTx(draft, tachiSigner(hexKey));
  const r = await broadcastTachiTx(tx, { url: RPC + "/tachi_txBroadcastSync" });
  console.log(`${role.padEnd(10)} ${a.address} minted ${need} sats accepted=${r.accepted}`);
}

// settle
await new Promise((r) => setTimeout(r, 6000));
console.log("--- balances ---");
for (const role of ROLES) {
  const a = actor(process.env[`${role}_KEY`]);
  const { total } = await spendable(a.pubKey);
  console.log(`${role.padEnd(10)} ${a.address} ${total} sats`);
}
