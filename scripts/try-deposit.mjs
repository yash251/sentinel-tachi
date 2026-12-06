import "dotenv/config";
import { schnorr, secp256k1 } from "@noble/curves/secp256k1.js";
import { buildTachiTxDeposit, signTachiTx, broadcastTachiTx, decodeTachiTxOnDaemon, encodeTachiTx, tachiTxHash } from "@tachibtc/taurus-vault-core";
import { TachiClient, evmAddressFromPubKey } from "@tachibtc/tachi-sdk-ts";
const RPC = process.env.TACHI_RPC;
const key = Buffer.from(process.env.OWNER_KEY, "hex");
const xonly = Buffer.from(schnorr.getPublicKey(key));
const compressed = Buffer.from(secp256k1.getPublicKey(key, true));
console.log("xonly", xonly.toString("hex"), "evm", evmAddressFromPubKey(xonly.toString("hex")));
const signer = {
  publicKey: compressed,
  sign: (h) => Buffer.from(secp256k1.sign(h, key, { prehash: false }).toBytes?.() ?? []),
  signSchnorr: (h) => Buffer.from(schnorr.sign(h, key)),
};
const draft = buildTachiTxDeposit({ userXOnly: xonly, amountSats: BigInt(process.argv[2] ?? "200000"), nonce: 0n, feeSats: BigInt(process.argv[4] ?? "1") });
const tx = await signTachiTx(draft, signer);

if (process.argv[3] === "send") {
  const r = await broadcastTachiTx(tx, { url: RPC + "/tachi_txBroadcastSync" });
  console.log("broadcast:", JSON.stringify(r, (k, v) => typeof v === "bigint" ? v.toString() : v).slice(0, 800));
  console.log("hash", tachiTxHash(tx).toString("hex"));
  await new Promise(r => setTimeout(r, 6000));
  const c = new TachiClient({ baseUrl: RPC });
  console.log(JSON.stringify(await c.getAddressVtxos(xonly.toString("hex"))).slice(0, 600));
}
