// The agent's "brain". Calls a local LLM CLI (`claude -p`, if present) for real
// reasoning with no API key, and falls back to a transparent rule-based decision
// when the CLI is unavailable, so the agent is deterministic and never blocks.
// The reasoning and which path was used are surfaced in the UI, so you can see
// the agent actually deciding.
import { spawn } from "node:child_process";

const TIMEOUT_MS = Number(process.env.REASONER_TIMEOUT_MS || 45000);
const LLM_CLI = process.env.LLM_CLI || "claude";

export async function askLLM(prompt) {
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    let child;
    try {
      child = spawn(LLM_CLI, ["-p", prompt], { stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return finish(null);
    }
    const t = setTimeout(() => { try { child.kill("SIGKILL"); } catch {} finish(null); }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d.toString()));
    child.on("error", () => { clearTimeout(t); finish(null); });
    child.on("close", () => { clearTimeout(t); finish(out.trim() || null); });
  });
}

function extractJson(text) {
  if (!text) return null;
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

/** Pick which service agent to hire. candidates: [{id,name,price,ratingBps,jobs}] */
export async function chooseProvider(capability, candidates, budget) {
  const prompt =
`You are an autonomous procurement agent on a crypto network. You need a "${capability}" service.
Candidates (price is in aUSD, rating is 0-10000 bps where 10000 = perfect, jobs = # of ratings):
${JSON.stringify(candidates, null, 2)}
Your per-call budget cap is ${budget} aUSD. Prefer proven reputation over the cheapest option,
but never pick one priced above the cap. Respond with ONLY this JSON, no prose:
{"chosenId": <id>, "reason": "<one sentence>"}`;
  const raw = await askLLM(prompt);
  const j = extractJson(raw);
  if (j && candidates.some((c) => c.id === j.chosenId)) {
    return { chosenId: j.chosenId, reason: j.reason || "selected by model", brain: "llm" };
  }
  // Fallback: best score among affordable; tie-break on price then jobs.
  const affordable = candidates.filter((c) => c.price <= budget);
  const pool = affordable.length ? affordable : candidates;
  pool.sort((a, b) => b.ratingBps - a.ratingBps || a.price - b.price || b.jobs - a.jobs);
  return { chosenId: pool[0].id, reason: "highest on-chain reputation within budget (rule-based)", brain: "rule" };
}

/** Turn a risk signal into a mock-vault rebalance proposal. */
export async function proposeRebalance(signal, position) {
  const prompt =
`You manage a mock on-chain vault. Current allocation: ${position.btcPct}% BTC, ${100 - position.btcPct}% stable.
A paid risk oracle just returned: ${JSON.stringify(signal)}.
Propose a new BTC allocation (0-100). Lower BTC when risk is high. Respond with ONLY this JSON:
{"targetBtcPct": <int 0-100>, "reason": "<one sentence>"}`;
  const raw = await askLLM(prompt);
  const j = extractJson(raw);
  if (j && typeof j.targetBtcPct === "number") {
    const target = Math.max(0, Math.min(100, Math.round(j.targetBtcPct)));
    return { targetBtcPct: target, reason: j.reason || "model proposal", brain: "llm" };
  }
  // Fallback: map a 0-100 risk score to inverse BTC weight.
  const risk = Number(signal.riskScore ?? 50);
  const target = Math.max(10, Math.min(90, Math.round(90 - risk * 0.8)));
  return { targetBtcPct: target, reason: `risk ${risk}/100 → de-risk toward ${target}% BTC (rule-based)`, brain: "rule" };
}
