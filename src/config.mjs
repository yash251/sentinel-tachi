// Demo topology: the service agents, the owner's on-chain spending policy, and
// a few knobs. aUSD has 18 decimals; prices are expressed in whole aUSD here.
export const ONE = 10n ** 18n;
export const PORT = Number(process.env.PORT || 8787);
export const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

export const CAPABILITY = "btc-risk-signal";

// Two competing service agents. A is reputable and allowlisted; B is cheaper,
// unproven and deliberately NOT allowlisted — so the guard can block it.
export const PROVIDERS = [
  {
    role: "ANALYST_A",
    slug: "helios",
    name: "Helios Risk Oracle",
    capability: CAPABILITY,
    priceAUSD: 40n,
    blurb: "Volatility-regime BTC risk scoring. Proven, allowlisted.",
  },
  {
    role: "ANALYST_B",
    slug: "nyx",
    name: "Nyx Signals",
    capability: CAPABILITY,
    priceAUSD: 25n,
    blurb: "Cheaper newcomer. Unproven, not on the owner's allowlist.",
  },
];

export function providerEndpoint(slug) {
  return `${BASE_URL}/agent/${slug}/signal`;
}

// The owner's spending policy, enforced on-chain by PolicyGuard.
export const POLICY = {
  perCallCapAUSD: 45n, // max per single payment
  budgetCapAUSD: 50n,  // max per rolling window
  windowSecs: 86400n,
};

// Premium tier price used to trip the per-call cap in the demo.
export const PREMIUM_PRICE_AUSD = 60n;
