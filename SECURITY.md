# Security note

Sentinel is a bounty demo on **Tachi Bitcoin signet** (a test network). It is not
audited and not for mainnet value. This note covers what it does with keys and
money, what is trusted, and what is deliberately out of scope.

## Key custody

- **Five actor keys** (owner, buyer agent, two service agents, evaluator) are
  plain secp256k1 keys generated locally by `scripts/keygen.mjs` into `.env`,
  which is git-ignored. They are **test keys for signet only** — never reuse them
  anywhere with real value.
- Each key is **even-Y** so its BIP-340 x-only form (which owns the VTXOs that pay
  gas) and its EVM address are the same identity. The private keys sign both the
  Tachi transaction envelopes and the EVM calldata; they never leave the process.
- **The buyer agent holds no custody of the owner's money.** The owner keeps the
  aUSD and grants the `PolicyGuard` an ERC-20 allowance. The agent can only *ask*
  the guard to pay via `authorizeAndPay`; it can never move funds directly.
- In a real deployment the owner's key would live in the **Taurus Vault browser
  extension** and approve each action out-of-band (as the hosted Tachi MCP flow
  does) — the agent would only ever hold a scoped spender authorization, not a key.

## Spending controls (the whole point)

Every payment is checked on-chain by `PolicyGuard` **before value moves**:

- **Per-call cap** — a single payment above the cap reverts (`OverPerCallCap`).
- **Rolling budget** — spend is accumulated over a time window; a payment that
  would exceed the window budget reverts (`OverBudget`).
- **Payee allowlist** — only owner-approved payees can receive funds; anything
  else reverts (`PayeeNotAllowed`).
- **Agent authorization** — only an operator the owner has `setAgent`-approved can
  spend on the owner's behalf (`NotAuthorizedAgent`).

A rejected payment is a **real reverted transaction on signet** — its inputs are
spent for gas and its nonce used, but no aUSD moves. The demo shows all three
rejection paths with their on-chain revert artifacts, plus the allowed path.

The `Escrow` adds a second control for hiring: funds are locked and only released
to the service if a **designated evaluator** approves; otherwise the buyer is
refunded. The evaluator is the single trusted party for that job and is named by
the buyer at `openJob` time.

## Independent verification

`npm run mcp:audit` checks the controls above without any key: it talks to
Tachi's read-only MCP server (`@tachibtc/tachi-mcp-server`, run locally over
stdio) and confirms the policy values against raw contract storage, the guard's
verdict on payments that break each rule, and that a call from an address the
owner never authorized reverts. Nothing is signed or submitted.

## Trusted services and assumptions

- **The Tachi signet RPC / node** is trusted for chain state, gas accounting,
  EVM execution and receipts. The app does not independently verify consensus.
- **The service agents' HTTP endpoints** are trusted only to *serve data after
  payment*; they cannot move funds. A service verifies payment by reading the
  on-chain `PaymentReceipt` event from the submitted tx (right guard address,
  right payee, amount ≥ price, matching invoice, not already redeemed) — so it
  trusts the chain, not the buyer's claim.
- **The LLM reasoner** (`claude -p` if present, else a deterministic rule-based
  fallback) only *proposes* actions — which provider to hire, what rebalance to
  suggest. It has no authority: every consequential action still has to pass the
  on-chain guard. A bad or adversarial model proposal cannot exceed the policy.
- **Feedback attestors** — the registry lets the owner (admin) designate contracts
  (here, the `Escrow`) that may write settlement-bound feedback via
  `recordFeedbackFor`. Open `recordFeedback` is unauthenticated by design for the
  demo; a production registry should gate it behind proof of a settled job.

## Known limitations

- **Invoice replay / redemption** is tracked in the service's in-memory map, not
  on-chain; a restart forgets redeemed invoices. A production service would index
  receipts on-chain or persist redemption.
- **No reentrancy guard** on `Escrow`/`PolicyGuard` — safe here because the token
  is a known, non-callback ERC-20 and state is updated before external calls, but
  a hostile token could change that; a production build would add `nonReentrant`
  and use a pull-payment pattern.
- **The risk signal and the vault position are mocked** (synthetic model, mock
  allocation). The payment, guardrail, discovery, reputation and escrow are all
  real on signet.
- **Gas is paid from self-minted test VTXOs** (`npm run fund`) because the public
  faucet requires an X post. This only works because signet is a test network.
- Keys are hot in `.env` for a one-command demo. That is acceptable for signet and
  a hackathon, and explicitly not a custody model for real funds.
