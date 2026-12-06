// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20 {
    function transferFrom(address from, address to, uint256 value) external returns (bool);
}

/// @title PolicyGuard — the on-chain safeguard between an AI agent and its
/// owner's money, on Tachi (Bitcoin signet).
/// @notice An owner sets a spending policy (rolling budget, per-call cap and a
/// payee allowlist). The owner's agent holds NO keys to the funds; it can only
/// ask the guard to pay. Every payment is checked against the policy on-chain
/// BEFORE value moves, and emits a verifiable receipt bound to an invoice id.
/// This is the x402 "pay for a service" path and the guard for agentic DeFi in
/// one: an allowed payment settles, an out-of-policy payment reverts on-chain.
contract PolicyGuard {
    IERC20 public immutable token;

    struct Policy {
        uint256 budgetCap;    // max spend per rolling window
        uint256 perCallCap;   // max spend in a single payment
        uint64 windowSecs;    // rolling window length
        uint64 windowStart;   // start of the current window
        uint256 spent;        // spent so far in the current window
        bool configured;
    }

    // owner => their policy
    mapping(address => Policy) public policies;
    // owner => (payee => allowed)
    mapping(address => mapping(address => bool)) public payeeAllowed;
    // owner => (agent operator => may spend on owner's behalf)
    mapping(address => mapping(address => bool)) public agentFor;

    uint256 public receiptCount;

    event PolicySet(address indexed owner, uint256 budgetCap, uint256 perCallCap, uint64 windowSecs);
    event PayeeSet(address indexed owner, address indexed payee, bool allowed);
    event AgentSet(address indexed owner, address indexed agent, bool allowed);

    // The core verifiable artifact: a receipt for a settled, in-policy payment.
    event PaymentReceipt(
        uint256 indexed receiptId,
        address indexed owner,
        address indexed payee,
        address agent,
        uint256 amount,
        bytes32 invoiceId,
        uint256 spentInWindow,
        uint256 timestamp
    );

    // Emitted when the guard refuses a payment. Reverts still carry the reason;
    // this lets an off-chain indexer see rejections that were simulated too.
    event PaymentRejected(address indexed owner, address indexed payee, uint256 amount, bytes32 invoiceId, string reason);

    error OverPerCallCap(uint256 amount, uint256 cap);
    error PayeeNotAllowed(address payee);
    error OverBudget(uint256 wouldSpend, uint256 cap);
    error NotAuthorizedAgent(address agent, address owner);

    constructor(address token_) {
        token = IERC20(token_);
    }

    function setPolicy(uint256 budgetCap, uint256 perCallCap, uint64 windowSecs) external {
        Policy storage p = policies[msg.sender];
        p.budgetCap = budgetCap;
        p.perCallCap = perCallCap;
        p.windowSecs = windowSecs == 0 ? 1 days : windowSecs;
        p.windowStart = uint64(block.timestamp);
        p.spent = 0;
        p.configured = true;
        emit PolicySet(msg.sender, budgetCap, perCallCap, p.windowSecs);
    }

    function setPayee(address payee, bool allowed) external {
        payeeAllowed[msg.sender][payee] = allowed;
        emit PayeeSet(msg.sender, payee, allowed);
    }

    function setAgent(address agent, bool allowed) external {
        agentFor[msg.sender][agent] = allowed;
        emit AgentSet(msg.sender, agent, allowed);
    }

    /// @dev View-only policy check used by agents to preflight a payment.
    /// Returns (ok, reason). Never moves value.
    function check(address owner, address payee, uint256 amount) public view returns (bool ok, string memory reason) {
        Policy storage p = policies[owner];
        if (!p.configured) return (false, "no policy");
        if (amount > p.perCallCap) return (false, "over per-call cap");
        if (!payeeAllowed[owner][payee]) return (false, "payee not allowlisted");
        uint256 base = (block.timestamp >= p.windowStart + p.windowSecs) ? 0 : p.spent;
        if (base + amount > p.budgetCap) return (false, "over rolling budget");
        return (true, "ok");
    }

    function spentInWindow(address owner) external view returns (uint256) {
        Policy storage p = policies[owner];
        if (block.timestamp >= p.windowStart + p.windowSecs) return 0;
        return p.spent;
    }

    /// @notice An owner's agent pays `payee` `amount` on the owner's behalf for
    /// invoice `invoiceId`. Enforces the policy and settles the ERC-20 transfer
    /// atomically. Reverts (no state change) if any rule is violated.
    function authorizeAndPay(address owner, address payee, uint256 amount, bytes32 invoiceId)
        external
        returns (uint256 receiptId)
    {
        if (msg.sender != owner && !agentFor[owner][msg.sender]) revert NotAuthorizedAgent(msg.sender, owner);

        Policy storage p = policies[owner];
        require(p.configured, "no policy");

        if (amount > p.perCallCap) revert OverPerCallCap(amount, p.perCallCap);
        if (!payeeAllowed[owner][payee]) revert PayeeNotAllowed(payee);

        // roll the window forward if it has elapsed
        if (block.timestamp >= p.windowStart + p.windowSecs) {
            p.windowStart = uint64(block.timestamp);
            p.spent = 0;
        }
        uint256 wouldSpend = p.spent + amount;
        if (wouldSpend > p.budgetCap) revert OverBudget(wouldSpend, p.budgetCap);

        // pull funds from the owner and pay the service in one shot
        require(token.transferFrom(owner, payee, amount), "transfer failed");
        p.spent = wouldSpend;

        receiptId = ++receiptCount;
        emit PaymentReceipt(receiptId, owner, payee, msg.sender, amount, invoiceId, p.spent, block.timestamp);
    }
}
