// Service agents expose a paid API behind HTTP 402. A request with no payment
// gets a 402 carrying the price + an invoice id. The buyer pays through the
// PolicyGuard on Tachi, then retries with the payment tx hash. The service
// verifies the on-chain PaymentReceipt event (right guard, right payee, amount
// >= price, matching invoice, not already redeemed) before returning the signal.
import express from "express";
import { randomBytes } from "node:crypto";
import { actor } from "../evm.mjs";
import { contract, addr } from "../contracts.mjs";
import { PROVIDERS, providerEndpoint, ONE, PORT } from "../config.mjs";
import { btcRiskSignal } from "../signal.mjs";
import { client } from "../evm.mjs";

const guard = contract("PolicyGuard");

// slug -> { payTo, priceWei, name }
const SERVICES = {};
for (const p of PROVIDERS) {
  const a = actor(process.env[`${p.role}_KEY`]);
  SERVICES[p.slug] = { payTo: a.address, priceWei: p.priceAUSD * ONE, name: p.name, priceAUSD: p.priceAUSD };
}

// invoiceId -> { slug, amountWei, redeemed }
const invoices = new Map();

function newInvoice(slug, amountWei) {
  const id = "0x" + randomBytes(32).toString("hex");
  invoices.set(id, { slug, amountWei, redeemed: false, createdAt: Date.now() });
  return id;
}

/** Verify a payment tx on-chain against an invoice. Returns { ok, reason, amount }. */
async function verifyPayment(slug, invoiceId, txHash) {
  const inv = invoices.get(invoiceId);
  if (!inv) return { ok: false, reason: "unknown invoice" };
  if (inv.slug !== slug) return { ok: false, reason: "invoice/service mismatch" };
  if (inv.redeemed) return { ok: false, reason: "invoice already redeemed" };
  let receipt;
  try {
    receipt = await client.getEvmReceipt(txHash);
  } catch {
    return { ok: false, reason: "payment tx not found yet" };
  }
  if (receipt.status !== 1) return { ok: false, reason: "payment tx reverted on-chain" };
  const evs = guard.events(receipt.logs).filter((e) => e.eventName === "PaymentReceipt");
  const want = SERVICES[slug].payTo.toLowerCase();
  for (const e of evs) {
    const payee = String(e.args.payee).toLowerCase();
    const invId = String(e.args.invoiceId).toLowerCase();
    const amount = BigInt(e.args.amount);
    if (payee === want && invId === invoiceId.toLowerCase() && amount >= inv.amountWei) {
      inv.redeemed = true;
      return { ok: true, amount, receiptId: e.args.receiptId?.toString() };
    }
  }
  return { ok: false, reason: "no matching on-chain receipt in tx" };
}

export function makeApp() {
  const app = express();
  app.use(express.json());

  app.get("/agent/:slug/signal", async (req, res) => {
    const slug = req.params.slug;
    const svc = SERVICES[slug];
    if (!svc) return res.status(404).json({ error: "no such service agent" });

    const { invoice, tx } = req.query;
    // Unpaid request → issue a 402 with payment instructions.
    if (!invoice || !tx) {
      const amountWei = svc.priceWei;
      const invoiceId = newInvoice(slug, amountWei);
      return res.status(402).json({
        error: "payment required",
        service: svc.name,
        capability: "btc-risk-signal",
        price: svc.priceAUSD.toString(),
        currency: "aUSD",
        amountWei: amountWei.toString(),
        payTo: svc.payTo,
        invoiceId,
        guard: addr.PolicyGuard,
        token: addr.PaymentToken,
        instructions:
          "Pay amountWei of aUSD to payTo via PolicyGuard.authorizeAndPay(owner, payTo, amountWei, invoiceId), then retry with ?invoice=<invoiceId>&tx=<txHash>",
      });
    }

    const v = await verifyPayment(slug, invoice, tx);
    if (!v.ok) return res.status(402).json({ error: "payment not verified", reason: v.reason });

    // Paid + verified → deliver the goods.
    const sig = btcRiskSignal();
    return res.json({
      service: svc.name,
      paid: { amount: v.amount.toString(), receiptId: v.receiptId, tx },
      signal: sig,
    });
  });

  app.get("/agent/:slug", (req, res) => {
    const svc = SERVICES[req.params.slug];
    if (!svc) return res.status(404).json({ error: "no such service agent" });
    res.json({ name: svc.name, payTo: svc.payTo, price: svc.priceAUSD.toString(), endpoint: providerEndpoint(req.params.slug) });
  });

  return app;
}

// Run standalone: node src/agents/service-agent.mjs
if (import.meta.url === `file://${process.argv[1]}`) {
  makeApp().listen(PORT, () => console.log(`service agents listening on :${PORT}`));
}
