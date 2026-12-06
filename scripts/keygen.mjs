// Generates even-Y secp256k1 keys so the BIP-340 x-only key (Tachi VTXO owner)
// and the ECDSA key (EVM signatures / ecrecover) map to the SAME EVM address.
import { secp256k1, schnorr } from "@noble/curves/secp256k1.js";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
const N = secp256k1.Point.CURVE().n;
const roles = ["OWNER", "AGENT", "ANALYST_A", "ANALYST_B", "EVALUATOR"];
if (fs.existsSync(".env")) { console.log(".env exists, not overwriting"); process.exit(0); }
let out = "TACHI_RPC=https://rpc-signet.tachibtc.com\n";
for (const r of roles) {
  let d = BigInt("0x" + randomBytes(32).toString("hex")) % N;
  const P = secp256k1.Point.BASE.multiply(d).toAffine();
  if (P.y % 2n === 1n) d = N - d; // force even Y
  out += `${r}_KEY=${d.toString(16).padStart(64, "0")}\n`;
}
fs.writeFileSync(".env", out, { mode: 0o600 });
console.log("wrote .env with", roles.length, "keys");
