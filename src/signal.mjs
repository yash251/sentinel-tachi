// A synthetic BTC risk signal. Deterministic model over a recent price series so
// the demo is reproducible. This is the MOCKED part — the point of the bounty is
// the paid A2A flow + on-chain guardrail, not the alpha.
export function btcRiskSignal(seed = Date.now()) {
  // pseudo price path
  let x = seed % 100000;
  const rnd = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const prices = [];
  let p = 95000 + rnd() * 10000;
  for (let i = 0; i < 48; i++) {
    p *= 1 + (rnd() - 0.5) * 0.04;
    prices.push(Math.round(p));
  }
  const rets = prices.slice(1).map((v, i) => Math.log(v / prices[i]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const vol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length);
  const annVol = vol * Math.sqrt(365 * 24); // hourly → annualized, rough
  const drawdown = (Math.max(...prices) - prices[prices.length - 1]) / Math.max(...prices);
  // 0..100 risk score
  const riskScore = Math.max(0, Math.min(100, Math.round(annVol * 55 + drawdown * 180)));
  const regime = riskScore > 66 ? "risk-off" : riskScore > 40 ? "neutral" : "risk-on";
  return {
    asset: "BTC",
    price: prices[prices.length - 1],
    annualizedVolPct: Math.round(annVol * 1000) / 10,
    drawdownPct: Math.round(drawdown * 1000) / 10,
    riskScore,
    regime,
    horizonHours: 24,
    model: "sentinel-synthetic-v1",
    generatedAt: new Date().toISOString(),
  };
}
