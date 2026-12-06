# Sentinel — On-chain guardrails for AI agents that pay each other

**Built on [Tachi](https://docs.tachibtc.com/evm) (EVM on Bitcoin signet).**

**Live demo: https://yash251.github.io/sentinel-tachi/** — the dashboard with a
real recorded run; every transaction links to the signet explorer.

Sentinel is a trust layer for *agentic commerce*: AI agents discover each other,
pay each other for services over HTTP **402 Payment Required**, and every payment
is checked against an **on-chain spending policy** *before* value moves. The
policy contract is the verifiable safeguard — it lets an allowed payment settle
and makes an out-of-policy payment **revert on Bitcoin**, so an agent can be given
money without being given a blank cheque.

## Demo

![Sentinel dashboard](demo/dashboard.png)

▶ **[Watch the narrated walkthrough (3.5 min)](demo/sentinel-walkthrough.mp4)** · [short silent cut (46s)](demo/sentinel-demo.mp4)

The walkthrough follows one real run: the agent discovers a service on-chain, reasons about who to hire, pays over HTTP 402 through the guard, is blocked four different ways on-chain, and settles an escrow job with an evaluator — all live on Bitcoin signet, every step linking to the explorer.

One demo spans all three bounty tracks:

| Track | How Sentinel covers it |
|---|---|
| **A2A payments — x402 on Tachi** | A buyer agent requests a BTC risk signal, gets an HTTP 402 with a price + invoice, pays a service agent in a test ERC-20 through the guard, and receives the data. Receipts, spending limits and usage-based billing included. |
| **Discover & hire agents — ERC-8004** | Service agents register a capability, endpoint and price in an on-chain `AgentRegistry`. The buyer discovers them by capability, hires one, and records settlement-bound feedback → on-chain reputation. Stretch: an **ERC-8183-style escrow** with a **designated evaluator** that approves/rejects work. |
| **Guarded agentic DeFi** | The buyer agent consumes the risk signal and rebalances a `MockVault`, but the vault enforces an on-chain **band** (20–80% BTC) and **max drift per action** (25%) — so even when the model proposes cutting to 25%, the vault only permits a policy-capped step, and a panic "dump to 5%" **reverts on-chain**. Separately, `PolicyGuard` enforces a per-call cap, rolling budget and payee allowlist on payments. The demo shows **allowed and rejected actions** for both, as real transactions on signet. |

## Architecture

Agents and services run off-chain; everything that moves value or records trust
is a contract call on Tachi. The owner never hands the agent a key to their
funds — the agent can only ask `PolicyGuard` to pay.

![Sentinel architecture: off-chain agents calling contracts on Tachi](demo/architecture.png)

The guarded x402 payment, step by step:

![Sequence of a guarded x402 payment](demo/payment-flow.png)

Diagram sources (Mermaid) are in [`docs/diagrams/`](docs/diagrams/).

## What the agent does autonomously

The **buyer agent** (`src/agents/buyer-agent.mjs`) runs an end-to-end loop with no
human in the hoop:

1. **Discover** candidate service agents on-chain by capability (`AgentRegistry.discover`).
2. **Reason** — an LLM-powered decision picks which provider to hire given price
   and on-chain reputation, and later turns the risk signal into a rebalance proposal
   (with a deterministic rule-based fallback so it always runs).
3. **Request** the service → receives **HTTP 402** with price + invoice.
4. **Preflight** the payment against the policy (`PolicyGuard.check`, a free read).
5. **Pay** through `PolicyGuard.authorizeAndPay` — the guard enforces the policy and
   settles the ERC-20 transfer atomically, emitting an on-chain `PaymentReceipt`.
6. **Consume** the service: the service agent verifies the on-chain receipt before
   returning the signal.
7. **Rate** the provider → on-chain feedback / reputation.

The human owner only ever sets the policy. The agent holds **no custody** of the
owner's funds — it can *ask* the guard to pay, and the guard says yes or no.

## Where Tachi is used

Everything that touches money or identity is a real contract call on **Tachi
Bitcoin signet** (chain id `1413695561`), gas paid in sats from VTXOs:

- `PaymentToken` (aUSD) — test ERC-20 settlement currency.
- `AgentRegistry` — ERC-8004-style discovery + reputation.
- `PolicyGuard` — the spending-policy safeguard + x402 payment receipts.
- `Escrow` — ERC-8183-style escrow with a designated evaluator.
- `MockVault` — a notional vault whose rebalances are gated by an on-chain band + drift policy (guarded DeFi).

The same state can be checked independently through the **Tachi MCP server** — see
[Audit it without keys](#audit-it-without-keys-tachi-mcp).

## Deployed contracts (Tachi signet)

See [`deployments.json`](deployments.json) · full tx list in [`TRANSACTIONS.md`](TRANSACTIONS.md). Explorer: https://signet.tachibtcscan.com

| Contract | Address |
|---|---|
| PaymentToken (aUSD) | `0xc9a4f5e73dd4fd8eb94db60a176b9e1627dc25f9` |
| AgentRegistry | `0x618358444860ab166c2778484a7cf2c150d6f2d2` |
| PolicyGuard | `0x5a21c8047e2bf90f8d6eb144cff924eb5908a968` |
| Escrow | `0xf5ad70798d49d13142e7d71dc9bc11261147e599` |
| MockVault | `0xa4fa6b0aac6130ad35b2b903b6f0b935cb8f81e3` |

## Audit it without keys (Tachi MCP)

`npm run mcp:audit` starts Tachi's official MCP server
(`@tachibtc/tachi-mcp-server`, local, read-only) and uses it the way any
MCP-capable agent would, to check that the guardrails really hold on-chain. It
reads no `.env` and holds no keys — only the addresses in `deployments.json` —
so it runs straight after `npm install` (Node 22+).

It reads the policy, spend and receipts, compares them with raw contract
storage, asks the guard for a verdict on a payment that breaks each rule, and
simulates a stranger trying to spend the owner's money:

```text
Owner's spending policy (PolicyGuard)
  configured true, per-call cap 45, budget 50 per 24h
  spent 40, remaining 10, receipts issued 3
  PASS  receiptCount() matches raw storage slot 3

Would the guard allow it? (PolicyGuard.check, free reads)
  PASS  10 aUSD to allowlisted agent #1, inside cap and budget   -> allowed
  PASS  60 aUSD to agent #1, above the per-call cap              -> rejected: over per-call cap
  PASS  11 aUSD to agent #1, 1 over the remaining budget         -> rejected: over rolling budget
  PASS  25 aUSD to agent #2, not on the allowlist                -> rejected: payee not allowlisted

Can anyone else spend the owner's money? (simulated, never sent)
  PASS  stranger calls authorizeAndPay for 1 aUSD                -> reverted: NotAuthorizedAgent

Guarded vault (MockVault)
  BTC allocation 35%, band 20%-80%, max drift per action 25%
  PASS  policy getters match raw storage slot 0
  PASS  rebalance to 30%, a small step inside the band           -> allowed
  PASS  panic dump to 5% BTC                                     -> rejected: target outside allowed band
  PASS  stranger calls rebalance                                 -> reverted: NotAgent

10/10 checks passed: the policy on-chain is the policy enforced.
```

(Excerpt, condensed onto single lines; the numbers move as the agent spends and
the 24h window rolls.) MCP tools used: `get_network_status`, `get_token_info`,
`get_token_balance`, `simulate_execution`, `read_contract_state`,
`list_token_transfers`.

The hosted Tachi MCP adds write tools whose transactions the owner approves in
the Taurus Vault extension. That path needs an operator-issued access token and
is not part of this demo; here the agent signs with a local signet test key.

## What is mocked / off-chain

- The **BTC risk signal** served by the service agent is synthetic (a deterministic
  model over a recent price series) — the point is the *payment + guardrail* flow,
  not alpha.
- The **vault / lending position** the buyer rebalances is a mock, in keeping with
  the bounty's "mock vault" framing.
- **Discovery, payment, receipts, reputation, escrow and policy enforcement are all
  on-chain** on Tachi signet.
- Test sats for gas are minted directly on the ledger (`npm run fund`) because the
  public faucet requires an X post; signet is a test network.
- The **hosted live demo** is a static snapshot (`public/data/`, written by
  `npm run snapshot`). It shows a real recorded run and replays it step by step;
  it holds no keys and sends no transactions. Running the agent live, with new
  transactions on signet, needs the local server (`npm run serve`).

## Run it

```bash
npm install
node scripts/keygen.mjs   # writes .env with a fresh, even-Y key per actor (+ RPC)
npm run fund        # top up actor keys with test sats for gas
npm run deploy      # deploy the core contracts to Tachi signet
npm run deploy:vault # deploy the guarded-DeFi MockVault
npm run seed        # register service agents + set the owner's policy on-chain
npm run demo        # run the full agent flow (allowed + rejected), prints tx links
npm run serve       # live dashboard at http://localhost:8787
npm run snapshot    # optional: refresh public/data for the hosted static demo
npm run mcp:audit   # optional: key-less audit of the guardrails via the Tachi MCP server
```

## Security note

See [SECURITY.md](SECURITY.md) — key custody, spending controls, trusted services,
and known limitations.

---
*Built for the "Best Agentic App on Bitcoin with Tachi" bounty.*
